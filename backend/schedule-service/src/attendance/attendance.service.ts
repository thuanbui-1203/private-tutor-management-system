import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  currentPeriod,
  enqueueEvent,
  nextPeriod,
  recordChange,
  type AuthUser,
  type SqlExecutor,
} from '@tms/common';
import { AttendanceStatus, isCentreRole, Period } from '@tms/contracts';
import { z } from 'zod';
import type { Prisma, Session } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { attendanceFor, LeaveService } from '../family/leave.service';
import { ReviewsService, UNDER_STAFF } from '../family/reviews.service';
import { dateOnly } from '../schedules/calendar';
import { SchedulesService } from '../schedules/schedules.service';
import { editWindowHours, view } from '../sessions/sessions.service';
import { StudentClient } from '../sessions/student.client';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;
const HOUR = 3_600_000;

export const AttendanceInput = z.object({
  /** One entry per Student on the Roster that day (plus anyone already recorded). */
  records: z
    .array(
      z.object({
        studentId: z.uuid(),
        /** EXCUSED is the Tutor's call; no 24h-notice check (BR-SC-08). */
        status: AttendanceStatus,
        note: z.string().trim().max(500).optional(),
      }),
    )
    .refine((r) => new Set(r.map((x) => x.studentId)).size === r.length, {
      message: 'each student at most once',
    }),
});
export type AttendanceInput = z.infer<typeof AttendanceInput>;

export const HistoryQuery = z.object({ month: Period.optional() });
export type HistoryQuery = z.infer<typeof HistoryQuery>;

