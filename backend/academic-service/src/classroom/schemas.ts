import { z } from 'zod';

/**
 * BR-AC-02: a meeting link is https on meet.google.com, zoom.us or a zoom.us subdomain, nothing
 * else (no phishing look-alikes, no javascript: links).
 */
export function isMeetingUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    (host === 'meet.google.com' || host === 'zoom.us' || host.endsWith('.zoom.us'))
  );
}

const MeetingUrl = z
  .string()
  .trim()
  .max(500)
  .refine(isMeetingUrl, { message: 'only https links on meet.google.com or zoom.us (BR-AC-02)' });

/** https only: a link to Drive, YouTube or any page. */
const HttpsUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => /^https:\/\/[^\s]+$/i.test(v) && URL.canParse(v), {
    message: 'an https link is required',
  });

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  text(max)
    .nullish()
    .transform((v) => v || null);

export const MeetingInput = z.object({ meetingUrl: MeetingUrl.nullable() });
export type MeetingInput = z.infer<typeof MeetingInput>;

export const NoteInput = z.object({
  topic: optionalText(200),
  summary: optionalText(4000),
  homework: optionalText(2000),
  /** Overrides the Class's link for this Session; null = the Class's. */
  meetingUrl: MeetingUrl.nullish().transform((v) => v || null),
});
export type NoteInput = z.infer<typeof NoteInput>;

export const MaterialInput = z
  .object({
    title: text(200).min(1),
    sessionId: z.uuid().optional(),
    kind: z.enum(['FILE', 'LINK']),
    fileId: z.uuid().optional(),
    url: HttpsUrl.optional(),
    note: optionalText(1000),
  })
  .refine((m) => (m.kind === 'FILE' ? !!m.fileId && !m.url : !!m.url && !m.fileId), {
    message: 'a FILE material has a fileId, a LINK material a url',
    path: ['kind'],
  });
export type MaterialInput = z.infer<typeof MaterialInput>;

export const AssignmentInput = z.object({
  title: text(200).min(1),
  instructions: text(5000).min(1),
  sessionId: z.uuid().optional(),
  dueAt: z.iso.datetime({ offset: true }),
  allowLate: z.boolean().default(false),
  maxScore: z.number().int().min(1).max(100).default(10),
  fileIds: z.array(z.uuid()).max(5).default([]),
});
export type AssignmentInput = z.infer<typeof AssignmentInput>;

export const SubmissionInput = z
  .object({
    studentId: z.uuid(),
    text: optionalText(10000),
    fileIds: z.array(z.uuid()).max(5).default([]),
  })
  .refine((s) => !!s.text || s.fileIds.length > 0, {
    message: 'a submission needs text or at least one file',
    path: ['text'],
  });
export type SubmissionInput = z.infer<typeof SubmissionInput>;

export const GradeInput = z
  .object({
    /** GRADE: a score; RETURN: back to the Student to redo (RETURNED), with a comment. */
    action: z.enum(['GRADE', 'RETURN']),
    score: z.number().min(0).max(100).multipleOf(0.25).optional(),
    comment: optionalText(4000),
    fileIds: z.array(z.uuid()).max(5).default([]),
  })
  .refine((g) => (g.action === 'GRADE' ? g.score !== undefined : g.score === undefined), {
    message: 'GRADE needs a score, RETURN takes none',
    path: ['score'],
  })
  .refine((g) => g.action === 'GRADE' || !!g.comment, {
    message: 'say what to redo',
    path: ['comment'],
  });
export type GradeInput = z.infer<typeof GradeInput>;

export const FileUpload = z.object({
  name: text(200).min(1),
  contentBase64: z.string().min(1),
});
export type FileUpload = z.infer<typeof FileUpload>;

/** Family viewers name the Student whose part they look at. */
export const StudentQuery = z.object({ studentId: z.uuid().optional() });
export type StudentQuery = z.infer<typeof StudentQuery>;

export const ProgressQuery = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  classId: z.uuid().optional(),
});
export type ProgressQuery = z.infer<typeof ProgressQuery>;
