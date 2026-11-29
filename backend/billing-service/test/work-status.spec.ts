/** BR-PY-01 as extended by docs/08 §5.2 (C6): where one work item stands. */
import { workStatus } from '../src/payroll/work.service';

const locked = new Date('2026-01-20T00:00:00Z');
const item = (over: object = {}) => ({
  amount: 150_000,
  kind: 'WORK' as const,
  date: new Date('2026-01-10T00:00:00Z'),
  payoutId: null as string | null,
  ...over,
});

describe('workStatus', () => {
  it('pays only a settled Session: confirmed, auto-confirmed or resolved (CLEARED)', () => {
    expect(workStatus(item(), undefined, locked, 'CLEARED')).toBe('ELIGIBLE');
    expect(workStatus(item(), undefined, locked, undefined)).toBe('AWAITING_CONFIRMATION');
    expect(workStatus(item(), undefined, locked, 'AWAITING')).toBe('AWAITING_CONFIRMATION');
    expect(workStatus(item(), undefined, locked, 'DISPUTED')).toBe('DISPUTED');
  });

  it('the older rules come first: edit window, rate, nobody came; a paid item stays paid', () => {
    const recent = { date: new Date('2026-01-25T00:00:00Z') };
    expect(workStatus(item(recent), undefined, locked, 'CLEARED')).toBe('WAITING_LOCK');
    expect(workStatus(item({ amount: null }), undefined, locked, 'CLEARED')).toBe('NO_RATE');
    expect(workStatus(item({ amount: 0 }), undefined, locked, 'DISPUTED')).toBe('NOT_PAYABLE');
    expect(workStatus(item({ payoutId: 'p' }), 'PAID', locked, 'DISPUTED')).toBe('PAID');
    // An adjustment of a disputed Session waits too.
    expect(
      workStatus(item({ kind: 'ADJUSTMENT', amount: -150_000 }), undefined, locked, 'DISPUTED'),
    ).toBe('DISPUTED');
  });
});
