/**
 * Shapes of the gateway's public responses that the screens use. Status enums come from
 * `@tms/contracts`, so a renamed value there breaks the frontend build.
 */
import type {
  AttendanceStatus,
  EnrollmentStatus,
  FeeType,
  InvoiceKind,
  InvoiceStatus,
  PaymentMethod,
  Role,
  StudentStatus,
} from '@tms/contracts';

export type {
  AttendanceStatus,
  EnrollmentStatus,
  FeeType,
  InvoiceKind,
  InvoiceStatus,
  PaymentMethod,
  Role,
  StudentStatus,
};

export interface UserView {
  id: string;
  email: string;
  role: Role | null;
  status: 'PENDING' | 'ACTIVE' | 'DISABLED';
  createdAt: string;
  /** The account's contact card (docs/11 S1); a copy for Tutors, Parents and Students. */
  fullName?: string | null;
  phone?: string | null;
  provinceCode?: number | null;
  /** "Mã định danh" (docs/11 §2): GS.<rank>.<YYXXX> of a Tutor, HS.<YYXXX> of a Student. */
  code?: string | null;
}

export interface ParentView {
  id: string;
  fullName: string;
  isPrimary: boolean;
  phone?: string;
  email?: string | null;
  /** Centre only (docs/11 S1). */
  provinceCode?: number | null;
  /** Centre only: has Staff / Admin verified this Parent (docs/hoc-sinh-phu-huynh.md Q1a)? */
  verification?: ParentVerification;
}

export type ParentVerification = 'PENDING' | 'VERIFIED' | 'REJECTED';

/** Why a Student may not join a paid Class yet (docs/hoc-sinh-phu-huynh.md §7). */
export type PaidEnrollmentBlock = 'GUARDIAN_REQUIRED' | 'PARENT_NOT_VERIFIED' | 'PAYER_REQUIRED';

