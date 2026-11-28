/**
 * Discovery (docs/08 §4.1): the catalog of open Classes (class-service), the directory of
 * VERIFIED Tutors (tutor-service), favourites and proposals to Parents (class-service).
 */
import type { FeeType } from './types';
import type { AreaView, CredentialKind, TutorKind } from './tutors';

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
  kind: TutorKind | null;
  school: string | null;
  schoolCountry: string | null;
  subjects: { subject: string; gradeFrom: number | null; gradeTo: number | null }[];
  areas: AreaView[];
  certificates: {
    kind: CredentialKind;
    title: string;
    issuer: string;
    score: string | null;
    verification: string;
  }[];
  stats: TutorStats;
}

export interface FreeSlot extends WeeklySlot {
  date: string;
  timezone: string;
}

export interface TutorPublicProfile extends DirectoryTutor {
  weeklyHours: (WeeklySlot & { timezone: string })[];
  freeSlots: FreeSlot[];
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

export interface LearningRequestView {
  id: string;
  studentId: string;
  classId: string | null;
  class: ClassRef | null;
  tutorId: string | null;
  note: string | null;
  status: LearningRequestStatus;
  proposalId: string | null;
  createdAt: string;
}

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
