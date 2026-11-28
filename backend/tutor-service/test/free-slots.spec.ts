/** Real free slots of a Tutor (docs/08 §4.1): weekly hours minus the Sessions already scheduled. */
import { freeSlots } from '../src/directory/directory.service';

describe('freeSlots', () => {
  const now = new Date('2026-12-01T00:00:00Z'); // Tuesday 07:00 in Vietnam
  const at = (iso: string) => new Date(iso);

  it('cuts the busy hours out of each day of the next 4 weeks, in the slot time zone', () => {
    const slots = freeSlots(
      [{ weekday: 2, startTime: '18:00', endTime: '21:00', timezone: 'Asia/Ho_Chi_Minh' }],
      [{ startsAt: at('2026-12-08T12:00:00Z'), endsAt: at('2026-12-08T13:30:00Z') }], // 19:00–20:30
      now,
    );
    expect(slots).toHaveLength(5); // 4 Tuesdays (one split in two)
    expect(slots.filter((s) => s.date === '2026-12-08')).toEqual([
      {
        date: '2026-12-08',
        weekday: 2,
        startTime: '18:00',
        endTime: '19:00',
        timezone: 'Asia/Ho_Chi_Minh',
      },
      {
        date: '2026-12-08',
        weekday: 2,
        startTime: '20:30',
        endTime: '21:00',
        timezone: 'Asia/Ho_Chi_Minh',
      },
    ]);
  });

  it('drops what has already passed today and merges overlapping hours', () => {
    const late = new Date('2026-12-01T12:30:00Z'); // Tuesday 19:30 in Vietnam
    const slots = freeSlots(
      [
        { weekday: 2, startTime: '18:00', endTime: '20:00', timezone: 'Asia/Ho_Chi_Minh' },
        { weekday: 2, startTime: '19:00', endTime: '21:00', timezone: 'Asia/Ho_Chi_Minh' },
      ],
      [],
      late,
    );
    expect(slots[0]).toMatchObject({ date: '2026-12-01', startTime: '19:30', endTime: '21:00' });
    expect(slots[1]).toMatchObject({ date: '2026-12-08', startTime: '18:00', endTime: '21:00' });
  });

  it('reads a Session in the time zone of the hours it overlaps (abroad Tutors)', () => {
    const slots = freeSlots(
      [{ weekday: 2, startTime: '09:00', endTime: '12:00', timezone: 'Europe/Paris' }],
      [{ startsAt: at('2026-12-08T09:00:00Z'), endsAt: at('2026-12-08T10:00:00Z') }], // 10:00–11:00 Paris
      now,
    );
    expect(
      slots.filter((s) => s.date === '2026-12-08').map((s) => [s.startTime, s.endTime]),
    ).toEqual([
      ['09:00', '10:00'],
      ['11:00', '12:00'],
    ]);
  });
});
