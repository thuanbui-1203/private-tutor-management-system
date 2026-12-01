/**
 * Tutor violations (docs/11 §5, S4): the kinds, their weight, where each stands, and the labels
 * every screen uses. The rules themselves (counting, penalties) live in tutor-service.
 */
import type {
  ViolationOutcome,
  ViolationSeverity,
  ViolationStatus,
  ViolationType,
} from '@tms/contracts';
import { formatMoney } from './format';

export type { ViolationOutcome, ViolationSeverity, ViolationStatus, ViolationType };

export interface ViolationView {
  id: string;
  tutorId: string;
  type: ViolationType;
  severity: ViolationSeverity;
  occurrence: number;
  outcome: ViolationOutcome;
  penalty: number;
  status: ViolationStatus;
  occurredAt: string;
  period: string;
  sessionId: string | null;
  classId: string | null;
  detail: string;
  source: 'AUTO' | 'MANUAL';
  explainBy: string;
  explanation: string | null;
  explainedAt: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  penaltyApplied: boolean;
  dismissalAlert: boolean;
  dismissal: 'DISMISSED' | 'KEPT' | null;
  dismissalNote?: string | null;
  recordedByRole?: string | null;
}

export interface ViolationTutor {
  tutorId: string;
  displayName: string | null;
  phone: string | null;
  code: string | null;
  status: string;
}

export type CentreViolation = ViolationView & { tutor?: ViolationTutor };

export const VIOLATION_LABEL: Record<ViolationType, string> = {
  LATE_START: 'Bắt đầu muộn',
  EARLY_END: 'Kết thúc sớm',
  NOTES_MISSING: 'Không ghi nội dung buổi trong 24 giờ',
  HOMEWORK_UNGRADED: 'Chưa chấm bài tập 7 ngày sau hạn',
  LATE_CANCEL: 'Xin nghỉ / hủy buổi dưới 3 giờ',
  PAID_LEAVE: 'Nghỉ có xin phép',
  UNEXCUSED_ABSENCE: 'Tự ý nghỉ dạy (nghỉ không phép)',
  ATTITUDE: 'Thái độ / đạo đức',
  ABANDON_CLASS: 'Bỏ lớp',
  QUIT: 'Nghỉ việc',
};

/** What Staff and the Admin record by hand (the others are detected). */
export const MANUAL_TYPES: ViolationType[] = [
  'UNEXCUSED_ABSENCE',
  'ATTITUDE',
  'ABANDON_CLASS',
  'QUIT',
  'LATE_START',
  'EARLY_END',
  'NOTES_MISSING',
  'HOMEWORK_UNGRADED',
  'LATE_CANCEL',
  'PAID_LEAVE',
];

export const SEVERITY_LABEL: Record<ViolationSeverity, [string, string]> = {
  LIGHT: ['Nhẹ', 'amber'],
  LEAVE: ['Nghỉ có phép', 'neutral'],
  HEAVY: ['Nặng', 'red'],
};

export const STATUS_LABEL: Record<ViolationStatus, [string, string]> = {
  AWAITING_EXPLANATION: ['Chờ giải trình', 'amber'],
  PENDING_REVIEW: ['Chờ duyệt', 'blue'],
  ACCEPTED: ['Đã chấp nhận', 'green'],
  REJECTED: ['Không chấp nhận', 'red'],
  AUTO_PENALIZED: ['Tự động trừ', 'red'],
};

/** "Mức phạt / hình thức" of one violation. */
export function penaltyText(v: Pick<ViolationView, 'outcome' | 'penalty'>): string {
  switch (v.outcome) {
    case 'NONE':
      return 'Không phạt (0 VND)';
    case 'WARNING':
      return 'Cảnh cáo (0 VND)';
    case 'FINE':
      return `Phạt ${formatMoney(v.penalty)}`;
    case 'DISMISSAL':
      return 'Cho thôi việc (Admin xác nhận)';
    case 'ADMIN_DECIDES':
      return 'Nặng: Admin quyết định cho thôi việc';
  }
}
