/**
 * Discovery (docs/08 §4.1): the catalog of open Classes (class-service), the directory of
 * VERIFIED Tutors (tutor-service), favourites and proposals to Parents (class-service).
 */
import type { FeeType } from './types';
import type { AreaView, CredentialKind, TutorKind, TutorRank } from './tutors';

export type ClassMode = 'OFFLINE' | 'ONLINE';

export interface WeeklySlot {
  weekday: number;
  startTime: string;
  endTime: string;
}

export interface CatalogItem {
  id: string;
  name: string;
  subject: string;
  type: 'ONE_ON_ONE' | 'GROUP';
  tutorId: string;
  gradeFrom: number | null;
  gradeTo: number | null;
  mode: ClassMode | null;
  provinceCode: number | null;
  wardCode: number | null;
  description: string | null;
  feeType: FeeType;
  feeAmount: number;
  maxStudents: number;
  seatsLeft: number;
  weeklySlots: WeeklySlot[];
  nextSessionAt: string | null;
  available: boolean;
  /** "Khớp x/y khung giờ" when free slots were sent (docs/10 2.4), otherwise null. */
  slotMatch?: { matched: number; total: number } | null;
}

export interface TutorStats {
  sessionsTaught: number;
  studentsTaught: number;
  averageRating: number | null;
  ratingCount: number;
}

/** A Tutor as families see them: public fields only, never contact details or files. */
export interface DirectoryTutor {
  tutorId: string;
  displayName: string | null;
  /** Cấp độ (docs/11 §1); null for a Tutor not hired yet. */
  rank?: TutorRank | null;
  kind: TutorKind | null;
  school: string | null;
  schoolCountry: string | null;
  subjects: {
    subject: string;
    gradeFrom: number | null;
    gradeTo: number | null;
    /** From the centre's listed price list (docs/10 2.2), never the Tutor's own pay. */
    estimatedFee?: { amount: number; feeType: 'PER_SESSION'; mode: ClassMode } | null;
  }[];
  areas: AreaView[];
  certificates: {
    kind: CredentialKind;
    title: string;
    issuer: string;
    score: string | null;
    verification: string;
  }[];
  stats: TutorStats;
  /** The lowest estimated fee per session of the card (docs/10 2.2). */
  estimatedFeeFrom?: number | null;
  slotMatch?: { matched: number; total: number } | null;
}

export interface FreeSlot extends WeeklySlot {
  date: string;
  timezone: string;
}

export interface TutorPublicProfile extends DirectoryTutor {
  weeklyHours: (WeeklySlot & { timezone: string })[];
  freeSlots: FreeSlot[];
  /** Approved ratings, newest first, never with the Student's name (docs/08 §5.2). */
  ratings?: { score: number; comment: string | null; month: string }[];
}

export interface Favourites {
  classes: CatalogItem[];
  tutorIds: string[];
}

export type ProposalStatus = 'PENDING' | 'APPROVED' | 'DECLINED';

/** The Class a proposal or learning request names. */
export interface ClassRef {
  id: string;
  name: string;
  subject: string;
}

export interface ProposalView {
  id: string;
  studentId: string;
  classId: string | null;
  class: ClassRef | null;
  tutorId: string | null;
  message: string | null;
  status: ProposalStatus;
  decidedAt: string | null;
  declineReason: string | null;
  learningRequestId: string | null;
  createdAt: string;
}

export interface ProposalList {
  /** The viewer is the Student's primary Parent: they approve or decline. */
  canDecide: boolean;
  items: ProposalView[];
}

export type LearningRequestStatus =
  | 'SUBMITTED'
  | 'MATCHING'
  | 'PROPOSED'
  | 'TRIAL_SCHEDULED'
  | 'TRIAL_DONE'
  | 'ENROLLED'
  | 'CANCELLED';

export type LearningMode = 'OFFLINE' | 'ONLINE' | 'HYBRID';
export type MatchStatus = 'PROPOSED' | 'CHOSEN' | 'NOT_CHOSEN' | 'ENDED' | 'ENROLLED';

export interface TrialFeedbackView {
  role: string;
  fit: number;
  comment: string | null;
  createdAt: string;
}

