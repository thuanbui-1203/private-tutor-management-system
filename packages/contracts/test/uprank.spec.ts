import { blocksUpRank, monthsBetween, upRankEligibility, type UpRankFacts } from '../src';

const now = new Date('2026-12-01T03:00:00.000Z');
const good: UpRankFacts = {
  rank: 'C',
  since: new Date('2026-08-15T03:00:00.000Z'),
  scores: [5, 5, 4, 5, 5],
  violations: 0,
  sessions: 12,
  noAttendance: 0,
  noNotes: 0,
  ungradedHomework: 0,
};

describe('up rank eligibility (docs/11 §6)', () => {
  it('counts full calendar months on the Vietnam calendar', () => {
    expect(monthsBetween(new Date('2026-09-01T03:00:00Z'), new Date('2026-12-01T02:59:00Z'))).toBe(
      2,
    );
    expect(monthsBetween(new Date('2026-09-01T03:00:00Z'), new Date('2026-12-01T03:00:00Z'))).toBe(
      3,
    );
    // 23:30 on 31/08 in Vietnam is still August there.
    expect(monthsBetween(new Date('2026-08-31T16:30:00Z'), new Date('2026-11-30T16:00:00Z'))).toBe(
      2,
    );
    expect(monthsBetween(now, new Date('2026-01-01'))).toBe(0);
  });

  it('C → TC after 3 months with ≥ 5 ratings averaging ≥ 4.5, no violation, every duty done', () => {
    const check = upRankEligibility(good, now);
    expect(check).toMatchObject({
      from: 'C',
      to: 'TC',
      eligible: true,
      seniority: { months: 3, required: 3, ok: true },
      rating: { average: 4.8, count: 5, ok: true },
    });
  });

  it('TC → TT needs 4 months; TT is the top', () => {
    expect(upRankEligibility({ ...good, rank: 'TC' }, now)).toMatchObject({
      to: 'TT',
      eligible: false,
      seniority: { months: 3, required: 4, ok: false },
    });
    expect(upRankEligibility({ ...good, rank: 'TT' }, now)).toMatchObject({
      to: null,
      eligible: false,
    });
  });

  it('each condition alone blocks it', () => {
    expect(upRankEligibility({ ...good, scores: [5, 5, 5, 5] }, now).eligible).toBe(false);
    expect(upRankEligibility({ ...good, scores: [5, 4, 4, 5, 4] }, now).rating).toEqual({
      average: 4.4,
      count: 5,
      ok: false,
    });
    expect(upRankEligibility({ ...good, violations: 1 }, now).eligible).toBe(false);
    expect(upRankEligibility({ ...good, noNotes: 1 }, now).eligible).toBe(false);
    expect(upRankEligibility({ ...good, noAttendance: 1 }, now).eligible).toBe(false);
    expect(upRankEligibility({ ...good, ungradedHomework: 1 }, now).eligible).toBe(false);
  });

  it('an accepted explanation and a free paid leave do not block; a warning does', () => {
    expect(blocksUpRank({ status: 'ACCEPTED', outcome: 'WARNING' })).toBe(false);
    expect(blocksUpRank({ status: 'AWAITING_EXPLANATION', outcome: 'NONE' })).toBe(false);
    expect(blocksUpRank({ status: 'AUTO_PENALIZED', outcome: 'WARNING' })).toBe(true);
    expect(blocksUpRank({ status: 'REJECTED', outcome: 'FINE' })).toBe(true);
  });
});
