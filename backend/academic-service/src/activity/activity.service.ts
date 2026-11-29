import {
  BadRequestException,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { Messaging, type AuthUser, type SqlExecutor } from '@tms/common';
import type { EventEnvelope } from '@tms/contracts';
import { z } from 'zod';
import { AccessService } from '../access/access.service';
import { PrismaService } from '../prisma/prisma.service';
import { isReplay, recordActivity } from './projection';

export const TimelineQuery = z.object({
  classId: z.uuid().optional(),
  /** Unread items only. */
  unread: z.enum(['true', 'false']).optional(),
  /** `nextCursor` of the previous page. */
  cursor: z
    .string()
    .max(200)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type TimelineQuery = z.infer<typeof TimelineQuery>;

export const ClassFilter = z.object({ classId: z.uuid().optional() });
export const StudentParam = z.object({ studentId: z.uuid() });
export const BadgeQuery = z.object({
  /** The Students the family account follows (children, or the Student themselves). */
  studentIds: z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.uuid()).max(10))
    .optional(),
});

interface ItemRow {
  id: string;
  kind: string;
  class_id: string;
  student_id: string | null;
  occurred_at: Date;
  data: Record<string, unknown>;
  read: boolean;
}

const encodeCursor = (r: { occurred_at: Date; id: string }) =>
  Buffer.from(`${r.occurred_at.toISOString()}|${r.id}`).toString('base64url');

function decodeCursor(cursor: string): { at: string; id: string } {
  const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (!at || !id || Number.isNaN(Date.parse(at)) || !z.uuid().safeParse(id).success) {
    throw new BadRequestException('bad cursor');
  }
  return { at, id };
}

/**
 * Which items one account sees for one Student, and which of them it has read. `$1` the Student,
 * `$2` the Classes the viewer may see for them, `$3` the viewing account. A whole-Class item is
 * shown to a member only for the time they were in the Class (as BR-AC-03 does for materials).
 */
const VISIBLE = `
  FROM activity_items i
  JOIN class_members m ON m.class_id = i.class_id AND m.student_id = $1::uuid
  LEFT JOIN activity_reads r ON r.account_id = $3::uuid AND r.item_id = i.id
  LEFT JOIN activity_read_marks mk ON mk.account_id = $3::uuid AND mk.student_id = $1::uuid
 WHERE i.class_id = ANY($2::uuid[])
   AND (i.student_id = $1::uuid OR (i.student_id IS NULL
        AND i.occurred_at >= (m.joined_at::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
        AND (m.left_at IS NULL OR i.occurred_at < LEAST(
              ((m.left_at + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'), m.changed_at))))`;
const READ = `(i.backfilled OR r.item_id IS NOT NULL OR COALESCE(i.occurred_at <= mk.read_before, false))`;

/**
 * The Student's activity timeline (docs/10): one list, newest first, of what happened in their
 * Classes, with read / unread kept per viewing account (the Student, each Parent: "Xem như con"
 * reads as the Parent). Fed by this service's own writes and by schedule-service's
 * LeaveRequestChanged / SessionConfirmationChanged; see docs/02 §7.
 */
@Injectable()
export class ActivityService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: Messaging,
    private readonly access: AccessService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.messaging.subscribe('LeaveRequestChanged', (e, tx) => this.onLeave(e, tx));
    await this.messaging.subscribe('SessionConfirmationChanged', (e, tx) =>
      this.onConfirmation(e, tx),
    );
  }

  /** LeaveRequestChanged: the copy for the Tutor's home, and one timeline item per status. */
  async onLeave(event: EventEnvelope<'LeaveRequestChanged'>, sql: SqlExecutor): Promise<void> {
    const d = event.data;
    await sql.$executeRawUnsafe(
      `INSERT INTO leave_copies (leave_request_id, session_id, class_id, student_id, status, late,
                                 session_start_at, changed_at)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7::timestamptz, $8::timestamptz)
       ON CONFLICT (leave_request_id) DO UPDATE SET status = EXCLUDED.status,
         late = EXCLUDED.late, session_start_at = EXCLUDED.session_start_at,
         changed_at = EXCLUDED.changed_at
       WHERE leave_copies.changed_at <= EXCLUDED.changed_at`,
      d.leaveRequestId,
      d.sessionId,
      d.classId,
      d.studentId,
      d.status,
      d.late,
      d.sessionStartAt,
      d.changedAt,
    );
    await recordActivity(sql, {
      key: `leave:${d.leaveRequestId}:${d.status}`,
      classId: d.classId,
      studentId: d.studentId,
      kind: 'LEAVE',
      refId: d.leaveRequestId,
      occurredAt: d.changedAt,
      backfilled: isReplay(event.occurredAt, d.changedAt),
      data: {
        leaveRequestId: d.leaveRequestId,
        sessionId: d.sessionId,
        status: d.status,
        late: d.late,
        sessionStartAt: d.sessionStartAt,
      },
    });
  }

  /** SessionConfirmationChanged: the copy for the Tutor's home, and a timeline item. */
  async onConfirmation(
    event: EventEnvelope<'SessionConfirmationChanged'>,
    sql: SqlExecutor,
  ): Promise<void> {
    const d = event.data;
    await sql.$executeRawUnsafe(
      `INSERT INTO confirmation_copies (confirmation_id, session_id, class_id, student_id, status,
                                        due_at, changed_at)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::timestamptz, $7::timestamptz)
       ON CONFLICT (confirmation_id) DO UPDATE SET status = EXCLUDED.status,
         due_at = EXCLUDED.due_at, changed_at = EXCLUDED.changed_at
       WHERE confirmation_copies.changed_at <= EXCLUDED.changed_at`,
      d.confirmationId,
      d.sessionId,
      d.classId,
      d.studentId,
      d.status,
      d.dueAt,
      d.changedAt,
    );
    await recordActivity(sql, {
      // A reopened confirmation (PENDING again, new deadline) is a new item.
      key: `confirmation:${d.confirmationId}:${d.status}:${d.dueAt}`,
      classId: d.classId,
      studentId: d.studentId,
      kind: 'CONFIRMATION',
      refId: d.confirmationId,
      occurredAt: d.changedAt,
      backfilled: isReplay(event.occurredAt, d.changedAt),
      data: {
        confirmationId: d.confirmationId,
        sessionId: d.sessionId,
        status: d.status,
        dueAt: d.dueAt,
      },
    });
  }

  /** GET /academic/students/{id}/activity: a page, newest first, and the unread count. */
  async timeline(actor: AuthUser, studentId: string, q: TimelineQuery) {
    const classIds = await this.classes(actor, studentId, q.classId);
    const after = q.cursor ? decodeCursor(q.cursor) : null;
    const rows = await this.prisma.$queryRawUnsafe<ItemRow[]>(
      `SELECT i.id::text, i.kind, i.class_id::text, i.student_id::text, i.occurred_at, i.data,
              ${READ} AS read
       ${VISIBLE}
         AND ($4::timestamptz IS NULL OR (i.occurred_at, i.id) < ($4::timestamptz, $5::uuid))
         AND (NOT $6::boolean OR NOT ${READ})
       ORDER BY i.occurred_at DESC, i.id DESC
       LIMIT $7`,
      studentId,
      classIds,
      actor.id,
      after?.at ?? null,
      after?.id ?? null,
      q.unread === 'true',
      q.limit + 1,
    );
    const page = rows.slice(0, q.limit);
    return {
      studentId,
      items: page.map((r) => ({
        id: r.id,
        kind: r.kind,
        classId: r.class_id,
        forClass: r.student_id === null,
        occurredAt: r.occurred_at.toISOString(),
        data: r.data,
        read: r.read,
      })),
      nextCursor: rows.length > q.limit ? encodeCursor(page[page.length - 1]) : null,
      unread: await this.unreadCount(actor, studentId, classIds),
    };
  }

  async unread(actor: AuthUser, studentId: string, classId?: string) {
    const classIds = await this.classes(actor, studentId, classId);
    return { studentId, unread: await this.unreadCount(actor, studentId, classIds) };
  }

  /** POST /academic/activity/{id}/read?studentId=: one item, if the viewer may see it. */
  async markRead(actor: AuthUser, itemId: string, studentId: string) {
    const classIds = await this.classes(actor, studentId);
    const [visible] = await this.prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT i.id::text ${VISIBLE} AND i.id = $4::uuid`,
      studentId,
      classIds,
      actor.id,
      itemId,
    );
    if (!visible) throw new NotFoundException('activity not found');
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO activity_reads (account_id, item_id) VALUES ($1::uuid, $2::uuid)
       ON CONFLICT DO NOTHING`,
      actor.id,
      itemId,
    );
    return { studentId, unread: await this.unreadCount(actor, studentId, classIds) };
  }

  /**
   * POST /academic/students/{id}/activity/read-all: everything up to now is read for the viewer;
   * with `classId`, only that Class's items.
   */
  async markAllRead(actor: AuthUser, studentId: string, classId?: string) {
    const classIds = await this.classes(actor, studentId, classId);
    if (classId) {
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO activity_reads (account_id, item_id)
         SELECT $3::uuid, i.id ${VISIBLE} AND NOT ${READ}
         ON CONFLICT DO NOTHING`,
        studentId,
        classIds,
        actor.id,
      );
    } else {
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO activity_read_marks (account_id, student_id, read_before)
         VALUES ($1::uuid, $2::uuid, now())
         ON CONFLICT (account_id, student_id) DO UPDATE SET read_before = now()`,
        actor.id,
        studentId,
      );
    }
    return { studentId, unread: await this.unreadCount(actor, studentId, classIds) };
  }

  /** Unread items per Student for a family account (the in-app badge, docs/10). */
  async familyBadge(actor: AuthUser, studentIds: string[]) {
    const students = [];
    for (const studentId of studentIds) {
      const classIds = await this.classes(actor, studentId);
      students.push({ studentId, unread: await this.unreadCount(actor, studentId, classIds) });
    }
    return { total: students.reduce((n, s) => n + s.unread, 0), students };
  }

  private async unreadCount(actor: AuthUser, studentId: string, classIds: string[]) {
    const [{ n }] = await this.prisma.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n ${VISIBLE} AND NOT ${READ}`,
      studentId,
      classIds,
      actor.id,
    );
    return n;
  }

  /** The Classes of the Student the viewer may see (404 for anyone else), maybe just one. */
  private async classes(actor: AuthUser, studentId: string, classId?: string): Promise<string[]> {
    const members = await this.access.classesOfStudent(actor, studentId);
    const ids = members.map((m) => m.classId);
    if (classId) {
      if (!ids.includes(classId)) throw new NotFoundException('class not found');
      return [classId];
    }
    return ids;
  }
}
