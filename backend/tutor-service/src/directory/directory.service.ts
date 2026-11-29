import { Injectable, NotFoundException } from '@nestjs/common';
import {
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  pageOffset,
  pageQuery,
  todayInVietnam,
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

export const DirectoryQuery = z.object({
  /** Part of an approved subject, any case. */
  subject: z.string().trim().min(1).max(50).optional(),
  grade: intParam(1, 12).optional(),
  /** Teaches in this province (a LOCAL area). */
  provinceCode: intParam(1, 1_000_000).optional(),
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

/** The public directory of VERIFIED Tutors (docs/08 §4.1). */
@Injectable()
export class DirectoryService {
  constructor(private readonly prisma: PrismaService) {}

  /** One page of the directory; every filter is in the query, so `total` counts them all. */
  async list(q: DirectoryQuery) {
    const pageSize = q.pageSize ?? (q.ids ? PAGE_SIZE_MAX : PAGE_SIZE_DEFAULT);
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
      ...((q.provinceCode !== undefined || q.online) && {
        AND: [
          ...(q.provinceCode !== undefined
            ? [{ areas: { some: { kind: 'LOCAL' as const, provinceCode: q.provinceCode } } }]
            : []),
          ...(q.online ? [{ areas: { some: { kind: 'ONLINE' as const } } }] : []),
        ],
      }),
      ...(q.weekday !== undefined && { availability: { some: { weekday: q.weekday } } }),
    };
    const [total, rows] = await Promise.all([
      this.prisma.tutorProfile.count({ where }),
      this.prisma.tutorProfile.findMany({
        where,
        select: PUBLIC,
        orderBy: [{ verifiedAt: 'asc' }, { tutorId: 'asc' }],
        skip: pageOffset({ page: q.page, pageSize }),
        take: pageSize,
      }),
    ]);
    const stats = await this.stats(rows.map((r) => r.tutorId));
    return {
      items: rows.map((r) => this.card(r, stats.get(r.tutorId)!)),
      total,
      page: q.page,
      pageSize,
    };
  }

  /** One Tutor's public profile, with real free slots; 404 unless VERIFIED. */
  async get(tutorId: string) {
    const row = await this.prisma.tutorProfile.findFirst({
      where: { tutorId, status: 'VERIFIED' },
      select: PUBLIC,
    });
    if (!row) throw new NotFoundException('tutor not found');
    const now = new Date();
    const [stats, ratings, busy] = await Promise.all([
      this.stats([tutorId]),
      // The latest approved ratings: score, comment, month; never who wrote them.
      this.prisma.tutorRating.findMany({
        where: { tutorId },
        select: { score: true, comment: true, month: true },
        orderBy: { approvedAt: 'desc' },
        take: RATINGS_SHOWN,
      }),
      this.prisma.tutorSession.findMany({
        where: {
          tutorId,
          status: { in: BUSY },
          endsAt: { gt: now },
          startsAt: { lt: new Date(now.getTime() + (FREE_SLOT_DAYS + 1) * DAY) },
        },
        select: { startsAt: true, endsAt: true },
      }),
    ]);
    return {
      ...this.card(row, stats.get(tutorId)!),
      weeklyHours: row.availability,
      freeSlots: freeSlots(row.availability, busy, now),
      ratings,
    };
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

  private card(r: PublicRow, stats: Stats) {
    const today = todayInVietnam();
    return {
      tutorId: r.tutorId,
      displayName: r.displayName,
      kind: r.kind,
      school: r.school,
      schoolCountry: r.schoolCountry,
      subjects: r.subjects,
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
