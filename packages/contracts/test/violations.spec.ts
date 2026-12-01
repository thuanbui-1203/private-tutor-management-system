import { leaveOrAbsence, raisesDismissal, violationRule } from '../src';

describe('violation penalties (docs/11 §5)', () => {
  it('light: a warning, then 25.000 twice, then dismissal', () => {
    expect(violationRule('LATE_START', 1)).toEqual({
      severity: 'LIGHT',
      outcome: 'WARNING',
      penalty: 0,
    });
    expect(violationRule('NOTES_MISSING', 2).penalty).toBe(25_000);
    expect(violationRule('EARLY_END', 3).penalty).toBe(25_000);
    expect(violationRule('HOMEWORK_UNGRADED', 4)).toEqual({
      severity: 'LIGHT',
      outcome: 'DISMISSAL',
      penalty: 0,
    });
    expect(violationRule('LATE_CANCEL', 7).outcome).toBe('DISMISSAL');
  });

  it('paid leave: 0, 50.000, 100.000 within a month; the 4th is an unexcused absence', () => {
    expect([1, 2, 3].map((n) => violationRule('PAID_LEAVE', n).penalty)).toEqual([
      0, 50_000, 100_000,
    ]);
    expect(violationRule('PAID_LEAVE', 1).outcome).toBe('NONE');
    expect(() => violationRule('PAID_LEAVE', 4)).toThrow(RangeError);
    expect(leaveOrAbsence(0)).toBe('PAID_LEAVE');
    expect(leaveOrAbsence(2)).toBe('PAID_LEAVE');
    expect(leaveOrAbsence(3)).toBe('UNEXCUSED_ABSENCE');
  });

  it('unexcused absence: 200.000, 400.000, then dismissal', () => {
    expect(violationRule('UNEXCUSED_ABSENCE', 1)).toEqual({
      severity: 'HEAVY',
      outcome: 'FINE',
      penalty: 200_000,
    });
    expect(violationRule('UNEXCUSED_ABSENCE', 2).penalty).toBe(400_000);
    expect(violationRule('UNEXCUSED_ABSENCE', 3).outcome).toBe('DISMISSAL');
  });

  it('other heavy violations: the Admin decides, no fine', () => {
    for (const t of ['ATTITUDE', 'ABANDON_CLASS', 'QUIT'] as const) {
      expect(violationRule(t, 1)).toEqual({
        severity: 'HEAVY',
        outcome: 'ADMIN_DECIDES',
        penalty: 0,
      });
    }
    expect(raisesDismissal('ADMIN_DECIDES')).toBe(true);
    expect(raisesDismissal('FINE')).toBe(false);
  });

  it('refuses a non-positive occurrence', () => {
    expect(() => violationRule('LATE_START', 0)).toThrow(RangeError);
  });
});
