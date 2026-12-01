import { z } from 'zod';
import { AttendanceStatus, ClassKind, Role, SessionStatus, StudentStatus } from './enums';
import { Contact, Id, IsoDate, IsoDateTime } from './primitives';

// Request / response bodies of the synchronous service-to-service calls.
// `/internal/**` paths are blocked at the API gateway; only services call them.

/**
 * student-service `GET /internal/students/{id}`, called by class-service when enrolling. A Student
 * belongs to the centre, not to one Tutor (docs/08 C9); who teaches them comes from
 * `/internal/students/{id}/access`.
 */
export const InternalStudentResponse = z.object({
  id: Id,
  fullName: z.string().min(1).max(100),
  status: StudentStatus,
  payerContact: Contact,
  /**
   * Under 18 today (Vietnam date) and no primary Parent linked yet (docs/08 §3.1): the Student may
   * not be enrolled in a paid Class. Defaults to false so an older student-service never blocks.
   */
  guardianRequired: z.boolean().default(false),
  /**
   * Under 18 today (Vietnam date). A minor sends a class or tutor they like to their Parent as a
   * proposal (docs/08 §4.1). Defaults to false so an older student-service never claims it.
   */
  minor: z.boolean().default(false),
  /**
   * Why the Student may not join a paid Class yet, or null (docs/hoc-sinh-phu-huynh.md §7):
   * GUARDIAN_REQUIRED (a minor with no primary Parent), PARENT_NOT_VERIFIED (the paying primary
   * Parent signed up on their own and the centre has not verified them yet), PAYER_REQUIRED (an
   * adult whose Payer is still PRIMARY_PARENT with no Parent linked). Defaults to null so an
   * older student-service never blocks; class-service then falls back to `guardianRequired`.
   */
  paidEnrollmentBlock: z
    .enum(['GUARDIAN_REQUIRED', 'PARENT_NOT_VERIFIED', 'PAYER_REQUIRED'])
    .nullable()
    .default(null),
});
export type InternalStudentResponse = z.infer<typeof InternalStudentResponse>;

/** identity-service `GET /internal/users/{id}`: a user's e-mail, role and status. */
export const InternalUserResponse = z.object({
  id: Id,
  email: z.email(),
  role: Role,
  status: z.enum(['PENDING', 'ACTIVE', 'DISABLED']),
});
export type InternalUserResponse = z.infer<typeof InternalUserResponse>;

/**
 * identity-service `POST /internal/family-invitations`, called by student-service when a family
 * link code is sent by e-mail (docs/08 §3.1). Identity owns the mail path (the same SMTP sender as
 * the activation e-mail); it builds the link from `linkId`. The code travels only in the e-mail.
 */
export const InternalFamilyInvitationRequest = z.object({
  to: z.email(),
  /** PARENT_INVITES_CHILD: a Parent invites their child; STUDENT_INVITES_GUARDIAN: the reverse. */
  direction: z.enum(['PARENT_INVITES_CHILD', 'STUDENT_INVITES_GUARDIAN']),
  inviterName: z.string().min(1).max(100),
  studentName: z.string().min(1).max(100),
  linkId: Id,
  code: z.string().regex(/^\d{6}$/),
  expiresAt: IsoDateTime,
});
export type InternalFamilyInvitationRequest = z.infer<typeof InternalFamilyInvitationRequest>;

export const InternalFamilyInvitationResponse = z.object({ sent: z.boolean() });
export type InternalFamilyInvitationResponse = z.infer<typeof InternalFamilyInvitationResponse>;

/** class-service `GET /internal/tutors/{id}/open-classes`, called by identity-service before disabling a Tutor (BR-CL-08). */
export const InternalOpenClassesResponse = z.object({
  tutorId: Id,
  classIds: z.array(Id),
});
export type InternalOpenClassesResponse = z.infer<typeof InternalOpenClassesResponse>;

/**
 * class-service `GET /internal/students/{id}/tutors`, called by student-service before a Tutor
 * changes a Student (docs/08 P1): the Tutors of the Classes where the Student has a live
 * Enrollment (PENDING, AWAITING_PAYMENT, ACTIVE or PAUSED) right now. A Tutor may change a
 * centre Student only while no other Tutor teaches them, so one Tutor never pauses or withdraws
 * a Student from another Tutor's Classes or rewrites the Payer contact the other Tutors bill.
 */
export const InternalStudentTutorsResponse = z.object({
  studentId: Id,
  tutorIds: z.array(Id),
});
export type InternalStudentTutorsResponse = z.infer<typeof InternalStudentTutorsResponse>;

/**
 * billing-service `GET /internal/students/{id}/open-invoices`, called by
 * student-service before Anonymisation (BR-ST-08). "Open" means any status
 * other than PAID or VOID, DRAFT included.
 */
export const InternalOpenInvoicesResponse = z.object({
  studentId: Id,
  invoiceIds: z.array(Id),
});
export type InternalOpenInvoicesResponse = z.infer<typeof InternalOpenInvoicesResponse>;

/**
 * identity-service `POST /internal/invitations`, called by student-service when
 * a Student is created (BR-ST-04). Creates the Firebase user, the `users` row
 * and a single-use Invitation valid for 7 days (BR-AU-02).
 */
