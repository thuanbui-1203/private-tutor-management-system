/**
 * The up-rank queue (docs/11 §6, S5): who may go up one rank, with each condition counted since
 * the last rank change (or the hire). The rules live in @tms/contracts (`upRankEligibility`).
 */
import type { TutorRank, UpRankCheck } from '@tms/contracts';

export type { UpRankCheck };

export interface UpRankRow {
  tutorId: string;
  code: string;
  nextCode: string | null;
  displayName: string | null;
  phone: string | null;
  rank: TutorRank;
  since: string;
  check: UpRankCheck;
  ratings: { ratingId: string; score: number; comment: string | null; month: string }[];
}
