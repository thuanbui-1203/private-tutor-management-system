import { Injectable, NotFoundException } from '@nestjs/common';
import {
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  pageOffset,
  pageQuery,
  scheduleMatchQuery,
  todayInVietnam,
  toMinutes as minutesOf,
  type FreeWeeklySlot,
  type SlotMatch,
  type SqlExecutor,
} from '@tms/common';
import type { EventEnvelope } from '@tms/contracts';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const DAY = 24 * 3_600_000;
/** Real free slots look this far ahead (docs/08 §4.1). */
export const FREE_SLOT_DAYS = 28;
/** The label every verified certificate carries in public (docs/08 §2). */
export const VERIFIED_LABEL = 'Đã xác minh bởi Trung tâm';
/** Approved ratings shown on a Tutor's public profile, newest first. */
export const RATINGS_SHOWN = 10;
/** Sessions that take a Tutor's time in the coming weeks. */
const BUSY = ['SCHEDULED', 'IN_PROGRESS'];

const intParam = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

export const DirectoryQuery = z
  .object({
    /** Part of an approved subject, any case. */
    subject: z.string().trim().min(1).max(50).optional(),
    grade: intParam(1, 12).optional(),
    /** Teaches in this province (a LOCAL area). */
    provinceCode: intParam(1, 1_000_000).optional(),
    /** Teaches in this ward of `provinceCode` (or in the whole province). */
    wardCode: intParam(1, 10_000_000).optional(),
    /** The mode the estimated fee is for (docs/10); default ONLINE with `online`, else OFFLINE. */
    mode: z.enum(['OFFLINE', 'ONLINE']).optional(),
    /** The estimated fee per session ("Học phí dự kiến", from the listed price list), VND. */
    feeMin: intParam(0, 1_000_000_000).optional(),
    feeMax: intParam(0, 1_000_000_000).optional(),
    ...scheduleMatchQuery,
    /** Teaches online. */
    online: z.enum(['true']).optional(),
    /** Has teaching hours on this ISO weekday (1 = Monday). */
    weekday: intParam(1, 7).optional(),
    /** Part of the display name, any case. */
    q: z.string().trim().min(1).max(100).optional(),
    /** These Tutors only (comma-separated ids), e.g. a family's favourites: one page holds them. */
    ids: z
      .string()
      .transform((s) => s.split(',').filter(Boolean))
      .pipe(z.array(z.uuid()).max(PAGE_SIZE_MAX))
      .optional(),
    page: pageQuery.page,
    /** Default 20, or 50 with `ids` (all of them on one page); at most 50 (docs/08 P8). */
    pageSize: pageQuery.pageSize.unwrap().optional(),
  })
  .refine((q) => q.wardCode === undefined || q.provinceCode !== undefined, {
    message: 'wardCode needs provinceCode',
    path: ['wardCode'],
  })
  .refine((q) => q.feeMin === undefined || q.feeMax === undefined || q.feeMin <= q.feeMax, {
    message: 'feeMax must not be below feeMin',
    path: ['feeMax'],
  });
export type DirectoryQuery = z.infer<typeof DirectoryQuery>;

/**
 * What a family may see of a Tutor: no e-mail, phone, files, document numbers, GPA, bio or fees
 * (docs/08 §4.1). Every field is listed here on purpose: a new profile field stays private until
 * someone adds it to this select.
 */