export const InternalCreateInvitationRequest = z.object({
  email: z.email(),
  fullName: z.string().min(1).max(100),
  role: Role.extract(['PARENT', 'STUDENT']),
  invitedBy: Id,
});
export type InternalCreateInvitationRequest = z.infer<typeof InternalCreateInvitationRequest>;

export const InternalCreateInvitationResponse = z.object({
  invitationId: Id,
  userId: Id,
  expiresAt: IsoDateTime,
});
export type InternalCreateInvitationResponse = z.infer<typeof InternalCreateInvitationResponse>;

/**
 * student-service `GET /internal/students/{id}/access?userId=`: how a signed-in user
 * relates to a Student, so other services (Class, Schedule, Billing) can apply the
 * same visibility rules (BR-ST-06, BR-SC-10) without knowing who the Parents are.
 * `relation` is null when the user may not see the Student at all. `tutor` means the user
 * teaches (or taught) the Student in one of their Classes, or added them (docs/08 P1).
 */
export const StudentRelation = z.enum(['tutor', 'primary-parent', 'secondary-parent', 'self']);
export type StudentRelation = z.infer<typeof StudentRelation>;

export const InternalStudentAccessResponse = z.object({
  studentId: Id,
  userId: Id,
  relation: StudentRelation.nullable(),
  /**
   * Whether the user receives and settles this Student's Invoices (BR-ST-05): the primary
   * Parent of a Student paid for by their Parent, or the Student who pays for themselves.
   * Defaults to false so an older student-service never grants Payer rights by accident.
   */
  isPayer: z.boolean().default(false),
  /**
   * The user is a Tutor who added this Student's record: CREATED, or LEGACY (their own Student
   * before P1). With who teaches the Student now (class-service), it decides whether a Tutor
   * may enroll or change the Student (docs/08 P1). Defaults to false, like isPayer.
   */
  addedRecord: z.boolean().default(false),
  /**
   * The Student is under 18 today (Vietnam date). A minor Student reads their own Invoices, never
   * pays them (docs/10, "Học sinh dưới 18 tuổi xem học phí"). Defaults to false.
   */
  minor: z.boolean().default(false),
});
export type InternalStudentAccessResponse = z.infer<typeof InternalStudentAccessResponse>;

/**
 * student-service `GET /internal/tutors/{id}/payers`: the users who settle the Invoices of the
 * Students this Tutor teaches (BR-ST-05), so billing-service shows a Tutor only their own Payers'
 * bank details (ADR-0006).
 */
export const InternalTutorPayersResponse = z.object({
  tutorId: Id,
  userIds: z.array(Id),
});
export type InternalTutorPayersResponse = z.infer<typeof InternalTutorPayersResponse>;

/**
 * class-service `GET /internal/classes/{id}/roster`, called by academic-service the first time it
 * meets a Class it has no complete copy of (a Class made before academic-service existed, docs/08
 * §5.1). Events keep the copy up to date afterwards. `members`: every Student who joined the
 * Class (PENDING and REJECTED Enrollments never did); `leftAt` is set once they withdrew.
 */
export const InternalClassRosterResponse = z.object({
  classId: Id,
  tutorId: Id,
  kind: ClassKind,
  open: z.boolean(),
  members: z.array(
    z.object({
      studentId: Id,
      studentName: z.string().min(1).max(100),
      joinedAt: IsoDate,
      leftAt: IsoDate.nullable(),
    }),
  ),
});
export type InternalClassRosterResponse = z.infer<typeof InternalClassRosterResponse>;

/**
 * schedule-service `GET /internal/classes/{id}/sessions`, the other half of academic-service's
 * first copy of a Class: every Session (its state as SessionChanged carries it) and every
 * Attendance record, for progress reports (docs/08 §5.1).
 */
export const InternalClassSessionsResponse = z.object({
  classId: Id,
  sessions: z.array(
    z.object({
      sessionId: Id,
      startAt: IsoDateTime,
      endAt: IsoDateTime,
      status: SessionStatus,
    }),
  ),
  attendance: z.array(
    z.object({
      sessionId: Id,
      studentId: Id,
      status: AttendanceStatus,
      date: IsoDate,
    }),
  ),
});
export type InternalClassSessionsResponse = z.infer<typeof InternalClassSessionsResponse>;

/**
 * class-service `GET /internal/students/{id}/classes`: every Class the Student joined (as in
 * InternalClassRosterResponse). academic-service copies the ones it has no complete copy of before
 * listing a Student's work across Classes (docs/08 §5.1).
 */
export const InternalStudentClassesResponse = z.object({
  studentId: Id,
  classIds: z.array(Id),
});
export type InternalStudentClassesResponse = z.infer<typeof InternalStudentClassesResponse>;

/**
 * student-service `GET /internal/learners/free-slots?userId=&role=&studentId=`: a Student's free
 * weekly slots from the learning profile (docs/08 §3.2), for the schedule match of the catalog and
 * the Tutor directory (docs/10, "Khớp lịch"). Without `studentId` it is the caller's own Student
 * (a STUDENT). The caller must be the Student, one of their Parents, a Tutor teaching them now, or
 * the centre; anyone else gets 404. Times are Vietnam time (BR-SYS-02).
 */
export const InternalLearnerSlotsResponse = z.object({
  studentId: Id,
  slots: z.array(
    z.object({
      weekday: z.number().int().min(1).max(7),
      start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    }),
  ),
});
export type InternalLearnerSlotsResponse = z.infer<typeof InternalLearnerSlotsResponse>;