/**
 * A Tutor Staff proposed (docs/08 §4.2). Centre only: `payRate` (C10; null until an Admin sets
 * it), who set it, and the internal `endReason`.
 */
export interface MatchView {
  id: string;
  tutorId: string;
  status: MatchStatus;
  note: string | null;
  trialClassId: string | null;
  trialClass: ClassRef | null;
  assessment: string | null;
  plan: string | null;
  assessedAt: string | null;
  createdAt: string;
  feedback: TrialFeedbackView[];
  payRate?: number | null;
  payRateSetBy?: string | null;
  endReason?: string | null;
}

export interface RequestStep {
  from: LearningRequestStatus | null;
  to: LearningRequestStatus;
  actorRole: string;
  note: string | null;
  at: string;
}

export interface LearningRequestView {
  id: string;
  studentId: string;
  studentName: string | null;
  classId: string | null;
  class: ClassRef | null;
  tutorId: string | null;
  note: string | null;
  status: LearningRequestStatus;
  proposalId: string | null;
  subject: string | null;
  grade: number | null;
  goal: string | null;
  mode: LearningMode | null;
  provinceCode: number | null;
  wardCode: number | null;
  preferredSlots: WeeklySlot[];
  enrollmentId: string | null;
  cancelReason: string | null;
  createdAt: string;
  matches: MatchView[];
  steps: RequestStep[];
  /** The viewer decides for the family: the primary Parent, or the Student from 18. */
  canDecide?: boolean;
  /** Centre only. */
  tutorWishes?: string | null;
  budget?: number | null;
  assignedTo?: string | null;
}

/** What a proposed Tutor sees: the learner's needs at ward level, no family contact. */
export interface TutorRequestView {
  id: string;
  status: LearningRequestStatus;
  studentName: string | null;
  subject: string | null;
  grade: number | null;
  goal: string | null;
  mode: LearningMode | null;
  provinceCode: number | null;
  wardCode: number | null;
  preferredSlots: WeeklySlot[];
  createdAt: string;
  match: {
    id: string;
    status: MatchStatus;
    /** Null until an Admin sets it. */
    payRate: number | null;
    note: string | null;
    trialClassId: string | null;
    assessment: string | null;
    plan: string | null;
    assessedAt: string | null;
  };
}

export const LEARNING_MODE_LABEL: Record<LearningMode, string> = {
  OFFLINE: 'Học trực tiếp',
  ONLINE: 'Học online',
  HYBRID: 'Kết hợp',
};

export const MATCH_STATUS: Record<MatchStatus, [string, string]> = {
  PROPOSED: ['Đang chờ gia đình chọn', 'amber'],
  CHOSEN: ['Đã chọn', 'green'],
  NOT_CHOSEN: ['Không được chọn', 'neutral'],
  ENDED: ['Đã kết thúc', 'red'],
  ENROLLED: ['Đã ghi danh', 'green'],
};

export const MODE_LABEL: Record<ClassMode, string> = {
  OFFLINE: 'Học trực tiếp',
  ONLINE: 'Học online',
};

export const PROPOSAL_STATUS: Record<ProposalStatus, [string, string]> = {
  PENDING: ['Chờ phụ huynh duyệt', 'amber'],
  APPROVED: ['Đã đồng ý', 'green'],
  DECLINED: ['Không đồng ý', 'red'],
};

export const LEARNING_REQUEST_STATUS: Record<LearningRequestStatus, string> = {
  SUBMITTED: 'Đã gửi trung tâm',
  MATCHING: 'Đang ghép gia sư',
  PROPOSED: 'Đã có đề xuất gia sư',
  TRIAL_SCHEDULED: 'Đã xếp học thử',
  TRIAL_DONE: 'Đã học thử',
  ENROLLED: 'Đã ghi danh',
  CANCELLED: 'Đã hủy',
};

export const gradeRange = (c: { gradeFrom: number | null; gradeTo: number | null }) =>
  c.gradeFrom === null
    ? 'Mọi khối lớp'
    : c.gradeFrom === c.gradeTo
      ? `Lớp ${c.gradeFrom}`
      : `Lớp ${c.gradeFrom}–${c.gradeTo}`;