const PUBLIC = {
  tutorId: true,
  displayName: true,
  rank: true,
  kind: true,
  school: true,
  schoolCountry: true,
  subjects: {
    where: { status: 'VERIFIED' },
    select: { subject: true, gradeFrom: true, gradeTo: true },
    orderBy: [{ subject: 'asc' }, { gradeFrom: 'asc' }],
  },
  areas: {
    select: {
      kind: true,
      provinceCode: true,
      wardCode: true,
      country: true,
      city: true,
      timezone: true,
    },
  },
  availability: {
    select: { weekday: true, startTime: true, endTime: true, timezone: true },
    orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }],
  },
  credentials: {
    where: { status: 'VERIFIED', kind: { in: ['DEGREE', 'CERTIFICATE'] } },
    select: { kind: true, title: true, issuer: true, score: true, expiresOn: true },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.TutorProfileSelect;
type PublicRow = Prisma.TutorProfileGetPayload<{ select: typeof PUBLIC }>;

export interface Stats {
  sessionsTaught: number;
  studentsTaught: number;
  /** Approved ratings only (docs/08 §5.2, BR-TU-05), one decimal; null when there are none. */
  averageRating: number | null;
  ratingCount: number;
}

export interface FreeSlot {
  date: string;
  weekday: number;
  startTime: string;
  endTime: string;
  timezone: string;
}

/** `YYYY-MM-DD`, ISO weekday and minutes since midnight of an instant in a time zone. */
function localParts(at: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const isoWeekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** [start, end) minute intervals minus the busy ones; merged, in order. */
function subtract(free: [number, number][], busy: [number, number][]): [number, number][] {
  const merged = [...free].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [s, e] of merged) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  let result = out;
  for (const [bs, be] of busy) {
    result = result.flatMap(([s, e]): [number, number][] => {
      if (be <= s || bs >= e) return [[s, e]];
      return [
        ...(bs > s ? [[s, bs] as [number, number]] : []),
        ...(be < e ? [[be, e] as [number, number]] : []),
      ];
    });
  }
  return result;
}

/**
 * Real free slots: the Tutor's weekly teaching hours on each day of the next 4 weeks, minus the
 * Sessions already scheduled then (docs/08 §4.1). Computed in each slot's own time zone.
 */
export function freeSlots(
  availability: { weekday: number; startTime: string; endTime: string; timezone: string }[],
  sessions: { startsAt: Date; endsAt: Date }[],
  now = new Date(),
): FreeSlot[] {
  const byZone = new Map<string, typeof availability>();
  for (const a of availability) byZone.set(a.timezone, [...(byZone.get(a.timezone) ?? []), a]);
  const out: FreeSlot[] = [];
  for (const [timezone, slots] of byZone) {
    // Busy minutes per local date; a Session over midnight is split.
    const busy = new Map<string, [number, number][]>();
    const mark = (date: string, s: number, e: number) =>
      busy.set(date, [...(busy.get(date) ?? []), [s, e]]);
    for (const s of sessions) {
      const start = localParts(s.startsAt, timezone);
      const end = localParts(s.endsAt, timezone);
      if (start.date === end.date) mark(start.date, start.minutes, end.minutes);
      else {
        mark(start.date, start.minutes, 24 * 60);
        mark(end.date, 0, end.minutes);
      }
    }
    const today = localParts(now, timezone);
    for (let i = 0; i < FREE_SLOT_DAYS; i++) {
      const date = addDays(today.date, i);
      const weekday = isoWeekday(date);
      const hours = slots
        .filter((a) => a.weekday === weekday)
        .map((a): [number, number] => [toMinutes(a.startTime), toMinutes(a.endTime)]);
      if (hours.length === 0) continue;
      const past: [number, number][] = i === 0 ? [[0, today.minutes]] : [];
      for (const [s, e] of subtract(hours, [...(busy.get(date) ?? []), ...past])) {
        out.push({ date, weekday, startTime: toHhmm(s), endTime: toHhmm(e), timezone });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
}

/** "Học phí dự kiến" of one approved subject, from the centre's listed price list (docs/10). */
export interface EstimatedFee {
  amount: number;
  feeType: 'PER_SESSION';
  mode: 'OFFLINE' | 'ONLINE';
}

/** The rows of the copied price list in force today: per key, the latest start on or before it. */
const CURRENT_PRICES = `
  SELECT DISTINCT ON (lower(subject), grade_from, grade_to, mode, fee_type)
         subject, grade_from, grade_to, mode, fee_type, amount
    FROM listed_prices WHERE effective_from <= $1::date
   ORDER BY lower(subject), grade_from, grade_to, mode, fee_type, effective_from DESC`;

/**
 * How an approved subject (and the requested grade, if any) meets a price row: the same subject
 * (any case), a per-session price in the mode asked, and grades in common (the grade itself when
 * asked). `ts` is the Tutor's subject, `p` the price row; `$2` mode, `$3` grade or null.
 */
const PRICE_FITS = `
  lower(p.subject) = lower(ts.subject) AND p.mode = $2 AND p.fee_type = 'PER_SESSION'
  AND (CASE WHEN $3::int IS NULL
            THEN ts.grade_from IS NULL OR (p.grade_from <= ts.grade_to AND p.grade_to >= ts.grade_from)
            ELSE p.grade_from <= $3::int AND p.grade_to >= $3::int
                 AND (ts.grade_from IS NULL OR (ts.grade_from <= $3::int AND ts.grade_to >= $3::int))
       END)`;

/** Offset (ms) of a time zone from UTC at an instant. */
function zoneOffset(at: number, timeZone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(at / 1000) * 1000;
}

/** The instant of a local date and time in a time zone. */
function zonedInstant(date: string, hhmm: string, timeZone: string): number {
  const guess = Date.parse(`${date}T${hhmm}:00Z`);
  return guess - zoneOffset(guess - zoneOffset(guess, timeZone), timeZone);
}

/**
 * "Khớp x/y khung giờ" of a Tutor (docs/10): of the Student's free weekly slots (Vietnam time),
 * how many meet one of the Tutor's real free slots of the next 4 weeks on that weekday for at
 * least an hour (or the whole slot, when it is shorter).
 */
export function tutorSlotMatch(student: FreeWeeklySlot[], free: FreeSlot[]): SlotMatch {
  // The Tutor's free intervals as Vietnam weekday + minutes (they may be in another zone).
  const vn = free.flatMap((f) => {
    const start = zonedInstant(f.date, f.startTime, f.timezone) + VN_OFFSET_MS;
    const end = zonedInstant(f.date, f.endTime, f.timezone) + VN_OFFSET_MS;
    const day = Math.floor(start / DAY);
    const weekday = new Date(day * DAY).getUTCDay() || 7;
    const from = Math.round((start - day * DAY) / 60_000);
    const to = Math.min(24 * 60, Math.round((end - day * DAY) / 60_000));
    return to > from ? [{ weekday, from, to }] : [];
  });
  let matched = 0;
  for (const s of student) {
    const from = minutesOf(s.start);
    const to = minutesOf(s.end);
    const need = Math.min(60, to - from);
    const fits = vn.some(
      (f) => f.weekday === s.weekday && Math.min(f.to, to) - Math.max(f.from, from) >= need,
    );
    if (fits) matched++;
  }
  return { matched, total: student.length };
}

const VN_OFFSET_MS = 7 * 3_600_000;

const subjectKey = (tutorId: string, subject: string, from: number | null, to: number | null) =>
  `${tutorId}|${subject}|${from ?? ''}|${to ?? ''}`;

/** The public directory of VERIFIED Tutors (docs/08 §4.1). */
@Injectable()
export class DirectoryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One page of the directory; every filter is in the query, so `total` counts them all. The
   * estimated fee (docs/10) comes from the copy of the centre's price list; with the Student's
   * free slots each Tutor says how they fit, and `sort=match` orders the whole result by it before
   * paging, so every page is right.
   */
  async list(q: DirectoryQuery, slots: FreeWeeklySlot[] | null = null) {
    const pageSize = q.pageSize ?? (q.ids ? PAGE_SIZE_MAX : PAGE_SIZE_DEFAULT);
    const feeMode = q.mode ?? (q.online ? 'ONLINE' : 'OFFLINE');
    const and: Prisma.TutorProfileWhereInput[] = [];
    if (q.provinceCode !== undefined) {
      and.push({
        areas: {
          some: {
            kind: 'LOCAL',
            provinceCode: q.provinceCode,
            ...(q.wardCode !== undefined && { OR: [{ wardCode: null }, { wardCode: q.wardCode }] }),
          },
        },
      });
    }
    if (q.online) and.push({ areas: { some: { kind: 'ONLINE' } } });
    if (q.feeMin !== undefined || q.feeMax !== undefined) {
      and.push({ tutorId: { in: await this.pricedWithin(q, feeMode) } });
    }
    const where: Prisma.TutorProfileWhereInput = {
      status: 'VERIFIED',
      ...(q.ids && { tutorId: { in: q.ids } }),
      ...(q.q && { displayName: { contains: q.q, mode: 'insensitive' } }),
      ...((q.subject || q.grade !== undefined) && {
        subjects: {
          some: {
            status: 'VERIFIED',
            ...(q.subject && { subject: { contains: q.subject, mode: 'insensitive' } }),
            ...(q.grade !== undefined && {
              OR: [{ gradeFrom: null }, { gradeFrom: { lte: q.grade }, gradeTo: { gte: q.grade } }],
            }),
          },
        },
      }),
      ...(and.length > 0 && { AND: and }),
      ...(q.weekday !== undefined && { availability: { some: { weekday: q.weekday } } }),
    };
    const order: Prisma.TutorProfileOrderByWithRelationInput[] = [
      { verifiedAt: 'asc' },
      { tutorId: 'asc' },
    ];
    const now = new Date();
    const skip = pageOffset({ page: q.page, pageSize });
    let total: number;
    let rows: PublicRow[];
    let matches = new Map<string, SlotMatch>();
    if (slots && q.sort === 'match') {
      // Every Tutor that passes the filters, ranked by the match, then the page of them.
      const all = await this.prisma.tutorProfile.findMany({
        where,
        select: { tutorId: true, availability: PUBLIC.availability },
        orderBy: order,
      });
      total = all.length;
      matches = await this.matchesOf(all, slots, now);
      const rank = (id: string) => {
        const m = matches.get(id)!;
        return m.total === 0 ? 0 : m.matched / m.total;
      };
      const ranked = all
        .map((t, i) => ({ id: t.tutorId, i }))
        .sort(
          (a, b) =>
            rank(b.id) - rank(a.id) ||
            matches.get(b.id)!.matched - matches.get(a.id)!.matched ||
            a.i - b.i,
        )
        .slice(skip, skip + pageSize)
        .map((t) => t.id);
      const found = await this.prisma.tutorProfile.findMany({
        where: { tutorId: { in: ranked } },
        select: PUBLIC,
      });
      const byId = new Map(found.map((r) => [r.tutorId, r]));
      rows = ranked.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    } else {
      [total, rows] = await Promise.all([
        this.prisma.tutorProfile.count({ where }),
        this.prisma.tutorProfile.findMany({
          where,
          select: PUBLIC,
          orderBy: order,
          skip,
          take: pageSize,
        }),
      ]);
      if (slots) matches = await this.matchesOf(rows, slots, now);
    }
    const ids = rows.map((r) => r.tutorId);
    const [stats, fees] = await Promise.all([
      this.stats(ids),
      this.estimates(ids, feeMode, q.grade ?? null),
    ]);
    return {
      items: rows.map((r) => ({
        ...this.card(r, stats.get(r.tutorId)!, fees),
        slotMatch: slots ? matches.get(r.tutorId)! : null,
      })),
      total,
      page: q.page,
      pageSize,
    };
  }

  /** One Tutor's public profile, with real free slots; 404 unless VERIFIED. */
  async get(
    tutorId: string,
    opts: { slots?: FreeWeeklySlot[] | null; mode?: 'OFFLINE' | 'ONLINE'; grade?: number } = {},
  ) {
    const row = await this.prisma.tutorProfile.findFirst({
      where: { tutorId, status: 'VERIFIED' },
      select: PUBLIC,
    });
    if (!row) throw new NotFoundException('tutor not found');
    const now = new Date();
    const mode = opts.mode ?? (row.areas.some((a) => a.kind === 'LOCAL') ? 'OFFLINE' : 'ONLINE');
    const [stats, ratings, busy, fees] = await Promise.all([
      this.stats([tutorId]),
      // The latest approved ratings: score, comment, month; never who wrote them.
      this.prisma.tutorRating.findMany({
        where: { tutorId },
        select: { score: true, comment: true, month: true },
        orderBy: { approvedAt: 'desc' },
        take: RATINGS_SHOWN,
      }),
      this.busyOf([tutorId], now),
      this.estimates([tutorId], mode, opts.grade ?? null),
    ]);
    const free = freeSlots(row.availability, busy.get(tutorId) ?? [], now);
    return {
      ...this.card(row, stats.get(tutorId)!, fees),
      weeklyHours: row.availability,
      freeSlots: free,
      slotMatch: opts.slots ? tutorSlotMatch(opts.slots, free) : null,
      ratings,
    };
  }

  /** Tutors with an approved subject whose estimated fee lies in [feeMin, feeMax] (in the DB). */
  private async pricedWithin(q: DirectoryQuery, mode: string): Promise<string[]> {
    const rows = await this.prisma.$queryRawUnsafe<{ tutor_id: string }[]>(
      `WITH p AS (${CURRENT_PRICES})
       SELECT DISTINCT ts.tutor_id::text AS tutor_id
         FROM tutor_subjects ts JOIN p ON ${PRICE_FITS}
        WHERE ts.status = 'VERIFIED'
          AND ($4::text IS NULL OR strpos(lower(ts.subject), lower($4::text)) > 0)
          AND ($5::int IS NULL OR p.amount >= $5::int)
          AND ($6::int IS NULL OR p.amount <= $6::int)`,
      todayInVietnam(),
      mode,
      q.grade ?? null,
      q.subject ?? null,
      q.feeMin ?? null,
      q.feeMax ?? null,
    );
    return rows.map((r) => r.tutor_id);
  }

  /** The lowest listed per-session fee of each approved subject of these Tutors. */
  private async estimates(
    tutorIds: string[],
    mode: 'OFFLINE' | 'ONLINE',
    grade: number | null,
  ): Promise<Map<string, EstimatedFee>> {
    const out = new Map<string, EstimatedFee>();
    if (tutorIds.length === 0) return out;
    const rows = await this.prisma.$queryRawUnsafe<
      {
        tutor_id: string;
        subject: string;
        grade_from: number | null;
        grade_to: number | null;
        amount: number;
      }[]
    >(
      `WITH p AS (${CURRENT_PRICES})
       SELECT ts.tutor_id::text AS tutor_id, ts.subject, ts.grade_from, ts.grade_to,
              min(p.amount)::int AS amount
         FROM tutor_subjects ts JOIN p ON ${PRICE_FITS}
        WHERE ts.status = 'VERIFIED' AND ts.tutor_id = ANY($4::uuid[])
        GROUP BY ts.tutor_id, ts.subject, ts.grade_from, ts.grade_to`,
      todayInVietnam(),
      mode,
      grade,
      tutorIds,
    );
    for (const r of rows) {
      out.set(subjectKey(r.tutor_id, r.subject, r.grade_from, r.grade_to), {
        amount: r.amount,
        feeType: 'PER_SESSION',
        mode,
      });
    }
    return out;
  }

  /** The Sessions that take these Tutors' time in the coming weeks. */
  private async busyOf(tutorIds: string[], now: Date) {
    const rows = await this.prisma.tutorSession.findMany({
      where: {
        tutorId: { in: tutorIds },
        status: { in: BUSY },
        endsAt: { gt: now },
        startsAt: { lt: new Date(now.getTime() + (FREE_SLOT_DAYS + 1) * DAY) },
      },
      select: { tutorId: true, startsAt: true, endsAt: true },
    });
    const out = new Map<string, { startsAt: Date; endsAt: Date }[]>();
    for (const r of rows) out.set(r.tutorId, [...(out.get(r.tutorId) ?? []), r]);
    return out;
  }

  private async matchesOf(
    tutors: { tutorId: string; availability: PublicRow['availability'] }[],
    slots: FreeWeeklySlot[],
    now: Date,
  ): Promise<Map<string, SlotMatch>> {
    const busy = await this.busyOf(
      tutors.map((t) => t.tutorId),
      now,
    );
    return new Map(
      tutors.map((t) => [
        t.tutorId,
        tutorSlotMatch(slots, freeSlots(t.availability, busy.get(t.tutorId) ?? [], now)),
      ]),
    );
  }

  /**
   * SessionChanged: keep the Session's time, status and who was there. An older event arriving
   * late never overwrites a newer one.
   */
  async onSessionChanged(event: EventEnvelope<'SessionChanged'>, sql: SqlExecutor): Promise<void> {
    const d = event.data;
    await sql.$executeRawUnsafe(
      `INSERT INTO tutor_sessions
         (session_id, tutor_id, class_id, starts_at, ends_at, status, present_student_ids, changed_at)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::timestamptz, $5::timestamptz, $6, $7::uuid[], $8::timestamptz)
       ON CONFLICT (session_id) DO UPDATE SET
         tutor_id = EXCLUDED.tutor_id, class_id = EXCLUDED.class_id,
         starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, status = EXCLUDED.status,
         present_student_ids = EXCLUDED.present_student_ids, changed_at = EXCLUDED.changed_at
       WHERE tutor_sessions.changed_at <= EXCLUDED.changed_at`,
      d.sessionId,
      d.tutorId,
      d.classId,
      d.startAt,
      d.endAt,
      d.status,
      d.presentStudentIds,
      event.occurredAt,
    );
  }

  private card(r: PublicRow, stats: Stats, fees: Map<string, EstimatedFee> = new Map()) {
    const today = todayInVietnam();
    const subjects = r.subjects.map((x) => ({
      ...x,
      estimatedFee: fees.get(subjectKey(r.tutorId, x.subject, x.gradeFrom, x.gradeTo)) ?? null,
    }));
    const amounts = subjects.flatMap((x) => (x.estimatedFee ? [x.estimatedFee.amount] : []));
    return {
      tutorId: r.tutorId,
      displayName: r.displayName,
      /** Cấp độ (docs/11 §1): "Đề xuất gia sư" prefills the hourly pay from it. */
      rank: r.rank,
      kind: r.kind,
      school: r.school,
      schoolCountry: r.schoolCountry,
      subjects,
      /** The lowest "Học phí dự kiến" of the Tutor's subjects (docs/10), or null. */
      estimatedFeeFrom: amounts.length ? Math.min(...amounts) : null,
      areas: r.areas,
      // BR-TU-06: an expired certificate is no longer shown as verified.
      certificates: r.credentials
        .filter((c) => !c.expiresOn || c.expiresOn.toISOString().slice(0, 10) >= today)
        .map((c) => ({
          kind: c.kind,
          title: c.title,
          issuer: c.issuer,
          score: c.score,
          verification: VERIFIED_LABEL,
        })),
      stats,
    };
  }

  /** Sessions taught (COMPLETED) and distinct Students who were there, per Tutor. */
  private async stats(tutorIds: string[]): Promise<Map<string, Stats>> {
    const out = new Map<string, Stats>(
      tutorIds.map((id) => [
        id,
        { sessionsTaught: 0, studentsTaught: 0, averageRating: null, ratingCount: 0 },
      ]),
    );
    if (tutorIds.length === 0) return out;
    const rows = await this.prisma.$queryRawUnsafe<
      { tutor_id: string; sessions: number; students: number }[]
    >(
      `SELECT t.tutor_id::text AS tutor_id,
              count(*)::int AS sessions,
              (SELECT count(DISTINCT s)::int FROM tutor_sessions x, unnest(x.present_student_ids) s
                WHERE x.tutor_id = t.tutor_id AND x.status = 'COMPLETED') AS students
         FROM tutor_sessions t
        WHERE t.tutor_id = ANY($1::uuid[]) AND t.status = 'COMPLETED'
        GROUP BY t.tutor_id`,
      tutorIds,
    );
    for (const r of rows) {
      out.set(r.tutor_id, {
        ...out.get(r.tutor_id)!,
        sessionsTaught: r.sessions,
        studentsTaught: r.students,
      });
    }
    const ratings = await this.prisma.tutorRating.groupBy({
      by: ['tutorId'],
      where: { tutorId: { in: tutorIds } },
      _avg: { score: true },
      _count: { _all: true },
    });
    for (const r of ratings) {
      out.set(r.tutorId, {
        ...out.get(r.tutorId)!,
        // One decimal, as shown (4.7).
        averageRating: r._avg.score === null ? null : Math.round(r._avg.score * 10) / 10,
        ratingCount: r._count._all,
      });
    }
    return out;
  }

  /**
   * PriceListChanged (docs/10): replace the copy of the centre's price list with the list the
   * event carries, unless a newer list is already here.
   */
  async onPriceList(event: EventEnvelope<'PriceListChanged'>, sql: SqlExecutor): Promise<void> {
    const newer = await sql.$executeRawUnsafe(
      `UPDATE listed_price_versions SET changed_at = $1::timestamptz
        WHERE id = 1 AND changed_at <= $1::timestamptz`,
      event.occurredAt,
    );
    if (newer === 0) return;
    await sql.$executeRawUnsafe(`DELETE FROM listed_prices`);
    for (const p of event.data.prices) {
      await sql.$executeRawUnsafe(
        `INSERT INTO listed_prices
           (id, subject, grade_from, grade_to, mode, fee_type, amount, effective_from)
         VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::date)`,
        p.id,
        p.subject,
        p.gradeFrom,
        p.gradeTo,
        p.mode,
        p.feeType,
        p.amount,
        p.effectiveFrom,
      );
    }
  }

  /**
   * TutorRatingApproved (docs/08 §5.2): keep the approved rating. It carries no Student: the
   * directory never shows who rated. A redelivery changes nothing.
   */
  async onRatingApproved(
    event: EventEnvelope<'TutorRatingApproved'>,
    sql: SqlExecutor,
  ): Promise<void> {
    const d = event.data;
    await sql.$executeRawUnsafe(
      `INSERT INTO tutor_ratings (rating_id, tutor_id, score, comment, month, approved_at)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::timestamptz)
       ON CONFLICT (rating_id) DO NOTHING`,
      d.ratingId,
      d.tutorId,
      d.score,
      d.comment ?? null,
      d.month,
      event.occurredAt,
    );
  }
}
