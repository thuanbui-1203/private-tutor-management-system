import { nextRank, type TutorRank } from './rank';
import type { ViolationOutcome, ViolationStatus } from './violations';

/**
 * The up-rank queue (docs/11 §6, S5): the system decides who is eligible, the Admin approves.
 * Everything is counted in the window since the last rank change (or the hire).
 */

/** Months of seniority at the current rank before the next one: C → TC 3, TC → TT 4. */
export const UPRANK_MONTHS: Record<Exclude<TutorRank, 'TT'>, number> = { C: 3, TC: 4 };
/** The average of the approved ratings in the window must reach this. */
export const UPRANK_MIN_AVERAGE = 4.5;
/** ... over at least this many approved ratings. */
export const UPRANK_MIN_RATINGS = 5;

/**
 * Whether a violation blocks an up rank: one whose explanation the Admin accepted does not, and
 * neither does a free paid leave (outcome NONE: asked in time, not a fault). Every other one does,
 * a warning included.
 */
export const blocksUpRank = (v: { status: ViolationStatus; outcome: ViolationOutcome }) =>
  v.status !== 'ACCEPTED' && v.outcome !== 'NONE';

/** Full calendar months from `from` to `to`, on the Vietnam calendar (BR-SYS-02). */
export function monthsBetween(from: Date, to: Date): number {
  const vn = (d: Date) => new Date(d.getTime() + 7 * 3_600_000);
  const a = vn(from);
  const b = vn(to);
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  const timeOfMonth = (d: Date) => d.getTime() - Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  if (timeOfMonth(b) < timeOfMonth(a)) months--;
  return Math.max(0, months);
}

/** The facts of one Tutor's window, gathered by tutor-service. */
export interface UpRankFacts {
  rank: TutorRank;
  /** The last rank change, or the hire. */
  since: Date;
  /** Scores (1–5) of the ratings approved in the window. */
  scores: number[];
  /** Violations in the window that block an up rank (`blocksUpRank`). */
  violations: number;
  /** Sessions of the window that are over and were not cancelled or moved. */
  sessions: number;
  /** ... of which no Attendance was taken (not COMPLETED). */
  noAttendance: number;
  /** ... of which no Session notes were written. */
  noNotes: number;
  /** Homework of the window not graded in time (HomeworkGradingOverdue). */
  ungradedHomework: number;
}

export interface UpRankCheck {
  from: TutorRank;
  /** The rank it would go to; null at the top. */
  to: TutorRank | null;
  eligible: boolean;
  seniority: { months: number; required: number; ok: boolean };
  rating: { average: number | null; count: number; ok: boolean };
  violations: { count: number; ok: boolean };
  responsibility: {
    sessions: number;
    noAttendance: number;
    noNotes: number;
    ungradedHomework: number;
    ok: boolean;
  };
}

/** Every condition of docs/11 §6, each with its numbers, and whether all of them hold. */
export function upRankEligibility(f: UpRankFacts, now: Date): UpRankCheck {
  const to = nextRank(f.rank);
  const required = f.rank === 'TT' ? 0 : UPRANK_MONTHS[f.rank];
  const months = monthsBetween(f.since, now);
  const count = f.scores.length;
  const average = count
    ? Math.round((f.scores.reduce((sum, s) => sum + s, 0) / count) * 100) / 100
    : null;
  const seniority = { months, required, ok: to !== null && months >= required };
  const rating = {
    average,
    count,
    ok: count >= UPRANK_MIN_RATINGS && average !== null && average >= UPRANK_MIN_AVERAGE,
  };
  const violations = { count: f.violations, ok: f.violations === 0 };
  const responsibility = {
    sessions: f.sessions,
    noAttendance: f.noAttendance,
    noNotes: f.noNotes,
    ungradedHomework: f.ungradedHomework,
    ok: f.noAttendance === 0 && f.noNotes === 0 && f.ungradedHomework === 0,
  };
  return {
    from: f.rank,
    to,
    eligible: seniority.ok && rating.ok && violations.ok && responsibility.ok,
    seniority,
    rating,
    violations,
    responsibility,
  };
}
