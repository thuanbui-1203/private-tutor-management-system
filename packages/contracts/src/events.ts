import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  AttendanceStatus,
  ClassKind,
  ConfirmationStatus,
  EnrollmentStatus,
  FeeType,
  InvoiceKind,
  InvoiceStatus,
  LeaveStatus,
  PaymentMethod,
  Role,
  SessionReviewStatus,
  SessionStatus,
  StudentStatus,
  WithdrawReason,
} from './enums';
import { Contact, Id, IsoDate, IsoDateTime, Money, Period } from './primitives';
import { TutorRank } from './rank';
import { RecruitmentInvitation, RecruitmentStage } from './recruitment';
import { ViolationType } from './violations';

/** A phone as stored after VnPhone: 10 digits. */
const PhoneDigits = z.string().regex(/^0\d{9}$/);
/** `GS.<C|TC|TT>.<YYXXX>` and `HS.<YYXXX>` (docs/11 §2). */
const TutorCodeText = z.string().regex(/^GS\.(C|TC|TT)\.\d{5}$/);
const StudentCodeText = z.string().regex(/^HS\.\d{5}$/);

/** Services that publish or consume events. `schedule` is Schedule & Attendance. */
export const ServiceName = z.enum([
  'identity',
  'student',
  'class',
  'schedule',
  'academic',
  'billing',
  'notification',
  'tutor',
]);
export type ServiceName = z.infer<typeof ServiceName>;

/** A Tutor profile's verification status (tutor-service, docs/07 §2). */
export const TutorProfileStatus = z.enum([
  'DRAFT',
  'SUBMITTED',
  'NEEDS_CHANGES',
  'VERIFIED',
  'REJECTED',
  'SUSPENDED',
]);

interface EventDefinition<D extends z.ZodType> {
  /** `<aggregate>.<action>` on exchange `tms.events` (docs/02-cac-service.md §10). */
  routingKey: string;
  producer: ServiceName;
  consumers: readonly ServiceName[];
  data: D;
}

const define = <D extends z.ZodType>(def: EventDefinition<D>) => def;

const distinct = <T>(items: T[]) => new Set(items).size === items.length;

/**
 * Every business event, matching docs/01-nghiep-vu.md §5. A test reads that
 * table and fails if this catalog and the doc disagree.
 */
