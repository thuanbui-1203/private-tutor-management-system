import { Injectable } from '@nestjs/common';
import type { SqlExecutor } from '@tms/common';
import type { EventEnvelope } from '@tms/contracts';
import { z } from 'zod';
import type { Class, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SEAT_HOLDING } from './classes.service';

const DAY = 24 * 3_600_000;
/** The catalog reads a Class's weekly times from its Sessions this far ahead (docs/08 §4.1). */
export const CATALOG_WINDOW_DAYS = 28;
/** Vietnam is UTC+7 all year (BR-SYS-02). */
const VN_OFFSET = 7 * 3_600_000;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM');
const intParam = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

export const CatalogQuery = z
  .object({
    /** Part of the subject, any case: "toán" finds "Toán 9". */
    subject: z.string().trim().min(1).max(50).optional(),
    grade: intParam(1, 12).optional(),
    mode: z.enum(['OFFLINE', 'ONLINE']).optional(),
    provinceCode: intParam(1, 1_000_000).optional(),
    wardCode: intParam(1, 10_000_000).optional(),
    /** ISO weekday (1 = Monday) of an upcoming Session; `from` / `to` bound its time (VN). */
    weekday: intParam(1, 7).optional(),
    from: time.optional(),
    to: time.optional(),
    feeType: z.enum(['PER_SESSION', 'MONTHLY']).optional(),
    /** The listed fee at most this (VND). */
    feeMax: intParam(0, 1_000_000_000).optional(),
    tutorId: z.uuid().optional(),
  })
  .refine((q) => !q.from || !q.to || q.from < q.to, {
    message: 'to must be after from',
    path: ['to'],
  });
export type CatalogQuery = z.infer<typeof CatalogQuery>;

export interface WeeklySlot {
  weekday: number;
  startTime: string;
  endTime: string;
}

/** A Class as families see it in the catalog: what it teaches, when, where and for how much. */
export interface CatalogItem {
  id: string;
  name: string;
  subject: string;
  type: Class['type'];
  tutorId: string;
  gradeFrom: number | null;
  gradeTo: number | null;
  mode: Class['mode'];
  provinceCode: number | null;
  wardCode: number | null;
  description: string | null;
  feeType: Class['feeType'];
  feeAmount: number;
  maxStudents: number;
  seatsLeft: number;
  /** The distinct weekly times of its Sessions in the next 4 weeks (Vietnam time). */
  weeklySlots: WeeklySlot[];
  nextSessionAt: string | null;
  /** Open, with a VERIFIED Tutor and a free seat: it takes Students now. */
  available: boolean;
}

/** ISO weekday and HH:MM of an instant in Vietnam. */
function vnClock(d: Date): { weekday: number; hhmm: string } {
  const local = new Date(d.getTime() + VN_OFFSET);
  return { weekday: local.getUTCDay() || 7, hhmm: local.toISOString().slice(11, 16) };
}

/**
 * The catalog of open Classes (docs/08 §4.1): OPEN, taught by a VERIFIED Tutor (BR-TU-01), with
 * a free seat. Weekday and time come from the copy of the Sessions kept from SessionChanged.
 */
