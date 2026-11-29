import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { InternalLearnerSlotsResponse } from '@tms/contracts';
import { z } from 'zod';
import type { AuthUser } from './auth';
import { HttpError, InternalHttpClient } from './http-client';

/** A free weekly slot: ISO weekday (1 = Monday) and a Vietnam-time window `HH:MM`–`HH:MM`. */
export interface FreeWeeklySlot {
  weekday: number;
  start: string;
  end: string;
}

const SLOT = /^([1-7])@([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * `slots=1@18:00-20:00,3@19:00-21:00`: the Student's free weekly slots given explicitly (docs/10,
 * "Khớp lịch"); at most 28, each start before its end.
 */
export const SlotsParam = z
  .string()
  .trim()
  .max(28 * 14)
  .transform((s, ctx): FreeWeeklySlot[] => {
    const out: FreeWeeklySlot[] = [];
    for (const part of s.split(',').filter(Boolean)) {
      const m = part.trim().match(SLOT);
      if (!m || `${m[2]}:${m[3]}` >= `${m[4]}:${m[5]}`) {
        ctx.addIssue({ code: 'custom', message: `bad slot "${part}" (expected 1@18:00-20:00)` });
        return z.NEVER;
      }
      out.push({ weekday: Number(m[1]), start: `${m[2]}:${m[3]}`, end: `${m[4]}:${m[5]}` });
    }
    if (out.length > 28) {
      ctx.addIssue({ code: 'custom', message: 'at most 28 slots' });
      return z.NEVER;
    }
    return out;
  });

/** Query fields of the schedule match, for the catalog and the Tutor directory. */
export const scheduleMatchQuery = {
  slots: SlotsParam.optional(),
  /** `mine` (the signed-in Student) or a Student's id: their learning profile's free slots. */
  slotsOf: z.union([z.literal('mine'), z.uuid()]).optional(),
  /** `match`: best schedule match first (needs slots or slotsOf), across all pages. */
  sort: z.enum(['match']).optional(),
};

/** "Khớp x/y khung giờ" of one item (docs/10). */
export interface SlotMatch {
  matched: number;
  total: number;
}

export const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * The Student's free slots the request asks to compare with, or null when it asks for none.
 * `slotsOf` reads the learning profile from student-service (who may read it is checked there:
 * the Student, a Parent, a Tutor teaching them now, the centre; anyone else 404). A guest may
 * only send `slots`.
 */
export async function resolveSlots(
  learners: LearnerSlotsClient,
  actor: AuthUser | undefined,
  q: { slots?: FreeWeeklySlot[]; slotsOf?: string; sort?: 'match' },
): Promise<FreeWeeklySlot[] | null> {
  let slots: FreeWeeklySlot[] | null = q.slots ?? null;
  if (q.slotsOf) {
    if (!actor) throw new UnauthorizedException('sign in to compare with a learning profile');
    slots = (await learners.of(actor, q.slotsOf === 'mine' ? undefined : q.slotsOf)).slots;
  }
  if (q.sort === 'match' && slots === null) {
    throw new BadRequestException('sort=match needs slots or slotsOf');
  }
  return slots;
}

/** student-service `GET /internal/learners/free-slots` (timeout 2 s, retries, breaker). */
export class LearnerSlotsClient {
  private readonly client = new InternalHttpClient(
    process.env.STUDENT_SERVICE_URL ?? 'http://student-service:3002',
  );

  async of(actor: AuthUser, studentId?: string): Promise<InternalLearnerSlotsResponse> {
    const query = new URLSearchParams({ userId: actor.id, role: actor.role });
    if (studentId) query.set('studentId', studentId);
    try {
      return await this.client.get(
        `/internal/learners/free-slots?${query.toString()}`,
        InternalLearnerSlotsResponse,
      );
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) {
        throw new NotFoundException('student not found');
      }
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    }
  }
}