export const EVENT_CATALOG = {
  UserRegistered: define({
    routingKey: 'user.registered',
    producer: 'identity',
    consumers: ['student', 'notification'],
    data: z.object({
      userId: Id,
      email: z.email(),
      role: Role,
      /** Signed up on their own: not yet linked to records others created about this e-mail. */
      selfRegistered: z.boolean().optional(),
      /**
       * A Student who signs up on their own may give their name and date of birth (docs/08 §3.1):
       * student-service then creates their centre Student record, linked to this account only.
       */
      fullName: z.string().trim().min(1).max(100).optional(),
      dob: IsoDate.optional(),
    }),
  }),
  InvitationCreated: define({
    routingKey: 'invitation.created',
    producer: 'identity',
    consumers: ['notification'],
    data: z.object({ invitationId: Id, userId: Id, email: z.email(), expiresAt: IsoDateTime }),
  }),
  // A Student belongs to the centre, not to one Tutor (docs/08 C9): no tutorId.
  StudentCreated: define({
    routingKey: 'student.created',
    producer: 'student',
    consumers: ['billing', 'notification'],
    data: z.object({
      studentId: Id,
      fullName: z.string().min(1).max(100),
      payerContact: Contact,
    }),
  }),
  StudentUpdated: define({
    routingKey: 'student.updated',
    producer: 'student',
    consumers: ['billing', 'notification'],
    data: z.object({
      studentId: Id,
      fullName: z.string().min(1).max(100),
      payerContact: Contact,
    }),
  }),
  StudentStatusChanged: define({
    routingKey: 'student.status-changed',
    producer: 'student',
    consumers: ['class', 'billing'],
    data: z
      .object({ studentId: Id, from: StudentStatus, to: StudentStatus })
      .refine((d) => d.from !== d.to, { message: 'from and to must differ' }),
  }),
  ClassCreated: define({
    routingKey: 'class.created',
    producer: 'class',
    consumers: ['billing', 'schedule', 'academic'],
    data: z
      .object({
        classId: Id,
        tutorId: Id,
        feeType: FeeType,
        feeAmount: Money,
        chargeAbsent: z.boolean(),
        effectiveFrom: Period,
        /** Absent on events published before P4: REGULAR. */
        kind: ClassKind.optional(),
      })
      .refine((d) => d.kind !== 'TRIAL' || (d.feeType === 'PER_SESSION' && d.feeAmount === 0), {
        message: 'a TRIAL class is free: PER_SESSION with feeAmount 0 (docs/08 C3)',
        path: ['feeAmount'],
      }),
  }),
  ClassUpdated: define({
    routingKey: 'class.updated',
    producer: 'class',
    consumers: ['billing', 'schedule', 'academic'],
    data: z.object({
      classId: Id,
      tutorId: Id,
      feeType: FeeType,
      feeAmount: Money,
      chargeAbsent: z.boolean(),
      effectiveFrom: Period,
      /** Absent on events published before P4: REGULAR. */
      kind: ClassKind.optional(),
    }),
  }),
  ClassClosed: define({
    routingKey: 'class.closed',
    producer: 'class',
    consumers: ['schedule', 'academic'],
    data: z.object({ classId: Id }),
  }),
  StudentEnrolled: define({
    routingKey: 'enrollment.enrolled',
    producer: 'class',
    consumers: ['schedule', 'billing', 'student', 'academic'],
    data: z
      .object({
        enrollmentId: Id,
        classId: Id,
        /**
         * The Class's Tutor: student-service derives which Tutors teach which Students from it
         * (docs/08 P1). Optional only so events published before P1 still parse.
         */
        tutorId: Id.optional(),
        studentId: Id,
        studentName: z.string().min(1).max(100),
        feeType: FeeType,
        status: EnrollmentStatus.extract(['ACTIVE', 'AWAITING_PAYMENT']),
        joinedAt: IsoDate,
        /**
         * The Class's kind (absent before P4: REGULAR). A TRIAL enrollment does not make the
         * Tutor one who teaches the Student (no access to the family's details, docs/08 §4.2).
         */
        classKind: ClassKind.optional(),
      })
      // BR-CL-07: Monthly-fee Classes start AWAITING_PAYMENT, Per-session Classes ACTIVE.
      .refine((d) => (d.feeType === 'MONTHLY') === (d.status === 'AWAITING_PAYMENT'), {
        message: 'MONTHLY enrollments start AWAITING_PAYMENT, PER_SESSION ones ACTIVE',
        path: ['status'],
      }),
  }),
  EnrollmentConfirmed: define({
    routingKey: 'enrollment.confirmed',
    producer: 'schedule',
    consumers: ['class', 'notification'],
    data: z.object({ enrollmentId: Id, classId: Id, studentId: Id }),
  }),
  EnrollmentSyncFailed: define({
    routingKey: 'enrollment.sync-failed',
    producer: 'schedule',
    consumers: ['class'],
    data: z.object({
      enrollmentId: Id,
      classId: Id,
      studentId: Id,
      error: z.string().min(1).max(500),
    }),
  }),
  StudentWithdrawn: define({
    routingKey: 'enrollment.withdrawn',
    producer: 'class',
    consumers: ['schedule', 'billing', 'academic'],
    data: z.object({ enrollmentId: Id, classId: Id, studentId: Id, reason: WithdrawReason }),
  }),
  SessionScheduled: define({
    routingKey: 'session.scheduled',
    producer: 'schedule',
    consumers: ['billing', 'notification'],
    data: z.object({
      sessionId: Id,
      classId: Id,
      startAt: IsoDateTime,
      studentIds: z.array(Id).refine(distinct, { message: 'studentIds must be unique' }),
    }),
  }),
  SessionCancelled: define({
    routingKey: 'session.cancelled',
    producer: 'schedule',
    consumers: ['billing', 'notification'],
    data: z.object({ sessionId: Id, reason: z.string().min(1).max(500), cancelledBy: Id }),
  }),
  SessionRescheduled: define({
    routingKey: 'session.rescheduled',
    producer: 'schedule',
    consumers: ['billing', 'notification'],
    data: z
      .object({
        oldSessionId: Id,
        newSessionId: Id,
        classId: Id,
        newStartAt: IsoDateTime,
        studentIds: z.array(Id).refine(distinct, { message: 'studentIds must be unique' }),
      })
      .refine((d) => d.oldSessionId !== d.newSessionId, {
        message: 'oldSessionId and newSessionId must differ',
      }),
  }),
  /**
   * The whole current state of one Session, published whenever it is created or its status
   * changes (docs/08 §4.1). Other services keep a copy from it without calling schedule-service:
   * class-service for the catalog's weekday / time filter, tutor-service for a Tutor's real free
   * slots and teaching stats. A newer event replaces an older one (compare `occurredAt`).
   */
  SessionChanged: define({
    routingKey: 'session.changed',
    producer: 'schedule',
    // billing: the scheduled length of a Session is what the Tutor is paid for (docs/11 §1).
    consumers: ['class', 'tutor', 'academic', 'billing'],
    data: z
      .object({
        sessionId: Id,
        classId: Id,
        tutorId: Id,
        startAt: IsoDateTime,
        endAt: IsoDateTime,
        status: SessionStatus,
        /** COMPLETED: the Students marked PRESENT or LATE; otherwise empty. */
        presentStudentIds: z
          .array(Id)
          .refine(distinct, { message: 'presentStudentIds must be unique' }),
        /** When the Tutor pressed Start / End (docs/11 §4.2); absent until pressed. */
        startedAt: IsoDateTime.optional(),
        endedAt: IsoDateTime.optional(),
        /** CANCELLED: when and by which role (docs/11 §5: a Tutor's cancel is a leave). */
        cancelledAt: IsoDateTime.optional(),
        cancelledByRole: Role.optional(),
        /** When the Tutor's notes of the Session arrived (docs/11 §5, NOTES_MISSING). */
        notesAt: IsoDateTime.optional(),
      })
      .refine((d) => Date.parse(d.startAt) < Date.parse(d.endAt), {
        message: 'endAt must be after startAt',
        path: ['endAt'],
      }),
  }),
  AttendanceRecorded: define({
    routingKey: 'attendance.recorded',
    producer: 'schedule',
    consumers: ['billing', 'academic', 'notification'],
    data: z.object({
      sessionId: Id,
      studentId: Id,
      classId: Id,
      status: AttendanceStatus,
      date: IsoDate,
    }),
  }),
  AttendanceCorrected: define({
    routingKey: 'attendance.corrected',
    producer: 'schedule',
    consumers: ['billing', 'academic'],
    data: z
      .object({
        sessionId: Id,
        studentId: Id,
        classId: Id,
        date: IsoDate,
        oldStatus: AttendanceStatus,
        newStatus: AttendanceStatus,
      })
      .refine((d) => d.oldStatus !== d.newStatus, {
        message: 'oldStatus and newStatus must differ',
      }),
  }),
  /**
   * The Tutor wrote the summary of a Session (academic-service, docs/08 §5.2): published once, the
   * first time the Session's note has a summary. With the Attendance it opens the 48-hour window in
   * which the family confirms the Session or disputes it.
   */
  SessionNotesRecorded: define({
    routingKey: 'session.notes-recorded',
    producer: 'academic',
    consumers: ['schedule'],
    data: z.object({ sessionId: Id, classId: Id }),
  }),
  /**
   * Where a taught Session stands with the family (docs/08 §5.2, C6), whenever it changes:
   * AWAITING (notes or confirmations still missing), DISPUTED (a dispute is open: the Tutor's pay
   * waits for Staff), CLEARED (everyone confirmed, the 48 hours passed, or Staff resolved the
   * dispute). Billing pays a Session's work only once it is CLEARED. Newer replaces older.
   */
  SessionReviewChanged: define({
    routingKey: 'session.review-changed',
    producer: 'schedule',
    consumers: ['billing'],
    data: z.object({ sessionId: Id, classId: Id, status: SessionReviewStatus }),
  }),
  /**
   * A leave request was sent, decided or withdrawn (docs/08 §5.2, BR-SC-11), with its status after
   * the change. academic-service shows it on the Student's activity timeline and on the Tutor's
   * home (docs/10). The reason is never carried: only the centre and the Class's Tutor read it, on
   * schedule-service's own screens.
   */
  LeaveRequestChanged: define({
    routingKey: 'leave.changed',
    producer: 'schedule',
    consumers: ['academic'],
    data: z.object({
      leaveRequestId: Id,
      sessionId: Id,
      classId: Id,
      studentId: Id,
      status: LeaveStatus,
      late: z.boolean(),
      sessionStartAt: IsoDateTime,
      /** When this status was reached (a backfill carries the original time). */
      changedAt: IsoDateTime,
    }),
  }),
  /**
   * One Student's confirmation of a taught Session changed (docs/08 §5.2, C6): opened (PENDING,
   * with its deadline), answered, confirmed by itself after 48 hours, reopened after a correction,
   * or resolved by Staff. For the activity timeline and the Tutor's home (docs/10). The dispute's
   * reason is never carried.
   */
  SessionConfirmationChanged: define({
    routingKey: 'session.confirmation-changed',
    producer: 'schedule',
    consumers: ['academic'],
    data: z.object({
      confirmationId: Id,
      sessionId: Id,
      classId: Id,
      studentId: Id,
      status: ConfirmationStatus,
      dueAt: IsoDateTime,
      /** When this status was reached (a backfill carries the original time). */
      changedAt: IsoDateTime,
    }),
  }),
  /**
   * The Admin changed the centre's listed price list (docs/10, "Học phí dự kiến"): the whole list
   * as it stands, current and future rows, so a consumer replaces its copy at once. tutor-service
   * shows the estimated fee in the Tutor directory and filters by it without calling class-service.
   */
  PriceListChanged: define({
    routingKey: 'prices.changed',
    producer: 'class',
    consumers: ['tutor'],
    data: z.object({
      prices: z
        .array(
          z.object({
            id: Id,
            subject: z.string().trim().min(1).max(50),
            gradeFrom: z.number().int().min(1).max(12),
            gradeTo: z.number().int().min(1).max(12),
            mode: z.enum(['OFFLINE', 'ONLINE']),
            feeType: FeeType,
            amount: Money.positive(),
            effectiveFrom: IsoDate,
          }),
        )
        .max(2000),
    }),
  }),
  /**
   * Staff approved a family's rating of a Tutor (docs/08 §5.2, BR-TU-05): it becomes public in the
   * directory, without the Student's name (none is carried). At most one per Student, Tutor and
   * month (`month` = the rated Session's month).
   */
  TutorRatingApproved: define({
    routingKey: 'tutor.rating-approved',
    producer: 'schedule',
    consumers: ['tutor'],
    data: z.object({
      ratingId: Id,
      tutorId: Id,
      score: z.number().int().min(1).max(5),
      comment: z.string().trim().min(1).max(1000).optional(),
      month: Period,
    }),
  }),
  GradeRecorded: define({
    routingKey: 'grade.recorded',
    producer: 'academic',
    consumers: ['notification'],
    data: z.object({
      studentId: Id,
      classId: Id,
      type: z.enum(['HOMEWORK', 'QUIZ', 'TEST']),
      score: z.number().min(0).max(10),
    }),
  }),
  InvoiceIssued: define({
    routingKey: 'invoice.issued',
    producer: 'billing',
    consumers: ['notification'],
    data: z
      .object({
        invoiceId: Id,
        kind: InvoiceKind,
        studentId: Id,
        enrollmentId: Id.optional(),
        period: Period,
        total: Money,
        dueDate: IsoDate,
      })
      .refine((d) => (d.kind === 'ENROLLMENT') === (d.enrollmentId !== undefined), {
        message: 'enrollmentId is required for ENROLLMENT invoices and only for them',
        path: ['enrollmentId'],
      }),
  }),
  PaymentReceived: define({
    routingKey: 'payment.received',
    producer: 'billing',
    consumers: ['class', 'notification'],
    data: z
      .object({
        invoiceId: Id,
        invoiceKind: InvoiceKind,
        enrollmentId: Id.optional(),
        amount: Money.positive(),
        method: PaymentMethod,
        invoiceStatus: InvoiceStatus.extract(['PARTIALLY_PAID', 'PAID']),
      })
      .refine((d) => (d.invoiceKind === 'ENROLLMENT') === (d.enrollmentId !== undefined), {
        message: 'enrollmentId is required for ENROLLMENT invoices and only for them',
        path: ['enrollmentId'],
      }),
  }),
  InvoiceOverdue: define({
    routingKey: 'invoice.overdue',
    producer: 'billing',
    consumers: ['notification'],
    data: z.object({ invoiceId: Id, daysOverdue: z.number().int().positive() }),
  }),
  TutorStatusChanged: define({
    routingKey: 'tutor.status-changed',
    producer: 'tutor',
    // class: BR-TU-01, only a VERIFIED Tutor's Classes take Students.
    consumers: ['class'],
    data: z
      .object({ tutorId: Id, from: TutorProfileStatus, to: TutorProfileStatus })
      .refine((d) => d.from !== d.to, { message: 'from and to must differ' }),
  }),
  /**
   * A Tutor saved the contact part of their profile (docs/11 S1): identity-service keeps a copy
   * on the account, for the Admin's searchable lists (name, phone, province).
   */
  TutorContactChanged: define({
    routingKey: 'tutor.contact-changed',
    producer: 'tutor',
    consumers: ['identity'],
    data: z.object({
      tutorId: Id,
      fullName: z.string().min(1).max(100).nullable(),
      phone: PhoneDigits.nullable(),
      provinceCode: z.number().int().positive().nullable(),
      /** The Tutor's code `GS.<rank>.<YYXXX>` once hired (docs/11 §2); absent on older events. */
      code: TutorCodeText.nullable().optional(),
    }),
  }),
  /**
   * The name, phone or province of a Parent or Student who has an account changed, or the record
   * was just linked to the account (docs/11 S1): identity-service keeps a copy on the account.
   */
  FamilyContactChanged: define({
    routingKey: 'family.contact-changed',
    producer: 'student',
    consumers: ['identity'],
    data: z.object({
      userId: Id,
      role: Role.extract(['PARENT', 'STUDENT']),
      fullName: z.string().min(1).max(100),
      phone: PhoneDigits.nullable(),
      provinceCode: z.number().int().positive().nullable(),
      /** A Student's code `HS.<YYXXX>` (docs/11 §2); absent for a Parent and on older events. */
      code: StudentCodeText.nullable().optional(),
    }),
  }),
  /**
   * An Admin raised a Tutor's rank (docs/11 §1, §6): the code's prefix changes now, the pay of the
   * new rank applies from `effectiveFrom` (the first month after the change), never before.
   */
  TutorRankChanged: define({
    routingKey: 'tutor.rank-changed',
    producer: 'tutor',
    consumers: ['billing'],
    data: z
      .object({
        tutorId: Id,
        from: TutorRank,
        to: TutorRank,
        code: TutorCodeText,
        effectiveFrom: Period,
      })
      .refine((d) => TutorRank.options.indexOf(d.to) > TutorRank.options.indexOf(d.from), {
        message: 'a rank only goes up',
        path: ['to'],
      }),
  }),
  /**
   * The hourly pay an Admin gave a Tutor for one Class in "Đề xuất gia sư" (docs/11 §1), set when
   * the Student joins that Class from the learning request. It replaces the rank's rate for the
   * Sessions of that Class dated `effectiveFrom` or later, and stays when the rank changes.
   */
  ClassPayRateSet: define({
    routingKey: 'class.pay-rate-set',
    producer: 'class',
    consumers: ['billing'],
    data: z.object({
      classId: Id,
      tutorId: Id,
      ratePerHour: Money.positive(),
      setBy: Id,
      effectiveFrom: IsoDate,
    }),
  }),
  /**
   * A Tutor moved to another recruitment stage, or got a new invitation date (docs/11 §4).
   * identity-service, which knows the account's e-mail, sends the invitation (INVITED), the
   * welcome with the code (HIRED) and the rejection (REJECTED) through SMTP.
   */
  TutorRecruitmentChanged: define({
    routingKey: 'tutor.recruitment-changed',
    producer: 'tutor',
    consumers: ['identity'],
    data: z
      .object({
        tutorId: Id,
        stage: RecruitmentStage,
        fullName: z.string().min(1).max(100).nullable(),
        /** INVITED: the interview and the trial teaching. */
        invitation: RecruitmentInvitation.nullable(),
        /** REJECTED: the reason the Tutor reads. */
        reason: z.string().max(1000).nullable(),
        /** HIRED: the new code. */
        code: TutorCodeText.nullable(),
      })
      .refine((d) => (d.stage === 'INVITED') === (d.invitation !== null), {
        message: 'an invitation comes with INVITED, and only then',
        path: ['invitation'],
      })
      .refine((d) => d.stage !== 'HIRED' || d.code !== null, {
        message: 'a hire comes with the code',
        path: ['code'],
      }),
  }),
  /**
   * Homework of a Class still has submissions not graded GRADING_DUE_DAYS after its due date
   * (docs/11 §5, S4). academic-service publishes it once per homework; tutor-service records a
   * HOMEWORK_UNGRADED violation for the Tutor who teaches the Class.
   */
  HomeworkGradingOverdue: define({
    routingKey: 'homework.grading-overdue',
    producer: 'academic',
    consumers: ['tutor'],
    data: z.object({
      homeworkId: Id,
      classId: Id,
      tutorId: Id,
      title: z.string().min(1).max(200),
      dueAt: IsoDateTime,
      ungraded: z.number().int().positive(),
    }),
  }),
  /**
   * A violation's penalty is in force (docs/11 §5, S4): the Admin rejected the explanation, or none
   * came within 3 days. billing-service takes `amount` from the Tutor's pay of `period` (the month
   * of the violation), once per violation.
   */
  TutorPenaltyApplied: define({
    routingKey: 'tutor.penalty-applied',
    producer: 'tutor',
    consumers: ['billing'],
    data: z.object({
      violationId: Id,
      tutorId: Id,
      type: ViolationType,
      occurrence: z.number().int().positive(),
      amount: Money.positive(),
      period: Period,
      /** Local date the violation happened on. */
      date: IsoDate,
      classId: Id.nullable(),
    }),
  }),
  /**
   * The Admin moved an open Class to another Tutor (BR-CL-08), e.g. before disabling a dismissed
   * Tutor. schedule-service gives the new Tutor the Class's open Schedules and future Sessions;
   * academic-service its classroom. Pay follows each Session's own Tutor (a Class's own rate stays
   * with the Tutor it was set for, docs/11 §1).
   */
  ClassTutorChanged: define({
    routingKey: 'class.tutor-changed',
    producer: 'class',
    consumers: ['schedule', 'academic', 'billing'],
    data: z
      .object({ classId: Id, fromTutorId: Id, toTutorId: Id, changedBy: Id })
      .refine((d) => d.fromTutorId !== d.toTutorId, {
        message: 'the new Tutor must differ',
        path: ['toTutorId'],
      }),
  }),
} as const;