@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async catalog(q: CatalogQuery): Promise<CatalogItem[]> {
    const verified = await this.verifiedTutors();
    const where: Prisma.ClassWhereInput = {
      status: 'OPEN',
      // A trial Class belongs to one LearningRequest (docs/08 §4.2): never listed.
      kind: 'REGULAR',
      tutorId: q.tutorId
        ? { in: verified.has(q.tutorId) ? [q.tutorId] : [] }
        : { in: [...verified] },
      ...(q.subject && { subject: { contains: q.subject, mode: 'insensitive' } }),
      ...(q.grade !== undefined && {
        gradeFrom: { lte: q.grade },
        gradeTo: { gte: q.grade },
      }),
      ...(q.mode && { mode: q.mode }),
      ...(q.provinceCode !== undefined && { provinceCode: q.provinceCode }),
      ...(q.wardCode !== undefined && { wardCode: q.wardCode }),
      ...(q.feeType && { feeType: q.feeType }),
      ...(q.feeMax !== undefined && { feeAmount: { lte: q.feeMax } }),
    };
    const classes = await this.prisma.class.findMany({
      where,
      orderBy: [{ subject: 'asc' }, { name: 'asc' }],
      take: 200,
    });
    const items = (await this.describe(classes, verified)).filter((c) => c.available);
    if (q.weekday === undefined && !q.from && !q.to) return items;
    return items.filter((c) =>
      c.weeklySlots.some(
        (s) =>
          (q.weekday === undefined || s.weekday === q.weekday) &&
          (!q.from || s.startTime >= q.from) &&
          (!q.to || s.endTime <= q.to),
      ),
    );
  }

  /** Catalog entries for these Classes, open or not (favourites show closed ones as such). */
  async byIds(ids: string[]): Promise<CatalogItem[]> {
    if (ids.length === 0) return [];
    const classes = await this.prisma.class.findMany({ where: { id: { in: ids } } });
    return this.describe(classes, await this.verifiedTutors());
  }

  /** Whether a Class is in the catalog right now (open, VERIFIED Tutor, a free seat). */
  async isListed(classId: string): Promise<boolean> {
    const [item] = await this.byIds([classId]);
    return item?.available ?? false;
  }

  async isVerifiedTutor(tutorId: string): Promise<boolean> {
    const row = await this.prisma.tutorStanding.findUnique({ where: { tutorId } });
    return row?.status === 'VERIFIED';
  }

  /**
   * SessionChanged: keep the Session's time and status. An older event arriving late never
   * overwrites a newer one.
   */
  async onSessionChanged(event: EventEnvelope<'SessionChanged'>, sql: SqlExecutor): Promise<void> {
    const d = event.data;
    await sql.$executeRawUnsafe(
      `INSERT INTO class_sessions (session_id, class_id, starts_at, ends_at, status, changed_at)
       VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, $5, $6::timestamptz)
       ON CONFLICT (session_id) DO UPDATE SET
         class_id = EXCLUDED.class_id, starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at,
         status = EXCLUDED.status, changed_at = EXCLUDED.changed_at
       WHERE class_sessions.changed_at <= EXCLUDED.changed_at`,
      d.sessionId,
      d.classId,
      d.startAt,
      d.endAt,
      d.status,
      event.occurredAt,
    );
  }

  private async verifiedTutors(): Promise<Set<string>> {
    const rows = await this.prisma.tutorStanding.findMany({
      where: { status: 'VERIFIED' },
      select: { tutorId: true },
    });
    return new Set(rows.map((r) => r.tutorId));
  }

  private async describe(classes: Class[], verified: Set<string>): Promise<CatalogItem[]> {
    if (classes.length === 0) return [];
    const ids = classes.map((c) => c.id);
    const now = new Date();
    const [taken, sessions] = await Promise.all([
      this.prisma.enrollment.groupBy({
        by: ['classId'],
        where: { classId: { in: ids }, status: { in: [...SEAT_HOLDING] } },
        _count: { _all: true },
      }),
      this.prisma.classSession.findMany({
        where: {
          classId: { in: ids },
          status: 'SCHEDULED',
          startsAt: { gt: now, lt: new Date(now.getTime() + CATALOG_WINDOW_DAYS * DAY) },
        },
        orderBy: { startsAt: 'asc' },
      }),
    ]);
    const takenBy = new Map(taken.map((t) => [t.classId, t._count._all]));
    const slotsBy = new Map<string, Map<string, WeeklySlot>>();
    const nextBy = new Map<string, Date>();
    for (const s of sessions) {
      if (!nextBy.has(s.classId)) nextBy.set(s.classId, s.startsAt);
      const start = vnClock(s.startsAt);
      const slot = {
        weekday: start.weekday,
        startTime: start.hhmm,
        endTime: vnClock(s.endsAt).hhmm,
      };
      const key = `${slot.weekday}|${slot.startTime}|${slot.endTime}`;
      const slots = slotsBy.get(s.classId) ?? new Map<string, WeeklySlot>();
      slots.set(key, slot);
      slotsBy.set(s.classId, slots);
    }
    return classes.map((c) => {
      const seatsLeft = Math.max(0, c.maxStudents - (takenBy.get(c.id) ?? 0));
      return {
        id: c.id,
        name: c.name,
        subject: c.subject,
        type: c.type,
        tutorId: c.tutorId,
        gradeFrom: c.gradeFrom,
        gradeTo: c.gradeTo,
        mode: c.mode,
        provinceCode: c.provinceCode,
        wardCode: c.wardCode,
        description: c.description,
        feeType: c.feeType,
        feeAmount: c.feeAmount,
        maxStudents: c.maxStudents,
        seatsLeft,
        weeklySlots: [...(slotsBy.get(c.id)?.values() ?? [])].sort(
          (a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime),
        ),
        nextSessionAt: nextBy.get(c.id)?.toISOString() ?? null,
        available:
          c.status === 'OPEN' && c.kind === 'REGULAR' && verified.has(c.tutorId) && seatsLeft > 0,
      };
    });
  }
}
