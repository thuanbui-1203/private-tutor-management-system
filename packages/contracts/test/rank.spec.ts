import { nextRank, pickCodeNumber, tutorCode, yearDigits } from '../src';

describe('ranks and codes (docs/11 §1–§2)', () => {
  it('a rank goes C → TC → TT and stops', () => {
    expect(nextRank('C')).toBe('TC');
    expect(nextRank('TC')).toBe('TT');
    expect(nextRank('TT')).toBeNull();
  });

  it('picks a free number of the year, and none once all 1000 are taken', () => {
    const used = new Set(Array.from({ length: 999 }, (_, n) => `26${String(n).padStart(3, '0')}`));
    expect(pickCodeNumber('26', used)).toBe('26999');
    used.add('26999');
    expect(pickCodeNumber('26', used)).toBeNull();
    expect(pickCodeNumber('27', used, () => 0)).toBe('27000');
  });

  it('formats the code and reads the Vietnam year', () => {
    expect(tutorCode('TC', '26123')).toBe('GS.TC.26123');
    expect(yearDigits(new Date('2026-12-31T18:00:00Z'))).toBe('27');
  });
});
