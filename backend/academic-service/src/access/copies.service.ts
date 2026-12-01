import { Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { Messaging, type SqlExecutor } from '@tms/common';
import type { EventEnvelope } from '@tms/contracts';
import type { AcademicClass } from '../generated/prisma/client';
import { recordActivity } from '../activity/projection';
import { PrismaService } from '../prisma/prisma.service';
import { ClassClient, ScheduleClient } from './clients';

/**
 * The copies this service keeps of other services' facts (docs/08 §5.1): Classes and their Tutor,
 * who joined each Class, Sessions and Attendance. Events keep them up to date; every row carries
 * when its fact last changed, so an older event arriving late never overwrites a newer state.
 *
 * A Class made before this service existed has no complete copy: the first access copies it in
 * full from class-service and schedule-service (`ensureClass`).
 */
@Injectable()
export class CopiesService implements OnModuleInit {
  private readonly logger = new Logger(CopiesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: Messaging,
    private readonly classes: ClassClient,
    private readonly schedule: ScheduleClient,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.messaging.subscribe('ClassCreated', (e, tx) => this.onClass(e, tx, true));
    await this.messaging.subscribe('ClassUpdated', (e, tx) => this.onClass(e, tx, false));
    await this.messaging.subscribe('ClassClosed', (e, tx) =>
      tx
        .$executeRawUnsafe(
          `UPDATE academic_classes SET open = false WHERE class_id = $1::uuid`,
          e.data.classId,
        )
        .then(() => undefined),
    );
    // BR-CL-08: the classroom follows the Class to its new Tutor.
    await this.messaging.subscribe('ClassTutorChanged', (e, tx) =>
      tx
        .$executeRawUnsafe(
          `UPDATE academic_classes SET tutor_id = $2::uuid WHERE class_id = $1::uuid`,
          e.data.classId,
          e.data.toTutorId,
        )
        .then(() => undefined),
    );
    await this.messaging.subscribe('StudentEnrolled', (e, tx) => this.onEnrolled(e, tx));
    await this.messaging.subscribe('StudentWithdrawn', (e, tx) => this.onWithdrawn(e, tx));
    await this.messaging.subscribe('SessionChanged', (e, tx) => this.onSessionChanged(e, tx));
    await this.messaging.subscribe('AttendanceRecorded', (e, tx) => this.onAttendance(e, tx));
    await this.messaging.subscribe('AttendanceCorrected', (e, tx) => this.onAttendance(e, tx));
  }

  /** ClassCreated starts a complete copy (a new Class has no history yet). */
  async onClass(
    event: EventEnvelope<'ClassCreated' | 'ClassUpdated'>,
    sql: SqlExecutor,
    created: boolean,
  ): Promise<void> {
    const d = event.data;
    await this.classRow(sql, {
      classId: d.classId,
      tutorId: d.tutorId,
      kind: d.kind ?? 'REGULAR',
      open: null,
      at: event.occurredAt,
      synced: created,
    });
  }

  async onEnrolled(event: EventEnvelope<'StudentEnrolled'>, sql: SqlExecutor): Promise<void> {
    const d = event.data;
    await this.member(sql, {
      classId: d.classId,
      studentId: d.studentId,
      studentName: d.studentName,
      joinedAt: d.joinedAt,
      leftAt: null,
      at: event.occurredAt,
    });
  }

  async onWithdrawn(event: EventEnvelope<'StudentWithdrawn'>, sql: SqlExecutor): Promise<void> {
    const d = event.data;
    // REJECTED by the Saga (SYNC_FAILED): the Student never really joined.
    if (d.reason === 'SYNC_FAILED') {
      await sql.$executeRawUnsafe(
        `DELETE FROM class_members WHERE class_id = $1::uuid AND student_id = $2::uuid
            AND changed_at <= $3::timestamptz`,
        d.classId,
        d.studentId,
        event.occurredAt,
      );
      return;
    }
    await sql.$executeRawUnsafe(
      `UPDATE class_members SET left_at = ($3::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
              changed_at = $3::timestamptz
        WHERE class_id = $1::uuid AND student_id = $2::uuid AND changed_at <= $3::timestamptz`,
      d.classId,
      d.studentId,
      event.occurredAt,
    );
  }

  async onSessionChanged(event: EventEnvelope<'SessionChanged'>, sql: SqlExecutor): Promise<void> {
    const d = event.data;
    await this.session(sql, { ...d, at: event.occurredAt });
  }

  async onAttendance(
    event: EventEnvelope<'AttendanceRecorded' | 'AttendanceCorrected'>,
    sql: SqlExecutor,
  ): Promise<void> {
    const d = event.data;
    const status = 'newStatus' in d ? d.newStatus : d.status;
    await this.attendance(sql, {
      sessionId: d.sessionId,
      studentId: d.studentId,
      classId: d.classId,
      status,
      date: d.date,
      at: event.occurredAt,
    });
    // The timeline (docs/10): the Session was held, with this Student's Attendance as it stands
    // now (an older correction arriving late does not win: the copy above is guarded).
    const [row] = await sql.$queryRawUnsafe<{ status: string; starts_at: Date | null }[]>(
      `SELECT a.status, s.starts_at FROM attendance_records a
         LEFT JOIN class_sessions s ON s.session_id = a.session_id
        WHERE a.session_id = $1::uuid AND a.student_id = $2::uuid`,
      d.sessionId,
      d.studentId,
    );
    await recordActivity(sql, {
      key: `held:${d.sessionId}:${d.studentId}`,
      classId: d.classId,
      studentId: d.studentId,
      kind: 'SESSION_HELD',
      refId: d.sessionId,
      occurredAt: event.occurredAt,
      data: {
        sessionId: d.sessionId,
        attendance: row?.status ?? status,
        startsAt: row?.starts_at ? new Date(row.starts_at).toISOString() : null,
      },
    });
  }

  /**
   * The Class, complete: copied in full from class-service and schedule-service the first time
   * (or after only later events were seen). 404 when class-service has no such Class; 503 when
   * either service cannot answer.
   */
  async ensureClass(classId: string): Promise<AcademicClass> {
    const known = await this.prisma.academicClass.findUnique({ where: { classId } });
    if (known?.syncedAt) return known;
    const roster = await this.classes.roster(classId);
    if (!roster) throw new NotFoundException('class not found');
    const sessions = await this.schedule.sessions(classId);
    const at = new Date().toISOString();
    await this.prisma.$transaction(async (tx) => {
      const sql = tx as unknown as SqlExecutor;
      await this.classRow(sql, {
        classId,
        tutorId: roster.tutorId,
        kind: roster.kind,
        open: roster.open,
        at,
        synced: true,
      });
      for (const m of roster.members) await this.member(sql, { classId, ...m, at });
      for (const s of sessions.sessions) await this.session(sql, { classId, ...s, at });
      for (const a of sessions.attendance) await this.attendance(sql, { classId, ...a, at });
    });
    this.logger.log(
      `copied class ${classId}: ${roster.members.length} member(s), ${sessions.sessions.length} session(s)`,
    );
    return this.prisma.academicClass.findUniqueOrThrow({ where: { classId } });
  }

  private async classRow(
    sql: SqlExecutor,
    c: {
      classId: string;
      tutorId: string;
      kind: string;
      open: boolean | null;
      at: string;
      synced: boolean;
    },
  ) {
    await sql.$executeRawUnsafe(
      `INSERT INTO academic_classes (class_id, tutor_id, kind, open, synced_at, changed_at)
       VALUES ($1::uuid, $2::uuid, $3, COALESCE($4::boolean, true),
               CASE WHEN $5::boolean THEN now() END, $6::timestamptz)
       ON CONFLICT (class_id) DO UPDATE SET
         tutor_id = CASE WHEN academic_classes.changed_at <= EXCLUDED.changed_at
                         THEN EXCLUDED.tutor_id ELSE academic_classes.tutor_id END,
         kind = EXCLUDED.kind,
         open = COALESCE($4::boolean, academic_classes.open),
         synced_at = COALESCE(academic_classes.synced_at, EXCLUDED.synced_at),
         changed_at = GREATEST(academic_classes.changed_at, EXCLUDED.changed_at)`,
      c.classId,
      c.tutorId,
      c.kind,
      c.open,
      c.synced,
      c.at,
    );
  }

  private async member(
    sql: SqlExecutor,
    m: {
      classId: string;
      studentId: string;
      studentName: string;
      joinedAt: string;
      leftAt: string | null;
      at: string;
    },
  ) {
    await sql.$executeRawUnsafe(
      `INSERT INTO class_members (class_id, student_id, student_name, joined_at, left_at, changed_at)
       VALUES ($1::uuid, $2::uuid, $3, $4::date, $5::date, $6::timestamptz)
       ON CONFLICT (class_id, student_id) DO UPDATE SET
         student_name = EXCLUDED.student_name, joined_at = EXCLUDED.joined_at,
         left_at = EXCLUDED.left_at, changed_at = EXCLUDED.changed_at
       WHERE class_members.changed_at <= EXCLUDED.changed_at`,
      m.classId,
      m.studentId,
      m.studentName,
      m.joinedAt,
      m.leftAt,
      m.at,
    );
  }

  private async session(
    sql: SqlExecutor,
    s: {
      sessionId: string;
      classId: string;
      startAt: string;
      endAt: string;
      status: string;
      at: string;
    },
  ) {
    await sql.$executeRawUnsafe(
      `INSERT INTO class_sessions (session_id, class_id, starts_at, ends_at, status, changed_at)
       VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, $5, $6::timestamptz)
       ON CONFLICT (session_id) DO UPDATE SET
         class_id = EXCLUDED.class_id, starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at,
         status = EXCLUDED.status, changed_at = EXCLUDED.changed_at
       WHERE class_sessions.changed_at <= EXCLUDED.changed_at`,
      s.sessionId,
      s.classId,
      s.startAt,
      s.endAt,
      s.status,
      s.at,
    );
  }

  private async attendance(
    sql: SqlExecutor,
    a: {
      sessionId: string;
      studentId: string;
      classId: string;
      status: string;
      date: string;
      at: string;
    },
  ) {
    await sql.$executeRawUnsafe(
      `INSERT INTO attendance_records (session_id, student_id, class_id, status, date, changed_at)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::date, $6::timestamptz)
       ON CONFLICT (session_id, student_id) DO UPDATE SET
         status = EXCLUDED.status, date = EXCLUDED.date, changed_at = EXCLUDED.changed_at
       WHERE attendance_records.changed_at <= EXCLUDED.changed_at`,
      a.sessionId,
      a.studentId,
      a.classId,
      a.status,
      a.date,
      a.at,
    );
  }
}
