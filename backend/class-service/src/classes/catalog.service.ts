import { Injectable } from '@nestjs/common';
import {
  pageOffset,
  pageQuery,
  scheduleMatchQuery,
  type FreeWeeklySlot,
  type Page,
  type SlotMatch,
  type SqlExecutor,
} from '@tms/common';
import type { EventEnvelope } from '@tms/contracts';
import { z } from 'zod';
import { Prisma, type Class } from '../generated/prisma/client';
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
    ...scheduleMatchQuery,
    ...pageQuery,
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
  /**
   * How many of the Class's weekly slots fall inside the Student's free slots (docs/10, "Khớp
   * x/y khung giờ"); null when the request names no free slots.
   */
  slotMatch?: SlotMatch | null;
}

/** `%` and `_` in a search are literal characters, not LIKE wildcards. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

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

  /**
   * One page of the catalog. Every filter, the free seat and the weekday / time of an upcoming
   * Session included, is applied in the database before paging, so `total` and every page are
   * right (docs/08 P8).
   */
  async catalog(
    q: CatalogQuery,
    slots: FreeWeeklySlot[] | null = null,
  ): Promise<Page<CatalogItem>> {
    const now = new Date();
    const until = new Date(now.getTime() + CATALOG_WINDOW_DAYS * DAY);
    const seats = Prisma.join(SEAT_HOLDING.map((s) => Prisma.sql`${s}`));
    const filters: Prisma.Sql[] = [
      Prisma.sql`c.status = 'OPEN'`,
      // A trial Class belongs to one LearningRequest (docs/08 §4.2): never listed.
      Prisma.sql`c.kind = 'REGULAR'`,
      Prisma.sql`EXISTS (SELECT 1 FROM tutor_standings t
                          WHERE t.tutor_id = c.tutor_id AND t.status = 'VERIFIED')`,
      Prisma.sql`(SELECT count(*) FROM enrollments e
                   WHERE e.class_id = c.id AND e.status::text IN (${seats})) < c.max_students`,
    ];
    if (q.tutorId) filters.push(Prisma.sql`c.tutor_id = ${q.tutorId}::uuid`);
    if (q.subject) filters.push(Prisma.sql`c.subject ILIKE ${`%${likeEscape(q.subject)}%`}`);
    if (q.grade !== undefined)
      filters.push(Prisma.sql`c.grade_from <= ${q.grade} AND c.grade_to >= ${q.grade}`);
    if (q.mode) filters.push(Prisma.sql`c.mode::text = ${q.mode}`);
    if (q.provinceCode !== undefined) filters.push(Prisma.sql`c.province_code = ${q.provinceCode}`);
    if (q.wardCode !== undefined) filters.push(Prisma.sql`c.ward_code = ${q.wardCode}`);
    if (q.feeType) filters.push(Prisma.sql`c.fee_type::text = ${q.feeType}`);
    if (q.feeMax !== undefined) filters.push(Prisma.sql`c.fee_amount <= ${q.feeMax}`);
    if (q.weekday !== undefined || q.from || q.to) {
      // The same Sessions (and Vietnam clock) that weeklySlots are read from.
      const at = (col: Prisma.Sql) => Prisma.sql`(${col} AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
      const slot: Prisma.Sql[] = [
        Prisma.sql`s.class_id = c.id`,
        Prisma.sql`s.status = 'SCHEDULED'`,
        Prisma.sql`s.starts_at > ${now} AND s.starts_at < ${until}`,
      ];
      if (q.weekday !== undefined)
        slot.push(Prisma.sql`extract(isodow FROM ${at(Prisma.sql`s.starts_at`)}) = ${q.weekday}`);
      if (q.from)
        slot.push(Prisma.sql`to_char(${at(Prisma.sql`s.starts_at`)}, 'HH24:MI') >= ${q.from}`);
      if (q.to) slot.push(Prisma.sql`to_char(${at(Prisma.sql`s.ends_at`)}, 'HH24:MI') <= ${q.to}`);
      filters.push(
        Prisma.sql`EXISTS (SELECT 1 FROM class_sessions s WHERE ${Prisma.join(slot, ' AND ')})`,
      );
    }
    const where = Prisma.join(filters, ' AND ');
    const [{ total }] = await this.prisma.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM classes c WHERE ${where}`;
    // The schedule match (docs/10) is computed in the same query, so sorting by it is right on
    // every page: the Class's distinct weekly slots (the Sessions weeklySlots come from) that fit
    // in one of the Student's free slots, out of all of them.
    const match = slots ? this.matchSql(slots, now, until) : null;
    const ids = await this.prisma.$queryRaw<{ id: string; matched: number; slots: number }[]>`
      SELECT c.id::text AS id,
             ${match ? match.matched : Prisma.sql`0`}::int AS matched,
             ${match ? match.total : Prisma.sql`0`}::int AS slots
        FROM classes c WHERE ${where}
       ORDER BY ${
         match && q.sort === 'match'
           ? Prisma.sql`(${match.matched})::float / NULLIF(${match.total}, 0) DESC NULLS LAST,
                        ${match.matched} DESC,`
           : Prisma.empty
       } c.subject, c.name, c.id
       LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`;
    const rows = await this.prisma.class.findMany({ where: { id: { in: ids.map((r) => r.id) } } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const classes = ids.map((r) => byId.get(r.id)).filter((c): c is Class => c !== undefined);
    const matchOf = new Map(ids.map((r) => [r.id, { matched: r.matched, total: r.slots }]));
    const items = await this.describe(classes, await this.verifiedTutors());
    return {
      items: items.map((i) => ({ ...i, slotMatch: match ? matchOf.get(i.id)! : null })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  /** SQL for the matched and total weekly slots of Class `c` against the Student's free slots. */
  private matchSql(slots: FreeWeeklySlot[], now: Date, until: Date) {
    const at = (col: Prisma.Sql) => Prisma.sql`(${col} AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
    const weekly = Prisma.sql`(SELECT DISTINCT
             extract(isodow FROM ${at(Prisma.sql`s.starts_at`)})::int AS wd,
             to_char(${at(Prisma.sql`s.starts_at`)}, 'HH24:MI') AS st,
             to_char(${at(Prisma.sql`s.ends_at`)}, 'HH24:MI') AS et
        FROM class_sessions s
       WHERE s.class_id = c.id AND s.status = 'SCHEDULED'
         AND s.starts_at > ${now} AND s.starts_at < ${until})`;
    const free =
      slots.length === 0
        ? Prisma.sql`SELECT NULL::int AS weekday, NULL::text AS st, NULL::text AS et WHERE false`
        : Prisma.sql`SELECT * FROM (VALUES ${Prisma.join(
            slots.map((f) => Prisma.sql`(${f.weekday}::int, ${f.start}::text, ${f.end}::text)`),
          )}) AS v(weekday, st, et)`;
    return {
      total: Prisma.sql`(SELECT count(*) FROM ${weekly} w)`,
      matched: Prisma.sql`(SELECT count(*) FROM ${weekly} w WHERE EXISTS (
          SELECT 1 FROM (${free}) f WHERE f.weekday = w.wd AND f.st <= w.st AND f.et >= w.et))`,
    };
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
