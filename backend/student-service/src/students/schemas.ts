import { z } from 'zod';
import { Id, isProvinceCode, VnPhone } from '@tms/contracts';

const name = z.string().trim().min(1).max(100);
/** A Vietnamese mobile, 10 digits (docs/11 S1): required for a Parent, optional for a Student. */
const phone = VnPhone;
const province = z.number().int().refine(isProvinceCode, { message: 'unknown province' });
const email = z.email().transform((e) => e.toLowerCase());

export const NewParent = z.object({
  fullName: name,
  phone,
  email: email.optional(),
  provinceCode: province.optional(),
});

/** Either link an existing Parent or create one, and say whether they are primary. */
export const ParentLink = z.union([
  z.object({ parentId: Id, isPrimary: z.boolean() }),
  NewParent.extend({ isPrimary: z.boolean() }),
]);
export type ParentLink = z.infer<typeof ParentLink>;

/** A Student belongs to the centre (docs/08 C9): no tutorId; an old client's one is ignored. */
export const CreateStudent = z.object({
  fullName: name,
  dob: z.iso.date(),
  email: email.optional(),
  phone: phone.optional(),
  provinceCode: province.optional(),
  school: z.string().trim().max(150).optional(),
  grade: z.number().int().min(1).max(12).optional(),
  note: z.string().max(5000).optional(),
  /** Defaults to PRIMARY_PARENT when there is one, SELF otherwise. */
  payer: z.enum(['PRIMARY_PARENT', 'SELF']).optional(),
  parents: z.array(ParentLink).max(10).default([]),
  /** Send an Invitation (BR-ST-04). Default true. */
  invite: z.boolean().default(true),
});
export type CreateStudent = z.infer<typeof CreateStudent>;

export const UpdateStudent = z
  .object({
    fullName: name,
    dob: z.iso.date(),
    email: email.nullable(),
    phone: phone.nullable(),
    provinceCode: province.nullable(),
    school: z.string().trim().max(150).nullable(),
    grade: z.number().int().min(1).max(12).nullable(),
    note: z.string().max(5000).nullable(),
    payer: z.enum(['PRIMARY_PARENT', 'SELF']),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' });
export type UpdateStudent = z.infer<typeof UpdateStudent>;

export const UpdateParent = NewParent.partial().refine((v) => Object.keys(v).length > 0, {
  message: 'nothing to update',
});

/** Between 3 and 100 years ago, so a typo such as 2100 is refused at the door. */
export const BirthDate = z.iso.date().refine(
  (d) => {
    const year = Number(d.slice(0, 4));
    const now = new Date().getUTCFullYear();
    return year <= now - 3 && year >= now - 100;
  },
  { message: 'not a plausible date of birth' },
);

/** A Student's own profile at sign-up (POST /students/me), or a child a Parent adds. */
export const SelfProfile = z.object({
  fullName: name,
  dob: BirthDate,
  school: z.string().trim().max(150).optional(),
  grade: z.number().int().min(1).max(12).optional(),
});
export type SelfProfile = z.infer<typeof SelfProfile>;

/** The signed-in Parent's own contact (PUT /parents/me). */
export const ParentProfile = z.object({
  fullName: name,
  phone,
  provinceCode: province.nullable().optional(),
});
export type ParentProfile = z.infer<typeof ParentProfile>;

export const ListStudents = z.object({
  status: z.enum(['ACTIVE', 'PAUSED', 'GRADUATED', 'DROPPED']).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** GET /parents/verifications ("Duyệt phụ huynh"). */
export const ParentVerificationQuery = z.object({
  status: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).default('PENDING'),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ParentVerificationQuery = z.infer<typeof ParentVerificationQuery>;

/** POST /parents/{id}/verify | /reject: a reason is required to reject. */
export const ParentReview = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('VERIFY') }),
  z.object({ decision: z.literal('REJECT'), reason: z.string().trim().min(1).max(500) }),
]);
export type ParentReview = z.infer<typeof ParentReview>;

/** `?ids=a,b,c`: up to 100 Student ids. */
export const ContactsQuery = z.object({
  ids: z
    .string()
    .transform((v) => v.split(',').filter(Boolean))
    .pipe(z.array(Id).min(1).max(100)),
});
