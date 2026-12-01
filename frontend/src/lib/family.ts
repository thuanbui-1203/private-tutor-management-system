/** Family accounts and the learner profile (docs/08 §3): types, labels and error texts. */
import { ApiError, describeError } from './api';

export type FamilyDirection = 'PARENT_INVITES_CHILD' | 'STUDENT_INVITES_GUARDIAN';

export interface FamilyCode {
  linkId: string;
  direction: FamilyDirection;
  code: string;
  expiresAt: string;
  /** Present when an e-mail address was given. */
  emailSent?: boolean;
}

export interface FamilyCodeInfo {
  linkId: string;
  direction: FamilyDirection;
  studentName: string;
  inviterName: string;
  expiresAt: string;
  /** A second-Parent invitation from the primary Parent (Q4): the one who enters it is secondary. */
  asSecondary?: boolean;
}

export interface ParentProfileView {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  provinceCode?: number | null;
  /** Staff / Admin verify a Parent who signed up on their own (docs/hoc-sinh-phu-huynh.md Q1a). */
  verification?: 'PENDING' | 'VERIFIED' | 'REJECTED';
  rejectionReason?: string | null;
}

export type Programme = 'MOET' | 'SPECIALIZED' | 'INTERNATIONAL' | 'BILINGUAL';
export type Level = 'WEAK' | 'AVERAGE' | 'GOOD' | 'EXCELLENT';
export type LearningMode = 'OFFLINE' | 'ONLINE' | 'HYBRID';
export type LearnerArea =
  | { kind: 'VN'; provinceCode: number; wardCode: number | null }
  | { kind: 'ABROAD'; country: string; timezone: string };

export interface FreeSlot {
  weekday: number;
  start: string;
  end: string;
}

export interface LearningProfileView {
  studentId: string;
  fullName: string;
  school: string | null;
  grade: number | null;
  programme: Programme | null;
  subjectLevels: { subject: string; level: Level }[];
  goals: string | null;
  area: LearnerArea | null;
  mode: LearningMode | null;
  freeSlots: FreeSlot[];
  updatedBy: string | null;
  actedBy: string | null;
  updatedAt: string | null;
}

export interface PlacementSurveyView {
  id: string;
  subject: string;
  selfLevel: number;
  lastScore: string | null;
  weakAreas: string | null;
  goal: string | null;
  actedBy: string | null;
  createdAt: string;
}

export const PROGRAMME_LABEL: Record<Programme, string> = {
  MOET: 'Chương trình Bộ GD&ĐT',
  SPECIALIZED: 'Chuyên',
  INTERNATIONAL: 'Quốc tế',
  BILINGUAL: 'Song ngữ',
};

export const LEVEL_LABEL: Record<Level, string> = {
  WEAK: 'Yếu',
  AVERAGE: 'Trung bình',
  GOOD: 'Khá',
  EXCELLENT: 'Giỏi',
};

export const MODE_LABEL: Record<LearningMode, string> = {
  OFFLINE: 'Học trực tiếp',
  ONLINE: 'Học online',
  HYBRID: 'Kết hợp',
};

export const SELF_LEVEL_LABEL: Record<number, string> = {
  1: '1 – Mất gốc',
  2: '2 – Yếu',
  3: '3 – Trung bình',
  4: '4 – Khá',
  5: '5 – Giỏi',
};

const CODE_TEXT: Record<string, string> = {
  PARENT_PROFILE_REQUIRED:
    'Hãy điền họ tên và số điện thoại của bạn trước (mục "Thông tin của tôi").',
  FAMILY_CHILD_HAS_ACCOUNT: 'Hồ sơ này đã có tài khoản học sinh riêng.',
  FAMILY_ALREADY_HAS_PROFILE:
    'Tài khoản này đã có hồ sơ học sinh. Hãy tạo mã mời phụ huynh ở trang Gia đình và gửi cho phụ huynh nhập.',
  FAMILY_ALREADY_LINKED: 'Bạn đã là phụ huynh của học sinh này.',
  FAMILY_CODE_LOCKED: 'Mã đã bị khóa vì nhập sai 5 lần. Hãy xin mã mới.',
  FAMILY_CODE_EXPIRED: 'Mã đã được dùng, đã bị thay bằng mã mới hoặc đã hết hạn. Hãy xin mã mới.',
  FAMILY_CODE_WRONG_ROLE:
    'Mã này dành cho người khác nhập: mã của phụ huynh do học sinh nhập, mã của học sinh do phụ huynh nhập.',
  FAMILY_CODE_TOO_MANY_TRIES:
    'Bạn đã nhập sai quá nhiều lần. Hãy thử lại sau 1 giờ hoặc mở liên kết trong email mời.',
  GUARDIAN_REQUIRED:
    'Học sinh dưới 18 tuổi cần liên kết phụ huynh chính trước khi ghi danh lớp có thu phí.',
  PARENT_NOT_VERIFIED:
    'Phụ huynh chính chưa được Giáo vụ duyệt: trung tâm sẽ liên hệ số điện thoại đã khai rồi duyệt, sau đó mới ghi danh được lớp có thu phí.',
  PAYER_REQUIRED:
    'Học sinh đã đủ 18 tuổi nhưng chưa có người thanh toán: liên kết phụ huynh, hoặc học sinh bấm "Tôi tự thanh toán" ở trang Gia đình.',
  PRIMARY_PARENT_ONLY: 'Chỉ phụ huynh chính mới làm được việc này.',
  ASK_THE_CENTRE:
    'Phụ huynh chính đang là người thanh toán: muốn đổi, hãy nhờ Giáo vụ của trung tâm.',
  MINOR_CANNOT_SELF_PAY: 'Dưới 18 tuổi thì phụ huynh chính là người thanh toán.',
  ALREADY_SELF: 'Bạn đã là người tự thanh toán.',
  CLASS_NOT_LISTED:
    'Lớp này không còn nhận học sinh mới. Hãy từ chối đề xuất hoặc nhờ trung tâm tìm lớp khác.',
  TUTOR_NOT_LISTED:
    'Gia sư này hiện không nhận học sinh mới. Hãy từ chối đề xuất hoặc nhờ trung tâm tìm gia sư khác.',
};

/** Why a Student may not join a paid class yet, in Vietnamese (docs/hoc-sinh-phu-huynh.md §7). */
export const PAID_BLOCK_TEXT: Record<string, string> = {
  GUARDIAN_REQUIRED: CODE_TEXT.GUARDIAN_REQUIRED,
  PARENT_NOT_VERIFIED: CODE_TEXT.PARENT_NOT_VERIFIED,
  PAYER_REQUIRED: CODE_TEXT.PAYER_REQUIRED,
};

/** A Vietnamese sentence for a family / learner API error, by its `code` when there is one. */
export function familyErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    const body = err.body as { code?: string; attemptsLeft?: number } | null;
    if (body?.code === 'FAMILY_CODE_INVALID') {
      const wrong =
        body.attemptsLeft !== undefined
          ? `Mã không đúng. Còn ${body.attemptsLeft} lần thử.`
          : 'Mã không đúng.';
      // Without the e-mailed link, a code meant for the other kind of account counts as wrong.
      return `${wrong} Lưu ý: mã mời con do tài khoản học sinh nhập, mã mời phụ huynh do tài khoản phụ huynh nhập.`;
    }
    if (body?.code && CODE_TEXT[body.code]) return CODE_TEXT[body.code];
  }
  return describeError(err);
}
