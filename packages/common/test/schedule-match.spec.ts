import { SlotsParam } from '../src';

describe('SlotsParam (docs/10, "Khớp lịch")', () => {
  it('reads weekday@from-to slots', () => {
    expect(SlotsParam.parse('1@18:00-20:00, 7@08:30-10:00')).toEqual([
      { weekday: 1, start: '18:00', end: '20:00' },
      { weekday: 7, start: '08:30', end: '10:00' },
    ]);
    expect(SlotsParam.parse('')).toEqual([]);
  });

  it('refuses a bad weekday, a bad time or an empty window', () => {
    for (const bad of ['8@18:00-20:00', '1@24:00-25:00', '1@20:00-18:00', '1@18:00', 'x']) {
      expect(SlotsParam.safeParse(bad).success).toBe(false);
    }
  });
});
