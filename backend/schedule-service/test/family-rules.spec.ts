/** docs/08 §5.2: what a leave request means for the Attendance, and a Session's review status. */
import { attendanceFor } from '../src/family/leave.service';
import { reviewOf } from '../src/family/reviews.service';

describe('leave request → Attendance (C4, C5)', () => {
  it.each([
    ['ACCEPTED', false, 'EXCUSED'],
    ['ACCEPTED', true, 'ABSENT'],
    // A minor's own request the primary Parent had not confirmed by the start: C4.
    ['PENDING_PARENT', false, 'ABSENT'],
    ['PENDING_PARENT', true, 'ABSENT'],
    ['REJECTED', false, null],
    ['CANCELLED', true, null],
  ] as const)('%s, late=%s → %s', (status, late, expected) => {
    expect(attendanceFor({ status, late })).toBe(expected);
  });
});

describe('review status of a Session (C6)', () => {
  it('one open dispute holds it, then anything still pending, else it is cleared', () => {
    expect(reviewOf(['CONFIRMED', 'DISPUTED', 'PENDING'])).toBe('DISPUTED');
    expect(reviewOf(['CONFIRMED', 'PENDING'])).toBe('AWAITING');
    expect(reviewOf(['CONFIRMED', 'AUTO_CONFIRMED', 'UPHELD', 'DISMISSED'])).toBe('CLEARED');
    expect(reviewOf([])).toBe('CLEARED');
  });
});