export type EventType = keyof typeof EVENT_CATALOG;
export const EVENT_TYPES = Object.keys(EVENT_CATALOG) as EventType[];

export type EventData<T extends EventType> = z.infer<(typeof EVENT_CATALOG)[T]['data']>;

/** The envelope every event travels in (docs/01-nghiep-vu.md §5). */
export interface EventEnvelope<T extends EventType = EventType> {
  eventId: string;
  eventType: T;
  occurredAt: string;
  correlationId: string;
  version: 1;
  data: EventData<T>;
}

/** Any event, discriminated by `eventType`. */
export type AnyEvent = { [K in EventType]: EventEnvelope<K> }[EventType];

const EnvelopeShape = z.object({
  eventId: Id,
  eventType: z.enum(EVENT_TYPES as [EventType, ...EventType[]]),
  occurredAt: IsoDateTime,
  correlationId: Id,
  version: z.literal(1),
  data: z.unknown(),
});

/** Build a validated event. Throws a ZodError if `data` breaks the contract. */
export function createEvent<T extends EventType>(
  eventType: T,
  data: EventData<T>,
  meta: { correlationId: string; eventId?: string; occurredAt?: Date },
): EventEnvelope<T> {
  return parseEvent({
    eventId: meta.eventId ?? randomUUID(),
    eventType,
    occurredAt: (meta.occurredAt ?? new Date()).toISOString(),
    correlationId: meta.correlationId,
    version: 1,
    data,
  }) as EventEnvelope<T>;
}

/** Validate an incoming message (envelope and payload). Throws a ZodError if invalid. */
export function parseEvent(raw: unknown): AnyEvent {
  const envelope = EnvelopeShape.parse(raw);
  const data = EVENT_CATALOG[envelope.eventType].data.parse(envelope.data);
  return { ...envelope, data } as AnyEvent;
}

/** Like `parseEvent`, but returns a result instead of throwing. */
export function safeParseEvent(
  raw: unknown,
): { success: true; event: AnyEvent } | { success: false; error: z.ZodError } {
  try {
    return { success: true, event: parseEvent(raw) };
  } catch (error) {
    if (error instanceof z.ZodError) return { success: false, error };
    throw error;
  }
}

export const routingKeyOf = (eventType: EventType): string => EVENT_CATALOG[eventType].routingKey;
