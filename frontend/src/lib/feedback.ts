/**
 * Leave requests, the family's confirmation of a Session and ratings of Tutors (docs/08 §5.2):
 * Vietnamese labels and badge colours for the codes schedule-service returns.
 */
import type { ConfirmationStatus, LeaveStatus, RatingStatus, ReviewStatus } from './types';

export const LEAVE_STATUS: Record<LeaveStatus, [string, string]> = {
  PENDING_PARENT: ['Chờ phụ huynh xác nhận', 'amber'],
  ACCEPTED: ['Đã nhận đơn', 'green'],
  REJECTED: ['Phụ huynh không đồng ý', 'red'],
  CANCELLED: ['Đã rút đơn', 'neutral'],
};

export const CONFIRMATION_STATUS: Record<ConfirmationStatus, [string, string]> = {
  PENDING: ['Chờ xác nhận', 'amber'],
  CONFIRMED: ['Đã xác nhận', 'green'],
  AUTO_CONFIRMED: ['Tự xác nhận sau 48 giờ', 'green'],
  DISPUTED: ['Đang phản ánh', 'red'],
  UPHELD: ['Phản ánh đúng, đã xử lý', 'blue'],
  DISMISSED: ['Phản ánh bị bác', 'neutral'],
};

export const REVIEW_STATUS: Record<ReviewStatus, [string, string]> = {
  AWAITING: ['Chờ gia đình xác nhận', 'amber'],
  DISPUTED: ['Gia đình đang phản ánh', 'red'],
  CLEARED: ['Đã xác nhận', 'green'],
};

export const RATING_STATUS: Record<RatingStatus, [string, string]> = {
  PENDING: ['Chờ duyệt', 'amber'],
  APPROVED: ['Đã duyệt, công khai', 'green'],
  REJECTED: ['Không duyệt', 'neutral'],
};

/** C4 / C5 in one line for the family. */
export const leaveRule = (late: boolean) =>
  late
    ? 'Báo nghỉ dưới 24 giờ trước giờ học: tính là vắng không phép (vẫn tính học phí theo quy định của lớp).'
    : 'Báo nghỉ từ 24 giờ trở lên: vắng có phép, không tính học phí.';

export const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);
