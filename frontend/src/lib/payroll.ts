/** Payroll (docs/07 §6): the shapes billing-service returns and their Vietnamese labels. */
export type PayrollRunStatus =
  'DRAFT' | 'AWAITING_FUNDS' | 'SETTLING' | 'PARTIAL' | 'COMPLETED' | 'CANCELLED';
export type PayoutStatus = 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED';
export type WorkStatus =
  | 'NO_RATE'
  | 'NOT_PAYABLE'
  | 'WAITING_LOCK'
  | 'AWAITING_CONFIRMATION'
  | 'DISPUTED'
  | 'ELIGIBLE'
  | 'IN_RUN'
  | 'PAID';

export interface PayoutView {
  id: string;
  runId: string;
  tutorId: string;
  amount: number;
  status: PayoutStatus;
  attempts: number;
  bankBin: string | null;
  accountNumberMasked: string | null;
  providerRef: string | null;
  failureReason: string | null;
  paidAt: string | null;
}
export interface PayrollRunView {
  id: string;
  period: string;
  status: PayrollRunStatus;
  total: number;
  received: number;
  approvedAt: string | null;
  fundedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  payouts: PayoutView[];
}
export interface PayrollPreview {
  period: string;
  total: number;
  tutors: { tutorId: string; amount: number; sessions: number }[];
  held: {
    tutorId: string;
    amount: number;
    sessions: number;
    reason: 'NO_BANK_ACCOUNT' | 'NOTHING_TO_PAY';
  }[];
  /** Work left out until the family's confirmation is settled (docs/08 §5.2). */
  unsettled?: { awaitingConfirmation: number; disputed: number };
  classesWithoutRate: string[];
  canPay: boolean;
}
/** One Class's line of the payroll page (docs/11 §3, GET /billing/payroll/classes). */
export interface ClassPayRow {
  classId: string;
  tutorId: string | null;
  /** TRIAL: "Phí học thử" (rank × hours; the family pays nothing). */
  kind: 'REGULAR' | 'TRIAL';
  rank: 'C' | 'TC' | 'TT' | null;
  sessions: number;
  minutes: number;
  /** VND per hour; more than one when the rate changed within the month. */
  rates: number[];
  rateSource: 'RANK' | 'OVERRIDE' | null;
  pay: number;
  /** Work whose pay is not known yet (the Session's length has not arrived). */
  unpriced: number;
  revenueIssued: number;
  revenueReceived: number;
  centreShare: number;
}
export interface ClassPayReport {
  period: string;
  rows: ClassPayRow[];
  totals: {
    pay: number;
    revenueIssued: number;
    revenueReceived: number;
    centreShare: number;
    /** Fines of violations taken from the Tutors' pay this month, negative (docs/11 §5). */
    penalties?: number;
  };
}
export interface WorkItemView {
  id: string;
  /** PENALTY: a violation's fine, negative (docs/11 §5); `sessionId` is the violation. */
  kind: 'WORK' | 'ADJUSTMENT' | 'PENALTY';
  sessionId: string;
  classId: string;
  tutorId: string;
  date: string;
  attended: boolean;
  /** Hourly pay (docs/11 §1): VND per hour and the scheduled minutes; legacy work has neither. */
  hourly?: boolean;
  rate?: number | null;
  minutes?: number | null;
  rateSource?: 'RANK' | 'OVERRIDE' | null;
  amount: number | null;
  /** PENALTY: what the fine is for. */
  note?: string | null;
  status: WorkStatus;
}
export interface SandboxPaymentView {
  period: string;
  total: number;
  received: number;
}

export const RUN_STATUS: Record<PayrollRunStatus, [string, string]> = {
  DRAFT: ['Nháp', 'neutral'],
  AWAITING_FUNDS: ['Chờ thanh toán', 'amber'],
  SETTLING: ['Đang chia tiền', 'amber'],
  PARTIAL: ['Còn khoản lỗi', 'red'],
  COMPLETED: ['Đã trả đủ', 'green'],
  CANCELLED: ['Đã hủy', 'neutral'],
};
export const PAYOUT_STATUS: Record<PayoutStatus, [string, string]> = {
  PENDING: ['Chờ chuyển', 'neutral'],
  PROCESSING: ['Đang chuyển', 'amber'],
  PAID: ['Đã nhận', 'green'],
  FAILED: ['Lỗi', 'red'],
};
export const WORK_STATUS: Record<WorkStatus, [string, string]> = {
  NO_RATE: ['Chưa đủ dữ liệu tính công (giờ học của buổi)', 'amber'],
  NOT_PAYABLE: ['Không tính công', 'neutral'],
  WAITING_LOCK: ['Chờ hết hạn sửa điểm danh', 'neutral'],
  // docs/08 §5.2, C6: notes written and the family's confirmation (or 48 hours) first.
  AWAITING_CONFIRMATION: ['Chờ nội dung buổi / gia đình xác nhận', 'neutral'],
  DISPUTED: ['Đang có phản ánh, chờ Giáo vụ xử lý', 'red'],
  ELIGIBLE: ['Hợp lệ, chờ chốt', 'amber'],
  IN_RUN: ['Đang chi trả', 'amber'],
  PAID: ['Đã trả', 'green'],
};
export const HELD_REASON = {
  NO_BANK_ACCOUNT: 'Chưa có tài khoản ngân hàng (hoặc đã rút đồng ý)',
  NOTHING_TO_PAY: 'Số tiền sau điều chỉnh không dương, chuyển sang kỳ sau',
} as const;