/** Attendance: docs/01 §3.4, docs/diagrams/08-sequence-attendance-billing.puml (Schedule side). */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentClient,
    private readonly schedules: SchedulesService,
    private readonly leave: LeaveService,
    private readonly reviews: ReviewsService,
  ) {}

  /** GET /sessions/{id}/attendance: the day's Roster with each Student's current status (Tutor's sheet). */
  async sheet(actor: AuthUser, sessionId: string) {
    const s = await this.owned(this.prisma, actor, sessionId);
    const [roster, recorded, leaves, confirmations] = await Promise.all([
      this.rosterOn(this.prisma, s),
      this.prisma.attendance.findMany({ where: { sessionId } }),
      this.leave.live(this.prisma, sessionId),
      this.prisma.sessionConfirmation.findMany({ where: { sessionId } }),
    ]);
    const byStudent = new Map(recorded.map((a) => [a.studentId, a]));
    const names = new Map(roster.map((r) => [r.studentId, r.studentName]));
    const leaveOf = new Map(leaves.map((l) => [l.studentId, l]));
    const confirmationOf = new Map(confirmations.map((c) => [c.studentId, c]));
    const ids = [...new Set([...roster.map((r) => r.studentId), ...byStudent.keys()])];
    // The family's reasons (leave, dispute) are personal and the dispute is about the Tutor:
    // the Tutor sees what they mean for the sheet, only the centre reads them (docs/08 §5.2).
    const centre = isCentreRole(actor.role);
    return {
      session: view(s),
      editableUntil: this.deadline(s).toISOString(),
      /** The family's confirmation of the whole Session (C6); null until notes and Attendance. */
      reviewStatus: s.reviewStatus,
      notesRecorded: s.notesAt !== null,
      students: ids.map((studentId) => {
        const leave = leaveOf.get(studentId);
        const c = confirmationOf.get(studentId);
        return {
          studentId,
          studentName: names.get(studentId) ?? null,
          status: byStudent.get(studentId)?.status ?? null,
          note: byStudent.get(studentId)?.note ?? null,
          // A leave request decides EXCUSED / ABSENT for this Student (C4, C5).
          leave: leave
            ? {
                id: leave.id,
                status: leave.status,
                late: leave.late,
                reason: centre ? leave.reason : null,
                attendance: attendanceFor(leave),
              }
            : null,
          confirmation: c
            ? {
                status: c.status,
                dueAt: c.dueAt.toISOString(),
                disputeReason: centre ? c.disputeReason : null,
              }
            : null,
        };
      }),
    };
  }

  /**
   * PUT /sessions/{id}/attendance. First save: the Session becomes COMPLETED and each Student
   * gets AttendanceRecorded. Later saves (until 48h after the end) are corrections:
   * AttendanceCorrected for each changed status (BR-SC-03).
   */
  async record(actor: AuthUser, sessionId: string, input: AttendanceInput, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      // Serialise saves of the same Session: two Tutors' tabs must not both "record first".
      await tx.$executeRawUnsafe(
        'SELECT 1 FROM sessions WHERE id = $1::uuid FOR UPDATE',
        sessionId,
      );
      const s = await this.owned(tx, actor, sessionId);
      this.checkOpen(s, now);

      const existing = await tx.attendance.findMany({ where: { sessionId } });
      const previous = new Map(existing.map((a) => [a.studentId, a]));
      const expected = new Set([
        ...(await this.rosterOn(tx, s)).map((r) => r.studentId),
        ...previous.keys(),
      ]);
      const given = new Set(input.records.map((r) => r.studentId));
      const missing = [...expected].filter((id) => !given.has(id));
      const unknown = [...given].filter((id) => !expected.has(id));
      if (missing.length || unknown.length) {
        throw new UnprocessableEntityException({
          message: 'records must list every Student on the Roster that day, and only them',
          missing,
          unknown,
        });
      }

      // docs/08 §5.2: once the family disputed a Student's Session, Staff own that record; the
      // Tutor cannot change it while they judge it, nor undo what they decided. Checked on what
      // the Tutor sent, before any leave forcing: Staff may have set a status the leave would
      // not give (e.g. EXCUSED despite a late leave), and re-saving it unchanged is no change.
      const tutorSave = !isCentreRole(actor.role);
      const confirmations = await tx.sessionConfirmation.findMany({
        where: { sessionId },
        select: { studentId: true, status: true },
      });
      const withStaff = new Set(
        tutorSave
          ? confirmations.filter((c) => UNDER_STAFF.includes(c.status)).map((c) => c.studentId)
          : [],
      );
      const fromLeave = await this.leave.expected(tx, sessionId);
      const leaveForced = (r: AttendanceInput['records'][number]) => {
        const forced = fromLeave.get(r.studentId);
        return forced && tutorSave && (r.status === 'EXCUSED' || r.status === 'ABSENT')
          ? { ...r, status: forced }
          : r;
      };
      const same = (r: AttendanceInput['records'][number]) => {
        const before = previous.get(r.studentId);
        return !!before && before.status === r.status && before.note === (r.note || null);
      };
      const blocked: string[] = [];
      // C4 / C5: a Student with a leave request is EXCUSED or ABSENT as the request says, unless
      // the Tutor marks them there after all. The centre may set anything (dispute resolution).
      const records = input.records.map((r) => {
        if (!withStaff.has(r.studentId) || !previous.has(r.studentId)) return leaveForced(r);
        // Under the centre's review: unchanged (as sent, or once the leave applies) keeps the
        // stored record; anything else is the Tutor changing what Staff own.
        if (same(r)) return r;
        const forced = leaveForced(r);
        if (same(forced)) return forced;
        blocked.push(r.studentId);
        return r;
      });
      if (blocked.length) {
        throw new ConflictException({
          message:
            "the family disputed this Student's Session: only the centre changes the Attendance now (docs/08 §5.2)",
          code: 'ATTENDANCE_UNDER_REVIEW',
          studentIds: blocked,
        });
      }

      const date = dateOnly(s.date);
      const base = { sessionId, classId: s.classId, date };
      for (const r of records) {
        const before = previous.get(r.studentId);
        const note = r.note || null;
        if (!before) {
          await tx.attendance.create({
            data: {
              sessionId,
              studentId: r.studentId,
              status: r.status,
              note,
              recordedBy: actor.id,
            },
          });
          await enqueueEvent(exec(tx), 'AttendanceRecorded', {
            ...base,
            studentId: r.studentId,
            status: r.status,
          });
        } else if (before.status !== r.status || before.note !== note) {
          await tx.attendance.update({
            where: { sessionId_studentId: { sessionId, studentId: r.studentId } },
            data: { status: r.status, note, recordedBy: actor.id },
          });
          if (before.status !== r.status) {
            await enqueueEvent(exec(tx), 'AttendanceCorrected', {
              ...base,
              studentId: r.studentId,
              oldStatus: before.status,
              newStatus: r.status,
            });
          }
        }
      }
      // C6: a Tutor's change to a Student's status after the window opened goes back to the
      // family (answered or not) with a fresh 48 hours; the pay waits again meanwhile.
      const reopened = tutorSave
        ? await this.reviews.reopen(
            tx,
            sessionId,
            records
              .filter((r) => {
                const before = previous.get(r.studentId);
                return !!before && before.status !== r.status;
              })
              .map((r) => r.studentId),
            now,
          )
        : [];
      const done =
        s.status === 'COMPLETED'
          ? s
          : await tx.session.update({ where: { id: sessionId }, data: { status: 'COMPLETED' } });
      // Every save of the sheet: who was there may have changed (docs/08 §4.1, Tutor stats).
      await this.schedules.publishChanged(
        tx,
        done,
        records
          .filter((r) => r.status === 'PRESENT' || r.status === 'LATE')
          .map((r) => r.studentId),
      );
      // One record per save of the sheet: status per Student before and after.
      const sheet = (rows: { studentId: string; status: string; note?: string | null }[]) =>
        Object.fromEntries(
          rows.map((r) => [r.studentId, { status: r.status, note: r.note ?? null }]),
        );
      await recordChange(exec(tx), {
        action: existing.length ? 'attendance.correct' : 'attendance.record',
        entityType: 'Session',
        entityId: sessionId,
        before: existing.length
          ? { attendance: sheet(existing), status: s.status }
          : { status: s.status },
        after: {
          attendance: sheet(records.map((r) => ({ ...r, note: r.note || null }))),
          status: done.status,
          ...(reopened.length && { confirmationsReopened: reopened }),
        },
        personal: ['note'],
      });
      // Attendance and the Tutor's notes open the family's 48-hour confirmation (C6).
      await this.reviews.open(tx, done, now);
      return {
        session: view(done),
        corrected: existing.length > 0,
        records: records.map(({ studentId, status, note }) => ({
          studentId,
          status,
          note: note || null,
        })),
      };
    });
  }

  /**
   * GET /students/{id}/attendance?month=YYYY-MM. Only this Student's records, never the
   * rest of a Group Class (BR-SC-10); a Tutor sees only their own Sessions.
   */
  async history(actor: AuthUser, studentId: string, q: HistoryQuery) {
    if (actor.role === 'PARENT' || actor.role === 'STUDENT') {
      const relation = await this.relation(studentId, actor.id);
      if (!relation || relation === 'tutor') throw new NotFoundException('student not found');
    }
    const month = q.month ?? currentPeriod();
    const rows = await this.prisma.attendance.findMany({
      where: {
        studentId,
        session: {
          date: {
            gte: new Date(`${month}-01T00:00:00Z`),
            lt: new Date(`${nextPeriod(month)}-01T00:00:00Z`),
          },
          ...(actor.role === 'TUTOR' && { tutorId: actor.id }),
        },
      },
      include: { session: true },
      orderBy: { session: { startsAt: 'asc' } },
    });
    if (actor.role === 'TUTOR' && rows.length === 0) {
      // Do not reveal whether the Student exists for another Tutor.
      const relation = await this.relation(studentId, actor.id).catch(() => null);
      if (relation !== 'tutor') throw new NotFoundException('student not found');
    }
    const summary = Object.fromEntries(AttendanceStatus.options.map((st) => [st, 0])) as Record<
      AttendanceStatus,
      number
    >;
    for (const r of rows) summary[r.status]++;
    return {
      studentId,
      month,
      summary,
      records: rows.map(({ session: s, status, note }) => ({
        sessionId: s.id,
        classId: s.classId,
        date: dateOnly(s.date),
        startTime: s.startTime,
        endTime: s.endTime,
        status,
        note,
      })),
    };
  }

  /**
   * Staff uphold a family's dispute (docs/08 §5.2): one Student's Attendance is corrected through
   * the usual path (AttendanceCorrected → billing adjusts the charge and the pay), even after the
   * 48-hour edit window. The caller holds the Session's lock and records the resolution.
   */
  async correctForDispute(
    tx: Tx,
    actor: AuthUser,
    s: Session,
    studentId: string,
    status: AttendanceStatus,
  ): Promise<{ from: AttendanceStatus; to: AttendanceStatus } | null> {
    const before = await tx.attendance.findUnique({
      where: { sessionId_studentId: { sessionId: s.id, studentId } },
    });
    if (!before) throw new NotFoundException('no attendance for this student');
    if (before.status === status) return null;
    await tx.attendance.update({
      where: { sessionId_studentId: { sessionId: s.id, studentId } },
      data: { status, recordedBy: actor.id },
    });
    await enqueueEvent(exec(tx), 'AttendanceCorrected', {
      sessionId: s.id,
      classId: s.classId,
      date: dateOnly(s.date),
      studentId,
      oldStatus: before.status,
      newStatus: status,
    });
    const present = await tx.attendance.findMany({
      where: { sessionId: s.id, status: { in: ['PRESENT', 'LATE'] } },
      select: { studentId: true },
    });
    await this.schedules.publishChanged(
      tx,
      s,
      present.map((p) => p.studentId),
    );
    return { from: before.status, to: status };
  }

  // ---------------------------------------------------------------- helpers

  /** BR-SC-09 and BR-SC-03: recording / correcting closes 48h after the Session ends. */
  private deadline(s: Session) {
    return new Date(s.endsAt.getTime() + editWindowHours() * HOUR);
  }

  /** BR-SC-02: only once started; never for cancelled or moved Sessions; locked after the window. */
  private checkOpen(s: Session, now: Date) {
    if (s.status === 'CANCELLED' || s.status === 'RESCHEDULED') {
      throw new ConflictException(`the session is ${s.status}`);
    }
    if (now < s.startsAt) {
      throw new ConflictException('the session has not started yet (BR-SC-02)');
    }
    if (now > this.deadline(s)) {
      throw new ConflictException(
        `attendance is locked ${editWindowHours()}h after the session ends (BR-SC-03, BR-SC-09)`,
      );
    }
  }

  /** Students on the Class Roster on the Session's date. */
  private rosterOn(db: Tx | PrismaService, s: Session) {
    return db.rosterEntry.findMany({
      where: {
        classId: s.classId,
        joinedAt: { lte: s.date },
        OR: [{ leftAt: null }, { leftAt: { gt: s.date } }],
      },
      orderBy: { studentName: 'asc' },
    });
  }

  private async owned(db: Tx | PrismaService, actor: AuthUser, id: string) {
    const s = await db.session.findUnique({ where: { id } });
    if (!s || (!isCentreRole(actor.role) && s.tutorId !== actor.id)) {
      throw new NotFoundException('session not found');
    }
    return s;
  }

  private async relation(studentId: string, userId: string) {
    try {
      return await this.students.relation(studentId, userId);
    } catch {
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    }
  }
}
