import { z } from 'zod';

// Shared enums that cross service boundaries. Names follow GLOSSARY.md.

/** STAFF (Giáo vụ) runs the centre's daily operations for the Admin (docs/08 C2). */
export const Role = z.enum(['ADMIN', 'STAFF', 'TUTOR', 'PARENT', 'STUDENT']);
export type Role = z.infer<typeof Role>;

/** Roles that see and manage every Tutor's Students, Classes, Sessions and Invoices (docs/08 C2). */
export const CENTRE_ROLES = ['ADMIN', 'STAFF'] as const satisfies readonly Role[];

/** True for the Admin and Staff: centre operations are not limited to one Tutor's data. */
export const isCentreRole = (role: Role): boolean => role === 'ADMIN' || role === 'STAFF';

export const StudentStatus = z.enum(['ACTIVE', 'PAUSED', 'GRADUATED', 'DROPPED']);
export type StudentStatus = z.infer<typeof StudentStatus>;

export const FeeType = z.enum(['PER_SESSION', 'MONTHLY']);
export type FeeType = z.infer<typeof FeeType>;

/**
 * A regular Class, or the temporary free Class of a trial for one LearningRequest match
 * (docs/08 §4.2, C3): no invoice for the family, the Tutor is paid the match's full rate.
 */
export const ClassKind = z.enum(['REGULAR', 'TRIAL']);
export type ClassKind = z.infer<typeof ClassKind>;

export const EnrollmentStatus = z.enum([
  'PENDING',
  'AWAITING_PAYMENT',
  'ACTIVE',
  'PAUSED',
  'WITHDRAWN',
  'REJECTED',
]);
export type EnrollmentStatus = z.infer<typeof EnrollmentStatus>;

/** Why an Enrollment became WITHDRAWN (or REJECTED, for SYNC_FAILED). */
export const WithdrawReason = z.enum([
  'REQUESTED',
  'UNPAID',
  'CLASS_CLOSED',
  'STUDENT_STATUS',
  'SYNC_FAILED',
]);
export type WithdrawReason = z.infer<typeof WithdrawReason>;

/** A Session's status (schedule-service, docs/01 §4.4). */
export const SessionStatus = z.enum([
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'RESCHEDULED',
  'MISSED',
]);
export type SessionStatus = z.infer<typeof SessionStatus>;

/**
 * A taught Session as the family sees it (docs/08 §5.2, C6): AWAITING the Tutor's notes or the
 * family's confirmation, DISPUTED while a dispute is open, CLEARED once settled. Only a CLEARED
 * Session's work is paid.
 */
export const SessionReviewStatus = z.enum(['AWAITING', 'DISPUTED', 'CLEARED']);
export type SessionReviewStatus = z.infer<typeof SessionReviewStatus>;

export const AttendanceStatus = z.enum(['PRESENT', 'LATE', 'EXCUSED', 'ABSENT']);
export type AttendanceStatus = z.infer<typeof AttendanceStatus>;

export const InvoiceKind = z.enum(['MONTHLY', 'ENROLLMENT']);
export type InvoiceKind = z.infer<typeof InvoiceKind>;

export const InvoiceStatus = z.enum([
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'VOID',
]);
export type InvoiceStatus = z.infer<typeof InvoiceStatus>;

export const PaymentMethod = z.enum(['CASH', 'BANK_TRANSFER', 'MOMO']);
export type PaymentMethod = z.infer<typeof PaymentMethod>;

/** A leave request's status (schedule-service, docs/08 §5.2, BR-SC-11). */
export const LeaveStatus = z.enum(['PENDING_PARENT', 'ACCEPTED', 'REJECTED', 'CANCELLED']);
export type LeaveStatus = z.infer<typeof LeaveStatus>;

/** One Student's confirmation of a taught Session (schedule-service, docs/08 §5.2, C6). */
export const ConfirmationStatus = z.enum([
  'PENDING',
  'CONFIRMED',
  'AUTO_CONFIRMED',
  'DISPUTED',
  'UPHELD',
  'DISMISSED',
]);
export type ConfirmationStatus = z.infer<typeof ConfirmationStatus>;
