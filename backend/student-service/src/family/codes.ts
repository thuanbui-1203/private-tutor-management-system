import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

/** A family link code is valid for 72 hours (docs/08 §3.1). */
export const FAMILY_CODE_TTL_MS = 72 * 60 * 60 * 1000;
/** The 5th wrong try locks the code. */
export const FAMILY_CODE_MAX_TRIES = 5;
/** Wrong codes entered without a link id: at most this many per user per hour. */
export const FAMILY_CODE_FAILURE_WINDOW_MS = 60 * 60 * 1000;

/** Six random digits, leading zeros kept. */
export const newFamilyCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/**
 * Only an HMAC of the code is stored: a database dump alone does not give the codes away, and the
 * same code always has the same hash, so a code entered on its own can be looked up.
 * FAMILY_CODE_SECRET must be set in production.
 */
export function hashFamilyCode(code: string): string {
  const secret = process.env.FAMILY_CODE_SECRET || 'tms-family-code-dev-secret';
  return createHmac('sha256', secret).update(code).digest('hex');
}

export function familyCodeMatches(code: string, hash: string): boolean {
  const a = Buffer.from(hashFamilyCode(code), 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
