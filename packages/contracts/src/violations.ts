import { z } from 'zod';

/**
 * A Tutor's violation (docs/11 §5, S4). Five are detected by the system from the Session check-in
 * data, the notes and the homework; the others are recorded by hand by Staff or the Admin.
 * `PAID_LEAVE` is a leave asked at least 3 hours before the Session (the Tutor cancelled it in
 * time): not a fault, but only 3 per month are free of charge (0 / 50.000 / 100.000 VND) and a 4th
 * in the same month counts as an unexcused absence.
 */
export const ViolationType = z.enum([
  'LATE_START',
  'EARLY_END',
  'NOTES_MISSING',
  'HOMEWORK_UNGRADED',
  'LATE_CANCEL',
  'PAID_LEAVE',
  'UNEXCUSED_ABSENCE',
  'ATTITUDE',
  'ABANDON_CLASS',
  'QUIT',
]);
export type ViolationType = z.infer<typeof ViolationType>;

/** LIGHT (nhẹ), LEAVE (nghỉ có xin phép) or HEAVY (nặng). */
export const ViolationSeverity = z.enum(['LIGHT', 'LEAVE', 'HEAVY']);
export type ViolationSeverity = z.infer<typeof ViolationSeverity>;

/**
 * Where a violation stands: waiting for the Tutor's explanation (3 days), waiting for the Admin's
 * decision on it, accepted (no penalty, not counted), rejected (penalty), or no explanation in
 * time (penalty applied automatically).
 */
export const ViolationStatus = z.enum([
  'AWAITING_EXPLANATION',
  'PENDING_REVIEW',
  'ACCEPTED',
  'REJECTED',
  'AUTO_PENALIZED',
]);
export type ViolationStatus = z.infer<typeof ViolationStatus>;

/**
 * What the occurrence means: NONE (a free paid leave), WARNING (0 VND, still a violation), FINE,
 * DISMISSAL (the rules say dismissal: the Admin confirms it, never automatic) or ADMIN_DECIDES
 * (another heavy violation: the Admin decides whether to dismiss).
 */
export const ViolationOutcome = z.enum(['NONE', 'WARNING', 'FINE', 'DISMISSAL', 'ADMIN_DECIDES']);
export type ViolationOutcome = z.infer<typeof ViolationOutcome>;

/** Detected by the system; the rest are recorded by hand. */
export const AUTO_VIOLATIONS: readonly ViolationType[] = [
  'LATE_START',
  'EARLY_END',
  'NOTES_MISSING',
  'HOMEWORK_UNGRADED',
  'LATE_CANCEL',
  'PAID_LEAVE',
];

export const VIOLATION_LABEL: Record<ViolationType, string> = {
  LATE_START: 'Bắt đầu muộn',
  EARLY_END: 'Kết thúc sớm',
  NOTES_MISSING: 'Không ghi nội dung buổi trong 24 giờ',
  HOMEWORK_UNGRADED: 'Chưa chấm bài tập 7 ngày sau hạn nộp',
  LATE_CANCEL: 'Xin nghỉ / hủy buổi dưới 3 giờ trước giờ học',
  PAID_LEAVE: 'Nghỉ có xin phép',
  UNEXCUSED_ABSENCE: 'Tự ý nghỉ dạy (nghỉ không phép)',
  ATTITUDE: 'Thái độ / đạo đức',
  ABANDON_CLASS: 'Bỏ lớp',
  QUIT: 'Nghỉ việc',
};

export const SEVERITY_OF: Record<ViolationType, ViolationSeverity> = {
  LATE_START: 'LIGHT',
  EARLY_END: 'LIGHT',
  NOTES_MISSING: 'LIGHT',
  HOMEWORK_UNGRADED: 'LIGHT',
  LATE_CANCEL: 'LIGHT',
  PAID_LEAVE: 'LEAVE',
  UNEXCUSED_ABSENCE: 'HEAVY',
  ATTITUDE: 'HEAVY',
  ABANDON_CLASS: 'HEAVY',
  QUIT: 'HEAVY',
};

/** Starting the Session this late (minutes after the scheduled start) is LATE_START. */
export const LATE_START_MINUTES = 15;
/** Notes not there this long after the scheduled end: NOTES_MISSING. */
export const NOTES_DUE_HOURS = 24;
/** Homework not graded this long after its due date: HOMEWORK_UNGRADED. */
export const GRADING_DUE_DAYS = 7;
/** Cancelling a Session less than this long before it starts: LATE_CANCEL; otherwise a leave. */
export const LEAVE_NOTICE_HOURS = 3;
/** Free and fined leaves per month; the next one in the same month is an unexcused absence. */
export const PAID_LEAVES_PER_MONTH = 3;
/** The Tutor has this long to explain; then the penalty applies by itself. */
export const EXPLANATION_DAYS = 3;

export interface ViolationRule {
  severity: ViolationSeverity;
  outcome: ViolationOutcome;
  /** VND taken from that month's pay (0 for a warning, a free leave or a dismissal). */
  penalty: number;
}

/**
 * The rule for the `occurrence`-th violation of `type` (1-based). Occurrences count over all time
 * per type, except PAID_LEAVE, which counts within one month (the caller turns a 4th leave in a
 * month into an UNEXCUSED_ABSENCE first, see `leaveOrAbsence`).
 */
export function violationRule(type: ViolationType, occurrence: number): ViolationRule {
  if (!Number.isInteger(occurrence) || occurrence < 1) {
    throw new RangeError('occurrence must be a positive integer');
  }
  const severity = SEVERITY_OF[type];
  if (type === 'PAID_LEAVE') {
    if (occurrence > PAID_LEAVES_PER_MONTH) {
      throw new RangeError('a 4th leave in a month is an unexcused absence');
    }
    return {
      severity,
      outcome: occurrence === 1 ? 'NONE' : 'FINE',
      penalty: [0, 50_000, 100_000][occurrence - 1],
    };
  }
  if (type === 'UNEXCUSED_ABSENCE') {
    if (occurrence >= 3) return { severity, outcome: 'DISMISSAL', penalty: 0 };
    return { severity, outcome: 'FINE', penalty: occurrence === 1 ? 200_000 : 400_000 };
  }
  if (severity === 'HEAVY') return { severity, outcome: 'ADMIN_DECIDES', penalty: 0 };
  if (occurrence === 1) return { severity, outcome: 'WARNING', penalty: 0 };
  if (occurrence <= 3) return { severity, outcome: 'FINE', penalty: 25_000 };
  return { severity, outcome: 'DISMISSAL', penalty: 0 };
}

/** A leave is PAID_LEAVE up to the monthly limit, then UNEXCUSED_ABSENCE. */
export const leaveOrAbsence = (leavesThisMonthBefore: number): ViolationType =>
  leavesThisMonthBefore >= PAID_LEAVES_PER_MONTH ? 'UNEXCUSED_ABSENCE' : 'PAID_LEAVE';

/** A violation whose penalty or dismissal is in force: every status but ACCEPTED counts. */
export const countsAsViolation = (status: ViolationStatus) => status !== 'ACCEPTED';

/** The outcome raises the dismissal alert (the Admin confirms; never automatic). */
export const raisesDismissal = (outcome: ViolationOutcome) =>
  outcome === 'DISMISSAL' || outcome === 'ADMIN_DECIDES';