/** A Student of the centre (docs/08 C9): no single Tutor; Tutors see the ones they teach. */
export interface StudentView {
  id: string;
  fullName: string;
  /** Not for Tutors: the family's contact is the centre's (docs/11 S1). */
  email?: string | null;
  /** Centre only (docs/11 S1). */
  phone?: string | null;
  provinceCode?: number | null;
  dob: string;
  school: string | null;
  grade: number | null;
  status: StudentStatus;
  /** The Student signs in with their own account; without one a Parent may "Xem như con". */
  hasAccount?: boolean;
  /** Under 18 with no primary Parent linked yet: no paid class until one is (docs/08 §3.1). */
  guardianRequired?: boolean;
  /** Not for Tutors: why no paid class yet, or null. */
  paidEnrollmentBlock?: PaidEnrollmentBlock | null;
  /** Admin / Staff only (BR-ST-07, docs/11 S1). */
  note?: string | null;
  /** Only for those who may see billing. */
  payer?: 'PRIMARY_PARENT' | 'SELF';
  payerContact?: { name: string; email?: string; phone?: string };
  parents: ParentView[];
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface InvitationOutcome {
  status: 'sent' | 'skipped' | 'failed';
  to?: Role;
  email?: string;
  reason?: string;
}

export interface ClassView {
  id: string;
  tutorId: string;
  name: string;
  subject: string;
  type: 'ONE_ON_ONE' | 'GROUP';
  maxStudents: number;
  feeType: FeeType;
  feeAmount: number;
  chargeAbsent: boolean;
  /** YYYY-MM: the period the current fee applies from (BR-CL-04). */
  feeEffectiveFrom: string;
  status: 'OPEN' | 'CLOSED';
  /** TRIAL: the free Class of a learning request's trial (docs/08 §4.2). */
  kind?: 'REGULAR' | 'TRIAL';
  /** The catalog listing (docs/08 §4.1). */
  gradeFrom: number | null;
  gradeTo: number | null;
  mode: 'OFFLINE' | 'ONLINE' | null;
  provinceCode: number | null;
  wardCode: number | null;
  description: string | null;
}

export interface EnrollmentView {
  id: string;
  studentId: string;
  studentName: string;
  status: EnrollmentStatus;
  paymentDeadline: string | null;
  joinedAt: string;
}

export interface StudentClassView {
  enrollmentId: string;
  status: EnrollmentStatus;
  joinedAt: string;
  paymentDeadline: string | null;
  class: Pick<ClassView, 'id' | 'name' | 'subject' | 'type' | 'feeType' | 'tutorId'>;
}

export type SessionStatus =
  'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'RESCHEDULED' | 'MISSED';

export interface SessionView {
  id: string;
  classId: string;
  /** The Tutor who teaches it (only they can press Vào lớp). */
  tutorId: string;
  scheduleId: string | null;
  /** Local Vietnam date and times. */
  date: string;
  startTime: string;
  endTime: string;
  /** The same instants in UTC. */
  startsAt: string;
  endsAt: string;
  status: SessionStatus;
  /** REGULAR, TRIAL (a free trial Session, docs/08 §4.2) or MAKEUP. */
  kind?: 'REGULAR' | 'TRIAL' | 'MAKEUP';
  makeupOf: string | null;
  cancelReason: string | null;
  /** The Tutor's Vào lớp / Bắt đầu / Kết thúc presses (docs/11 §4.2), UTC. */
  joinedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

export interface ScheduleView {
  id: string;
  classId: string;
  weekday: number;
  startTime: string;
  endTime: string;
  fromDate: string;
  toDate: string | null;
  endedAt: string | null;
}

export interface Conflict {
  date: string;
  startTime: string;
  endTime: string;
  conflictsWith: { sessionId: string; classId: string; startTime: string; endTime: string };
}

export interface AttendanceSheet {
  session: SessionView;
  editableUntil: string;
  /** The family's confirmation of the Session (docs/08 §5.2); null until notes and Attendance. */
  reviewStatus?: ReviewStatus | null;
  notesRecorded?: boolean;
  students: {
    studentId: string;
    studentName: string | null;
    status: AttendanceStatus | null;
    note: string | null;
    leave?: {
      id: string;
      status: LeaveStatus;
      late: boolean;
      /** Only the centre reads the family's reason (docs/08 §5.2). */
      reason: string | null;
      attendance: AttendanceStatus | null;
    } | null;
    confirmation?: {
      status: ConfirmationStatus;
      dueAt: string;
      disputeReason: string | null;
    } | null;
  }[];
}

// ---------------------------------------------------------------- docs/08 §5.2 (P6)

export type ReviewStatus = 'AWAITING' | 'DISPUTED' | 'CLEARED';
export type LeaveStatus = 'PENDING_PARENT' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
export type ConfirmationStatus =
  'PENDING' | 'CONFIRMED' | 'AUTO_CONFIRMED' | 'DISPUTED' | 'UPHELD' | 'DISMISSED';
export type RatingStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface LeaveRequestView {
  id: string;
  sessionId: string;
  classId: string;
  studentId: string;
  reason: string;
  status: LeaveStatus;
  /** Sent less than 24 hours before the start (C4). */
  late: boolean;
  /** What the Attendance will be if nothing changes before the start. */
  attendance: AttendanceStatus | null;
  submittedRole: string;
  submittedAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  session: {
    date: string;
    startTime: string;
    endTime: string;
    startsAt: string;
    status: SessionStatus;
  } | null;
  /** In a family's list: the viewer is the primary Parent and may still answer. */
  canAnswer?: boolean;
  canCancel?: boolean;
}

export interface TutorRatingView {
  id: string;
  tutorId: string;
  month: string;
  score: number;
  comment: string | null;
  status: RatingStatus;
  createdAt: string;
  /** Staff only. */
  studentId?: string;
  studentName?: string | null;
  moderationNote?: string | null;
}

export interface ConfirmationView {
  id: string;
  sessionId: string;
  classId: string;
  tutorId: string;
  studentId: string;
  status: ConfirmationStatus;
  openedAt: string;
  dueAt: string;
  respondedAt: string | null;
  disputeReason: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  session: {
    date: string;
    startTime: string;
    endTime: string;
    kind: string;
    reviewStatus: ReviewStatus | null;
  };
  rating: TutorRatingView | null;
  attendance: AttendanceStatus | null;
  /** Staff only. */
  studentName?: string | null;
  canRespond: boolean;
  canRate: boolean;
}

export interface AttendanceHistory {
  studentId: string;
  month: string;
  summary: Record<AttendanceStatus, number>;
  records: {
    sessionId: string;
    classId: string;
    date: string;
    startTime: string;
    endTime: string;
    status: AttendanceStatus;
    note: string | null;
  }[];
}

export interface InvoiceItemView {
  id: string;
  type: 'FEE' | 'ADJUSTMENT';
  classId: string | null;
  sessionId: string | null;
  enrollmentId: string | null;
  adjustsItemId: string | null;
  /** The month the charge is for. */
  servicePeriod: string;
  attendanceStatus: AttendanceStatus | null;
  description: string;
  amount: number;
}

export interface PaymentView {
  id: string;
  kind: 'PAYMENT' | 'REVERSAL';
  reversesPaymentId: string | null;
  amount: number;
  method: PaymentMethod;
  paidAt: string;
  note: string | null;
}

export interface InvoiceView {
  id: string;
  kind: InvoiceKind;
  studentId: string;
  enrollmentId: string | null;
  studentName: string;
  payerContact: { name?: string; email?: string; phone?: string };
  period: string;
  total: number;
  status: InvoiceStatus;
  issuedAt: string | null;
  dueDate: string | null;
  replacesInvoiceId: string | null;
  items?: InvoiceItemView[];
  payments?: PaymentView[];
  paid?: number;
  outstanding?: number;
}

export interface BalanceView {
  studentId: string;
  studentName: string;
  outstanding: number;
  overdue: number;
  currentMonthDraft: number;
  invoices: {
    invoiceId: string;
    kind: InvoiceKind;
    period: string;
    status: InvoiceStatus;
    dueDate: string | null;
    total: number;
    paid: number;
    outstanding: number;
  }[];
}

export interface RevenueReport {
  from: string;
  to: string;
  months: { period: string; billed: number; collected: number }[];
  billed: number;
  collected: number;
}

export interface QrView {
  invoiceId: string;
  amount: number;
  bankBin: string;
  accountNumber: string;
  accountName: string | null;
  description: string;
  payload: string;
}

/** billing `GET /billing/banks`: a bank that takes NAPAS 247 transfers. */
export interface BankView {
  bin: string;
  code: string;
  shortName: string;
  name: string;
}

/** billing `GET /billing/bank-account` (ADR-0006). The number is always masked. */
export interface ConsentView {
  policyVersion: string;
  grantedAt: string;
  withdrawnAt: string | null;
}
export interface OwnBankAccount {
  bankBin: string;
  accountNumberMasked: string;
  accountName: string | null;
  status: 'ACTIVE' | 'MASKED';
  maskedAt: string | null;
  consent: ConsentView;
}
export interface OwnBankAccountResponse {
  policyVersion: string;
  account: OwnBankAccount | null;
}
/** billing `GET /billing/bank-accounts`: a Payer's account, full number only while consented. */
export interface PayerBankAccount {
  ownerId: string;
  ownerRole: 'PARENT' | 'STUDENT';
  bankBin: string;
  accountNumber: string | null;
  accountNumberMasked: string;
  accountName: string | null;
  status: 'ACTIVE' | 'MASKED';
  consent: ConsentView;
}

/** audit-service (ADR-0005). */
export interface AccessRecordView {
  id: string;
  occurredAt: string;
  correlationId: string;
  userId: string | null;
  role: Role | null;
  ip: string;
  userAgent: string | null;
  method: string;
  path: string;
  queryKeys: string[];
  status: number;
  durationMs: number;
  service: string | null;
}
export interface AccessPage {
  items: AccessRecordView[];
  nextCursor: string | null;
}
export interface ChangeRecordView {
  id: string;
  occurredAt: string;
  service: string;
  correlationId: string | null;
  actorId: string | null;
  actorRole: Role | 'SYSTEM';
  action: string;
  entityType: string;
  entityId: string;
  changes: Record<string, { from?: unknown; to?: unknown }>;
}
export interface ChangesResponse {
  records: ChangeRecordView[];
  unavailable: string[];
}
