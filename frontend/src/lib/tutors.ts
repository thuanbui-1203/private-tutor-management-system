/** Tutor profiles (tutor-service, docs/07 §2): what the API returns and Vietnamese labels. */
import type { TutorRank as ContractRank, RecruitmentStage, RoundResult } from '@tms/contracts';
export type { RecruitmentStage, RoundResult } from '@tms/contracts';
/** RECRUITMENT_STAGE_LABEL of @tms/contracts (types only are imported in the browser bundle). */
export const RECRUITMENT_STAGE_LABEL: Record<RecruitmentStage, string> = {
  APPLIED: 'Chờ duyệt CV',
  CV_PASSED: 'Đạt vòng CV',
  INVITED: 'Đã mời phỏng vấn và dạy thử',
  HIRED: 'Đã nhận',
  REJECTED: 'Không nhận',
};
export type ProfileStatus =
  'DRAFT' | 'SUBMITTED' | 'NEEDS_CHANGES' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
export type TutorKind = 'STUDENT' | 'TEACHER' | 'GRADUATE';
export type CredentialKind = 'STUDENT_CARD' | 'DEGREE' | 'CERTIFICATE' | 'TRANSCRIPT' | 'CV';
export type ItemStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED';

export interface SubjectView {
  id: string;
  subject: string;
  gradeFrom: number | null;
  gradeTo: number | null;
  suggestedFee: number | null;
  status: ItemStatus;
  reviewNote: string | null;
}
export interface CredentialView {
  id: string;
  kind: CredentialKind;
  title: string;
  issuer: string;
  country: string;
  number: string | null;
  /** A certificate's score or band; public in the directory once verified. */
  score: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  status: ItemStatus;
  reviewNote: string | null;
  file: { name: string; mime: string; size: number } | null;
}
export type AreaView =
  | { kind: 'LOCAL'; provinceCode: number; wardCode: number | null }
  | { kind: 'ONLINE' }
  | { kind: 'ABROAD'; country: string; city: string | null; timezone: string | null };
export interface SlotView {
  weekday: number;
  startTime: string;
  endTime: string;
  timezone: string;
}
/** Cấp độ (docs/11 §1); the same values as TutorRank in @tms/contracts. */
export type TutorRank = ContractRank;
export const RANK_LABEL: Record<TutorRank, string> = {
  C: 'Cơ bản',
  TC: 'Tiêu chuẩn',
  TT: 'Tiên tiến',
};
/** VND per hour of scheduled teaching (billing-service rank_rates), to prefill "Đề xuất gia sư". */
export const RANK_RATE_PER_HOUR: Record<TutorRank, number> = {
  C: 50_000,
  TC: 70_000,
  TT: 85_000,
};
/** The rank written in a code GS.<rank>.<YYXXX>, or null. */
export const rankOfCode = (code: string | null | undefined): TutorRank | null =>
  (code?.match(/^GS\.(C|TC|TT)\./)?.[1] as TutorRank | undefined) ?? null;

export interface CodeHistoryRow {
  code: string;
  rank: TutorRank;
  change: 'HIRED' | 'RANK_UP';
  payFrom: string;
  changedBy: string | null;
  reason: string | null;
  createdAt: string;
}

/** The invitation to the interview and the trial teaching (docs/11 §4). */
export interface InvitationView {
  interviewAt: string;
  trialAt: string;
  online: boolean;
  place: string;
  trialSubject: string;
  note: string | null;
  invitedAt: string;
}
/** A Tutor's recruitment (docs/11 §4); the notes are the centre's only. */
export interface RecruitmentView {
  stage: RecruitmentStage;
  appliedAt: string;
  cvPassedAt: string | null;
  invitation: InvitationView | null;
  interviewResult: RoundResult | null;
  trialResult: RoundResult | null;
  decidedAt: string | null;
  cvNote?: string | null;
  interviewNote?: string | null;
  trialNote?: string | null;
}

