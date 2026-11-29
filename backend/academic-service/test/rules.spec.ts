import { lateness, outOfTen } from '../src/classroom/assignments.service';
import { isMeetingUrl } from '../src/classroom/schemas';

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
