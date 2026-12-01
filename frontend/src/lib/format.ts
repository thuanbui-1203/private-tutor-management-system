/** VND and Asia/Ho_Chi_Minh formatting (BR-SYS-02). */
const TZ = 'Asia/Ho_Chi_Minh';
const dateFmt = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TZ,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const timeFmt = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TZ,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const weekdayFmt = new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, weekday: 'long' });

/** 1500000 → "1.500.000": whole đồng, thousands separated by dots (Vietnamese convention). */
export function groupThousands(vnd: number | string): string {
  const n = typeof vnd === 'number' ? Math.round(vnd) : Number(String(vnd).replace(/\D/g, ''));
  if (!Number.isFinite(n)) return '';
  const digits = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `-${digits}` : digits;
}

/** 1500000 → "1.500.000 VND", the one money format of the whole app. */
export const formatMoney = (vnd: number) => `${groupThousands(vnd)} VND`;

/** A calendar date `YYYY-MM-DD` → "19/11/2026" (no time-zone shift: it is already local). */
export function formatDate(date: string | null | undefined): string {
  if (!date) return '—';
  const [y, m, d] = date.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/** A UTC instant → "19/11/2026 19:00" in Vietnam time. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${dateFmt.format(d)} ${timeFmt.format(d)}`;
}

/** A UTC instant → "19:00" in Vietnam time. */
export const formatTime = (iso: string) => timeFmt.format(new Date(iso));

/** `YYYY-MM-DD` → "Thứ Năm" */
export const weekdayOf = (date: string) => weekdayFmt.format(new Date(`${date}T12:00:00+07:00`));

/** `YYYY-MM` → "11/2026" */
export const formatPeriod = (period: string) => `${period.slice(5, 7)}/${period.slice(0, 4)}`;

/** Today in Vietnam, `YYYY-MM-DD`. */
export const todayVn = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now);

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Whole years between a birth date and today (both Vietnam calendar dates). */
export function ageOn(dob: string, today = todayVn()): number {
  const [by, bm, bd] = dob.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** `YYYY-MM` of the month after `period`. */
export function nextPeriod(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** ISO weekday of a calendar date: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Monday of the week containing `date`. */
export const mondayOf = (date: string) => addDays(date, 1 - isoWeekday(date));

/** The short weekday names of a calendar header: T2 … T7, CN (Vietnamese convention). */
export const WEEKDAY_SHORT: Record<number, string> = {
  1: 'T2',
  2: 'T3',
  3: 'T4',
  4: 'T5',
  5: 'T6',
  6: 'T7',
  7: 'CN',
};

export const WEEKDAY_LABEL: Record<number, string> = {
  1: 'Thứ Hai',
  2: 'Thứ Ba',
  3: 'Thứ Tư',
  4: 'Thứ Năm',
  5: 'Thứ Sáu',
  6: 'Thứ Bảy',
  7: 'Chủ nhật',
};

/** Last day of the month of `date`. */
export function monthEnd(date: string): string {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Titles in front of a name ("Thầy Nguyễn Văn Minh"): not part of the avatar letter. */
const HONORIFICS = new Set([
  'thầy',
  'cô',
  'gs',
  'ts',
  'ths',
  'pgs',
  'gia',
  'sư',
  'anh',
  'chị',
  'bạn',
]);

/**
 * The avatar letter of a Vietnamese name: the first letter of the given name (its last word),
 * so "Thầy Nguyễn Văn Minh" is "M" and "Cô Trần Thị Lan" is "L", never the honorific.
 */
export function initialOf(name: string | null | undefined): string {
  const words = (name ?? '')
    .trim()
    .split(/\s+/)
    .filter((w) => w && !HONORIFICS.has(w.toLocaleLowerCase('vi').replace(/\.$/, '')));
  return (words.pop() ?? name?.trim() ?? '?').slice(0, 1).toLocaleUpperCase('vi') || '?';
}