export interface TutorProfileView {
  tutorId: string;
  status: ProfileStatus;
  recruitment: RecruitmentView | null;
  /** Rank and code once hired (docs/11 §1–§2). */
  rank: TutorRank | null;
  code: string | null;
  hiredAt: string | null;
  rankChangedAt: string | null;
  kind: TutorKind | null;
  displayName: string | null;
  bio: string | null;
  school: string | null;
  schoolCountry: string | null;
  reportedToPrincipal: boolean;
  noOwnPupils: boolean;
  gpa: number | null;
  gpaScale: number | null;
  transcriptPublic: boolean;
  /** Contact (docs/11 S1): the Tutor and the centre only. */
  phone: string | null;
  provinceCode: number | null;
  submittedAt: string | null;
  verifiedAt: string | null;
  credentials: CredentialView[];
  subjects: SubjectView[];
  areas: AreaView[];
  availability: SlotView[];
  reviews?: { decision: string; reason: string | null; reviewerId: string; createdAt: string }[];
  codeHistory?: CodeHistoryRow[];
}
export interface TutorSummary {
  tutorId: string;
  displayName: string | null;
  code: string | null;
  rank: TutorRank | null;
  phone: string | null;
  provinceCode: number | null;
  kind: TutorKind | null;
  status: ProfileStatus;
  recruitmentStage: RecruitmentStage | null;
  submittedAt: string | null;
  pendingCredentials: number;
  pendingSubjects: number;
}

export const PROFILE_STATUS: Record<ProfileStatus, [string, string]> = {
  DRAFT: ['Đang soạn', 'neutral'],
  SUBMITTED: ['Chờ duyệt', 'amber'],
  NEEDS_CHANGES: ['Cần bổ sung', 'amber'],
  VERIFIED: ['Đã xác minh', 'green'],
  REJECTED: ['Bị từ chối', 'red'],
  SUSPENDED: ['Tạm khóa', 'red'],
};
export const ITEM_STATUS: Record<ItemStatus, [string, string]> = {
  PENDING: ['Chờ duyệt', 'amber'],
  VERIFIED: ['Đã xác minh', 'green'],
  REJECTED: ['Không đạt', 'red'],
  EXPIRED: ['Hết hạn', 'neutral'],
};
export const KIND_LABEL: Record<TutorKind, string> = {
  STUDENT: 'Sinh viên',
  TEACHER: 'Giáo viên đang dạy ở trường',
  GRADUATE: 'Đã tốt nghiệp',
};
export const CREDENTIAL_LABEL: Record<CredentialKind, string> = {
  STUDENT_CARD: 'Thẻ sinh viên',
  DEGREE: 'Bằng cấp',
  CERTIFICATE: 'Chứng chỉ',
  TRANSCRIPT: 'Bảng điểm',
  CV: 'CV (sơ yếu lý lịch)',
};
export const STAGE_TONE: Record<RecruitmentStage, string> = {
  APPLIED: 'amber',
  CV_PASSED: 'blue',
  INVITED: 'blue',
  HIRED: 'green',
  REJECTED: 'red',
};
export const RESULT_LABEL: Record<RoundResult, [string, string]> = {
  PASSED: ['Đạt', 'green'],
  FAILED: ['Không đạt', 'red'],
};
/** Hired (docs/11 §4): through recruitment, or verified before it (they have a code). */
export const isHiredTutor = (p: Pick<TutorProfileView, 'code' | 'recruitment'>) =>
  p.code !== null || p.recruitment?.stage === 'HIRED';
export const DECISION_LABEL: Record<string, string> = {
  VERIFY: 'Xác minh',
  NEEDS_CHANGES: 'Yêu cầu bổ sung',
  REJECT: 'Từ chối',
  SUSPEND: 'Tạm khóa',
  REINSTATE: 'Mở khóa',
};
export const gradesLabel = (s: { gradeFrom: number | null; gradeTo: number | null }) =>
  s.gradeFrom === null ? 'Không theo lớp' : `Lớp ${s.gradeFrom}–${s.gradeTo}`;
/** A File as base64, without the `data:...;base64,` prefix. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
