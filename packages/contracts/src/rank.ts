import { z } from 'zod';

/**
 * A Tutor's rank (docs/11 §1): Cơ bản, Tiêu chuẩn, Tiên tiến. Every hired Tutor starts at `C`;
 * a rank never goes down.
 */
export const TutorRank = z.enum(['C', 'TC', 'TT']);
export type TutorRank = z.infer<typeof TutorRank>;

export const RANK_LABEL: Record<TutorRank, string> = {
  C: 'Cơ bản',
  TC: 'Tiêu chuẩn',
  TT: 'Tiên tiến',
};

/**
 * Hourly pay of each rank, VND per hour of SCHEDULED teaching (docs/11 §1). billing-service
 * keeps the same values, dated, in its `rank_rates` table; this copy prefills forms.
 */
export const RANK_RATE_PER_HOUR: Record<TutorRank, number> = {
  C: 50_000,
  TC: 70_000,
  TT: 85_000,
};

/** The rank above, or null at the top. */
export const nextRank = (rank: TutorRank): TutorRank | null =>
  rank === 'C' ? 'TC' : rank === 'TC' ? 'TT' : null;

/** `YYXXX`: two digits of the year, three random digits (docs/11 §2). */
export const CodeNumber = z.string().regex(/^\d{5}$/, 'expected 5 digits');

/** `GS.<rank>.<YYXXX>`: only the rank prefix changes on a rank up. */
export const tutorCode = (rank: TutorRank, number: string) => `GS.${rank}.${number}`;
/** `HS.<YYXXX>`. */
export const studentCode = (number: string) => `HS.${number}`;

/**
 * A free `YYXXX` of the year `year2` (two digits), chosen at random among the numbers not in
 * `used`; null when all 1000 of that year are taken.
 */
export function pickCodeNumber(
  year2: string,
  used: ReadonlySet<string>,
  random: () => number = Math.random,
): string | null {
  const free: string[] = [];
  for (let n = 0; n < 1000; n++) {
    const number = `${year2}${String(n).padStart(3, '0')}`;
    if (!used.has(number)) free.push(number);
  }
  return free.length ? free[Math.floor(random() * free.length)] : null;
}

/** Two digits of the Vietnam calendar year of `at` (BR-SYS-02). */
export const yearDigits = (at: Date) =>
  new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(2, 4);
