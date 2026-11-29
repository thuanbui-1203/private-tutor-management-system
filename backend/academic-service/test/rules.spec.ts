import { memberFrom, memberUntil } from '../src/access/access.service';
import { lateness, outOfTen } from '../src/classroom/assignments.service';
import { isMeetingUrl } from '../src/classroom/schemas';
import { isReplay } from '../src/activity/projection';

describe('BR-AC-02: meeting links', () => {
  it.each([
    ['https://meet.google.com/abc-defg-hij', true],
    ['https://zoom.us/j/123456789', true],
    ['https://us02web.zoom.us/j/123?pwd=x', true],
    ['http://meet.google.com/abc', false],
    ['https://meet.google.com.evil.example/abc', false],
    ['https://evilzoom.us/j/1', false],
    ['https://user:pass@zoom.us/j/1', false],
    ['javascript:alert(1)', false],
    ['meet.google.com/abc', false],
  ])('%s → %s', (url, ok) => {
    expect(isMeetingUrl(url)).toBe(ok);
  });
});

describe('late work (docs/08 §5.1)', () => {
  const dueAt = new Date('2026-12-01T10:00:00Z');
  const before = new Date('2026-12-01T09:59:59Z');
  const after = new Date('2026-12-01T10:00:01Z');

  it('in time is never late', () => {
    expect(lateness({ dueAt, allowLate: false }, before, false)).toEqual({
      late: false,
      allowed: true,
    });
  });

  it('after the due time: LATE when allowed, refused otherwise, unless returned to redo', () => {
    expect(lateness({ dueAt, allowLate: true }, after, false)).toEqual({
      late: true,
      allowed: true,
    });
    expect(lateness({ dueAt, allowLate: false }, after, false)).toEqual({
      late: true,
      allowed: false,
    });
    expect(lateness({ dueAt, allowLate: false }, after, true)).toEqual({
      late: true,
      allowed: true,
    });
  });

  it('scores are reported out of 10', () => {
    expect(outOfTen(15, 20)).toBe(7.5);
    expect(outOfTen(2, 3)).toBe(6.67);
    expect(outOfTen(10, 10)).toBe(10);
  });
});

describe('BR-AC-03: when a withdrawn Student stopped being in the Class', () => {
  const leftAt = new Date('2026-11-20T00:00:00Z'); // a date column
  it('is null while the Student is in the Class', () => {
    expect(memberUntil({ leftAt: null, changedAt: new Date() })).toBeNull();
  });
  it('is the time of the withdrawal', () => {
    const at = new Date('2026-11-20T03:15:00Z');
    expect(memberUntil({ leftAt, changedAt: at })).toEqual(at);
  });
  it('is at most the end of that day in Vietnam, for a later copy of the Roster', () => {
    expect(memberUntil({ leftAt, changedAt: new Date('2026-11-25T00:00:00Z') })).toEqual(
      new Date('2026-11-20T17:00:00Z'),
    );
  });
  it('starts at the start of the joining day in Vietnam', () => {
    expect(memberFrom({ joinedAt: leftAt })).toEqual(new Date('2026-11-19T17:00:00Z'));
  });
});

describe('docs/10: a replayed past fact is never counted unread', () => {
  it('flags an event that reports a change made over an hour earlier', () => {
    expect(isReplay('2026-11-30T10:00:00.000Z', '2026-11-20T08:00:00.000Z')).toBe(true);
    expect(isReplay('2026-11-30T10:00:00.050Z', '2026-11-30T10:00:00.000Z')).toBe(false);
    expect(isReplay('2026-11-30T10:30:00.000Z', '2026-11-30T10:00:00.000Z')).toBe(false);
  });
});
