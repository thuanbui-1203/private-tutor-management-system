/**
 * The centre's console (docs/08 P7): what each service says is waiting for Staff and the Admin.
 * One call per service, so a service that is down only blanks its own cards.
 */
import type { LearningRequestStatus } from './discovery';
import type { SessionView } from './types';

/** GET /learning-requests/dashboard (class-service). */
export interface RequestsDashboard {
  counts: Record<'SUBMITTED' | 'MATCHING' | 'PROPOSED' | 'TRIAL_SCHEDULED' | 'TRIAL_DONE', number>;
  /** SUBMITTED + MATCHING: no Tutor proposed yet. */
  waitingForMatch: number;
  waiting: {
    id: string;
    studentName: string | null;
    subject: string | null;
    grade: number | null;
    status: LearningRequestStatus;
    createdAt: string;
  }[];
  trials: {
    requestId: string;
    trialClassId: string;
    tutorId: string;
    studentName: string | null;
    subject: string | null;
  }[];
}

/** GET /sessions/dashboard (schedule-service). */
export interface SessionsDashboard {
  openDisputes: number;
  pendingRatings: number;
  leaveAwaitingParent: number;
  upcomingTrials: number;
  nextTrials: SessionView[];
}

/** GET /billing/invoices/dashboard (billing-service). */
export interface InvoicesDashboard {
  overdue: number;
  overdueOwed: number;
  awaitingPayment: number;
  oldestOverdue: {
    id: string;
    studentName: string;
    period: string;
    total: number;
    outstanding: number;
    dueDate: string | null;
  }[];
}

/** GET /tutors/dashboard (tutor-service). */
export interface TutorsDashboard {
  waitingReview: number;
  verified: number;
  waiting: {
    tutorId: string;
    displayName: string | null;
    status: string;
    submittedAt: string | null;
  }[];
}
