import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '@tms/common';
import {
  blocksUpRank,
  NOTES_DUE_HOURS,
  nextRank,
  tutorCode,
  upRankEligibility,
  type TutorRank,
  type UpRankCheck,
} from '@tms/contracts';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { ProfilesService } from '../profiles/profiles.service';

export const UpRankQuery = z.object({
  q: z.string().trim().max(100).optional(),
  /** Accounts whose e-mail matched `q` (identity-service), comma-separated. */
  orIds: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').filter((id) => z.uuid().safeParse(id).success) : [])),
});
export type UpRankQuery = z.infer<typeof UpRankQuery>;

/** Sessions that never happen do not count towards responsibility. */
const NOT_HELD = ['CANCELLED', 'RESCHEDULED'];

interface Candidate {
  tutorId: string;
  displayName: string | null;
  phone: string | null;
  rank: TutorRank;
  codeNumber: string;
  hiredAt: Date | null;
  rankChangedAt: Date | null;
}

export interface UpRankRow {
  tutorId: string;
  code: string;
  nextCode: string | null;
  displayName: string | null;
  phone: string | null;
  rank: TutorRank;
  /** The window starts here: the last rank change, or the hire. */
  since: string;
  check: UpRankCheck;
  /** The approved ratings of the window, newest first (stars, optional comment). */
  ratings: { ratingId: string; score: number; comment: string | null; month: string }[];
}

/**
 * The up-rank queue (docs/11 §6, S5): every hired, active Tutor below the top rank, with each
 * condition counted over the window since their last rank change (or hire). The rules are the
 * pure `upRankEligibility` of @tms/contracts; this service only gathers the facts. Only the Admin
 * approves, and only an eligible Tutor at the rank the Admin saw.
 */
@Injectable()
export class UpRankService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfilesService,
  ) {}

  /**
   * GET /tutors/up-rank: the eligible Tutors first, then the others with what they lack. `q`
   * searches the name, phone or code digits; `orIds` adds the accounts whose e-mail matched.
   */
  async queue(q: UpRankQuery = { orIds: [] }, now = new Date()): Promise<UpRankRow[]> {
    const search = q.q?.trim();
    const digits = search?.replace(/\D/g, '') ?? '';
    const candidates = (await this.prisma.tutorProfile.findMany({
      where: {
        status: 'VERIFIED',
        rank: { in: ['C', 'TC'] },
        codeNumber: { not: null },
        ...(search && {
          OR: [
            { displayName: { contains: search, mode: 'insensitive' } },
            ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
            ...(digits.length >= 3 && digits.length <= 5
              ? [{ codeNumber: { contains: digits } }]
              : []),
            ...(q.orIds.length ? [{ tutorId: { in: q.orIds } }] : []),
          ],
        }),
      },
      select: {
        tutorId: true,
        displayName: true,
        phone: true,
        rank: true,
        codeNumber: true,
        hiredAt: true,
        rankChangedAt: true,
      },
    })) as Candidate[];
    const rows = await this.evaluate(candidates, now);
    return rows.sort(
      (a, b) =>
        Number(b.check.eligible) - Number(a.check.eligible) ||
        (a.displayName ?? '').localeCompare(b.displayName ?? '', 'vi'),
    );
  }

  /** GET /tutors/{id}/up-rank: one Tutor's conditions (null when not hired or at the top). */
  async one(tutorId: string, now = new Date()): Promise<UpRankRow | null> {
    const p = await this.prisma.tutorProfile.findUnique({ where: { tutorId } });
    if (!p) throw new NotFoundException('tutor profile not found');
    if (!p.rank || !p.codeNumber || p.rank === 'TT') return null;
    const [row] = await this.evaluate([p as Candidate], now);
    return row;
  }

  /**
   * POST /tutors/{id}/up-rank: "Duyệt Up Rank". Refused unless eligible now; `from` is the rank the
   * Admin saw, so two approvals at once raise the rank once (the second gets RANK_CHANGED).
   */
  async approve(actor: AuthUser, tutorId: string, now = new Date()) {
    const row = await this.one(tutorId, now);
    if (!row || !row.check.eligible) {
      throw new ConflictException({
        message: 'the tutor does not meet the up-rank conditions',
        code: 'NOT_ELIGIBLE',
      });
    }
    return this.profiles.rankUp(actor, tutorId, 'Duyệt Up Rank', now, row.rank);
  }

  private async evaluate(candidates: Candidate[], now: Date): Promise<UpRankRow[]> {
    if (!candidates.length) return [];
    const sinceOf = (c: Candidate) => c.rankChangedAt ?? c.hiredAt ?? now;
    const ids = candidates.map((c) => c.tutorId);
    const earliest = new Date(Math.min(...candidates.map((c) => sinceOf(c).getTime())));
    // A Session ended less than this long ago may still get its Attendance and notes.
    const settledBefore = new Date(now.getTime() - NOTES_DUE_HOURS * 3_600_000);
    const [ratings, violations, sessions] = await Promise.all([
      this.prisma.tutorRating.findMany({
        where: { tutorId: { in: ids }, approvedAt: { gte: earliest } },
        orderBy: { approvedAt: 'desc' },
      }),
      this.prisma.tutorViolation.findMany({
        where: { tutorId: { in: ids }, occurredAt: { gte: earliest } },
        select: { tutorId: true, type: true, status: true, outcome: true, occurredAt: true },
      }),
      this.prisma.tutorSession.findMany({
        where: {
          tutorId: { in: ids },
          startsAt: { gte: earliest },
          endsAt: { lte: settledBefore },
          status: { notIn: NOT_HELD },
        },
        select: { sessionId: true, tutorId: true, startsAt: true, status: true },
      }),
    ]);
    const checks = await this.prisma.sessionCheck.findMany({
      where: { sessionId: { in: sessions.map((s) => s.sessionId) } },
      select: { sessionId: true, notesAt: true },
    });
    const notes = new Set(checks.filter((c) => c.notesAt).map((c) => c.sessionId));

    return candidates.map((c) => {
      const since = sinceOf(c);
      const mine = <T extends { tutorId: string }>(rows: T[], at: (r: T) => Date) =>
        rows.filter((r) => r.tutorId === c.tutorId && at(r) >= since);
      const myRatings = mine(ratings, (r) => r.approvedAt);
      const myViolations = mine(violations, (v) => v.occurredAt);
      const mySessions = mine(sessions, (s) => s.startsAt);
      const check = upRankEligibility(
        {
          rank: c.rank,
          since,
          scores: myRatings.map((r) => r.score),
          violations: myViolations.filter(blocksUpRank).length,
          sessions: mySessions.length,
          noAttendance: mySessions.filter((s) => s.status !== 'COMPLETED').length,
          noNotes: mySessions.filter((s) => !notes.has(s.sessionId)).length,
          ungradedHomework: myViolations.filter((v) => v.type === 'HOMEWORK_UNGRADED').length,
        },
        now,
      );
      const to = nextRank(c.rank);
      return {
        tutorId: c.tutorId,
        code: tutorCode(c.rank, c.codeNumber),
        nextCode: to ? tutorCode(to, c.codeNumber) : null,
        displayName: c.displayName,
        phone: c.phone,
        rank: c.rank,
        since: since.toISOString(),
        check,
        ratings: myRatings.map((r) => ({
          ratingId: r.ratingId,
          score: r.score,
          comment: r.comment,
          month: r.month,
        })),
      };
    });
  }
}
