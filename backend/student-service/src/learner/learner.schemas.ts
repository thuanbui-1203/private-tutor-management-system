import { z } from 'zod';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM');

/** A valid IANA time zone name, e.g. Asia/Tokyo. */
const timezone = z
  .string()
  .min(1)
  .max(50)
  .refine(
    (tz) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return tz.includes('/') || tz === 'UTC';
      } catch {
        return false;
      }
    },
    { message: 'not an IANA time zone' },
  );

export const LEVELS = ['WEAK', 'AVERAGE', 'GOOD', 'EXCELLENT'] as const;

/** Where the Student learns (docs/08 §3.2): a Vietnamese ward, or abroad with a time zone. */
const Area = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('VN'),
    provinceCode: z.number().int().positive(),
    wardCode: z.number().int().positive().nullable().default(null),
  }),
  z.object({
    kind: z.literal('ABROAD'),
    country: z
      .string()
      .regex(/^[A-Za-z]{2}$/, 'expected an ISO 3166-1 alpha-2 code')
      .transform((c) => c.toUpperCase())
      .refine((c) => c !== 'VN', { message: 'Vietnam is a VN area' }),
    timezone,
  }),
]);

const Slot = z
  .object({ weekday: z.number().int().min(1).max(7), start: time, end: time })
  .refine((s) => s.start < s.end, { message: 'start must be before end', path: ['end'] });

/** PUT /students/{id}/learning-profile: the whole profile (docs/08 §3.2). */
export const LearningProfileBody = z.object({
  school: z.string().trim().max(150).nullable().default(null),
  grade: z.number().int().min(1).max(12).nullable().default(null),
  programme: z.enum(['MOET', 'SPECIALIZED', 'INTERNATIONAL', 'BILINGUAL']).nullable().default(null),
  subjectLevels: z
    .array(z.object({ subject: z.string().trim().min(1).max(50), level: z.enum(LEVELS) }))
    .max(20)
    .refine((l) => new Set(l.map((s) => s.subject.toLowerCase())).size === l.length, {
      message: 'one level per subject',
    })
    .default([]),
  goals: z.string().trim().max(1000).nullable().default(null),
  area: Area.nullable().default(null),
  mode: z.enum(['OFFLINE', 'ONLINE', 'HYBRID']).nullable().default(null),
  freeSlots: z.array(Slot).max(28).default([]),
});
export type LearningProfileBody = z.infer<typeof LearningProfileBody>;

/** POST /students/{id}/placement-surveys: one subject, self-assessed; never graded. */
export const PlacementSurveyBody = z.object({
  subject: z.string().trim().min(1).max(50),
  selfLevel: z.number().int().min(1).max(5),
  lastScore: z.string().trim().max(20).optional(),
  weakAreas: z.string().trim().max(1000).optional(),
  goal: z.string().trim().max(1000).optional(),
  /**
   * The learning request (class-service, docs/08 §4.2) the survey goes with. Not checked here:
   * the survey is about the family's own Student either way.
   */
  learningRequestId: z.uuid().optional(),
});
export type PlacementSurveyBody = z.infer<typeof PlacementSurveyBody>;
