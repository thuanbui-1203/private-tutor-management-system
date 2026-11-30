/**
 * The search for a Class or a Tutor by need (docs/10 G3–G7): subject, grade, how and where to
 * learn, price range and free weekly slots. Shared by the public pages (guests) and the family
 * screens (filters prefilled from the learner profile, slots read by the API with `slotsOf`).
 */
import type { LearningProfileView } from './family';

export interface SearchFilters {
  subject: string;
  grade: string;
  /** '' = both. */
  mode: '' | 'ONLINE' | 'OFFLINE';
  provinceCode: string;
  wardCode: string;
  feeMin: string;
  feeMax: string;
  /** Picked free slots, `1@18:00-21:00,3@18:00-21:00` (guests, or "Chọn giờ khác"). */
  slots: string;
  /** Use the free slots of the learner profile (`slotsOf`), signed-in families only. */
  profileSlots: boolean;
  /** 'match' = "Hợp lịch nhất" first (needs slots). */
  sort: '' | 'match';
}

export const NO_SEARCH: SearchFilters = {
  subject: '',
  grade: '',
  mode: '',
  provinceCode: '',
  wardCode: '',
  feeMin: '',
  feeMax: '',
  slots: '',
  profileSlots: false,
  sort: '',
};

const KEYS = [
  'subject',
  'grade',
  'mode',
  'provinceCode',
  'wardCode',
  'feeMin',
  'feeMax',
  'slots',
  'sort',
] as const;

/** Filters → the page's own query string (`/search?subject=Toán&grade=9`). */
export function toQueryString(f: SearchFilters): string {
  const q = new URLSearchParams();
  for (const k of KEYS) if (f[k]) q.set(k, f[k]);
  if (f.profileSlots) q.set('profile', '1');
  return q.toString();
}

export function fromQuery(q: URLSearchParams): SearchFilters {
  const f: SearchFilters = { ...NO_SEARCH };
  for (const k of KEYS) {
    const v = q.get(k);
    if (v) (f as unknown as Record<string, string>)[k] = v;
  }
  if (f.mode !== 'ONLINE' && f.mode !== 'OFFLINE') f.mode = '';
  if (f.sort !== 'match') f.sort = '';
  f.profileSlots = q.get('profile') === '1';
  return f;
}

/** Whether the search sends free slots (so "Khớp x/y" and "Hợp lịch nhất" mean something). */
export const hasSlots = (f: SearchFilters) => f.profileSlots || f.slots !== '';

/**
 * The API query of the catalog / directory. `slotsOf` is `mine` (a Student) or the child's id
 * (a Parent); guests never send it (the API answers 401).
 */
export function apiQuery(f: SearchFilters, slotsOf?: string) {
  const offline = f.mode !== 'ONLINE';
  const slots = f.profileSlots && slotsOf ? { slotsOf } : f.slots ? { slots: f.slots } : {};
  return {
    subject: f.subject.trim() || undefined,
    grade: f.grade || undefined,
    mode: f.mode || undefined,
    provinceCode: offline ? f.provinceCode || undefined : undefined,
    wardCode: offline && f.provinceCode ? f.wardCode || undefined : undefined,
    feeMin: f.feeMin || undefined,
    feeMax: f.feeMax || undefined,
    ...slots,
    sort: f.sort === 'match' && ('slotsOf' in slots || 'slots' in slots) ? 'match' : undefined,
  };
}

/** The time-of-day blocks of the slot picker. */
export const DAY_PARTS = [
  { key: 'M', label: 'Sáng', start: '08:00', end: '11:30' },
  { key: 'A', label: 'Chiều', start: '14:00', end: '17:30' },
  { key: 'E', label: 'Tối', start: '18:00', end: '21:30' },
] as const;

export const slotKey = (weekday: number, part: (typeof DAY_PARTS)[number]) =>
  `${weekday}@${part.start}-${part.end}`;

/** Toggles one block in a `slots` string. */
export function toggleSlot(slots: string, key: string): string {
  const set = new Set(slots.split(',').filter(Boolean));
  if (set.has(key)) set.delete(key);
  else set.add(key);
  return [...set].sort().join(',');
}

/**
 * Filters from a learner profile (docs/10 §3): the grade, the subject they need most help with,
 * how and where they learn, and their free slots.
 */
export function filtersFromProfile(p: LearningProfileView | null | undefined): SearchFilters {
  if (!p) return { ...NO_SEARCH };
  const order = { WEAK: 0, AVERAGE: 1, GOOD: 2, EXCELLENT: 3 } as const;
  const need = [...p.subjectLevels].sort((a, b) => order[a.level] - order[b.level])[0];
  const area = p.area?.kind === 'VN' ? p.area : null;
  const slots = p.freeSlots.length > 0;
  return {
    ...NO_SEARCH,
    subject: need?.subject ?? '',
    grade: p.grade ? String(p.grade) : '',
    mode: p.mode === 'ONLINE' ? 'ONLINE' : p.mode === 'OFFLINE' ? 'OFFLINE' : '',
    provinceCode: area ? String(area.provinceCode) : '',
    wardCode: area?.wardCode ? String(area.wardCode) : '',
    profileSlots: slots,
    sort: slots ? 'match' : '',
  };
}

/** "Khớp 2/3 khung giờ" tone: all, some, none. */
export const matchTone = (m: { matched: number; total: number }) =>
  m.total > 0 && m.matched === m.total ? 'full' : m.matched === 0 ? 'none' : '';
