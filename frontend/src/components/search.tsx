'use client';
/**
 * Find a Class or a Tutor by need (docs/10 G3–G7, 2.2–2.5): the search form (subject, grade,
 * how and where, price range, free weekly slots) and its results, Classes and Tutors side by side
 * with "Học phí dự kiến" from the centre's listed prices and "Khớp x/y khung giờ".
 *
 * The same screens serve guests (public pages: public fields only, the slots they pick, every
 * write asks them to sign in) and families (filters prefilled from the learner profile, the
 * profile's slots read by the API with `slotsOf`, requests sent to the centre).
 */
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  BadgeCheck,
  BookOpen,
  CalendarClock,
  Clock3,
  GraduationCap,
  Heart,
  LogIn,
  MapPin,
  Monitor,
  Search,
  Send,
  Star,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocations } from '@/components/locations';
import { useFavourites, useTutorNames } from '@/components/discovery';
import {
  ActionButton,
  Dialog,
  EmptyState,
  ErrorBox,
  Field,
  Loaded,
  Pager,
  TabPanel,
  Tabs,
  useLoad,
  useToast,
} from '@/components/ui';
import { api, ApiError, describeError } from '@/lib/api';
import {
  gradeRange,
  MODE_LABEL,
  type CatalogItem,
  type DirectoryTutor,
  type WeeklySlot,
} from '@/lib/discovery';
import { formatDateTime, formatMoney, initialOf, WEEKDAY_LABEL } from '@/lib/format';
import {
  apiQuery,
  DAY_PARTS,
  hasSlots,
  matchTone,
  slotKey,
  toggleSlot,
  type SearchFilters,
} from '@/lib/search';
import { matchText } from '@/lib/timgiasu';
import { KIND_LABEL } from '@/lib/tutors';
import type { Page } from '@/lib/types';

/** Who is searching. */
export type Audience =
  | { kind: 'guest' }
  | {
      kind: 'family';
      /** `/parent` or `/student`. */
      base: string;
      studentId: string;
      studentName: string;
      /** `mine` (a Student) or the child's id (a Parent). */
      slotsOf: string;
      /** Who sends: a Student under 18 proposes to their Parent, the others ask the centre. */
      sender: 'PARENT' | 'ADULT_STUDENT' | 'MINOR_STUDENT';
      /** The learner's grade, sent with a request to a Tutor. */
      grade?: number | null;
    };

/** What a request names: a Class, or a Tutor and the subjects they may be asked for. */
type Target = { classId: string } | { tutorId: string; subjects: string[] };

const PAGE_SIZE = 10;

export const SUBJECTS = [
  'Toán',
  'Ngữ văn',
  'Tiếng Anh',
  'Vật lý',
  'Hóa học',
  'Sinh học',
  'Tin học',
  'Lịch sử',
  'Địa lý',
  'IELTS',
];

const FEE_RANGES: { value: string; label: string }[] = [
  { value: '', label: 'Mọi mức' },
  { value: '-200000', label: 'Dưới 200.000 VND' },
  { value: '200000-300000', label: '200.000–300.000 VND' },
  { value: '300000-500000', label: '300.000–500.000 VND' },
  { value: '500000-', label: 'Từ 500.000 VND' },
];

const feeRangeOf = (f: SearchFilters) =>
  f.feeMin || f.feeMax ? `${f.feeMin}-${f.feeMax}`.replace(/^-$/, '') : '';

const slotText = (s: WeeklySlot) => `${WEEKDAY_LABEL[s.weekday]} ${s.startTime}–${s.endTime}`;

/** A compact weekday label: "T2" … "CN". */
const shortDay = (d: number) => (d === 7 ? 'CN' : `T${d + 1}`);

// ---------------------------------------------------------------- the form

/**
 * The search form. `variant="hero"` is the big card on the landing page; `inline` sits on top
 * of the results.
 */
export function SearchForm({
  value,
  onSearch,
  audience,
  variant = 'inline',
}: {
  value: SearchFilters;
  onSearch: (f: SearchFilters) => void;
  audience: Audience;
  variant?: 'hero' | 'inline';
}) {
  const [f, setF] = useState(value);
  // A new value from outside (a child switched, the URL changed) replaces the draft.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setF(value);
  }
  const { provinces, wards, loadWards } = useLocations();
  const [pickSlots, setPickSlots] = useState(audience.kind === 'guest' && value.slots !== '');
  const set = <K extends keyof SearchFilters>(k: K, v: SearchFilters[K]) =>
    setF((d) => ({ ...d, [k]: v }));
  const province = Number(f.provinceCode) || null;
  useEffect(() => {
    if (province) loadWards(province);
  }, [province, loadWards]);
  const offline = f.mode !== 'ONLINE';
  const slotsShown = audience.kind === 'guest' ? pickSlots : !f.profileSlots;
  const fam = audience.kind === 'family' ? audience : null;

  return (
    <form
      className={`search-card${variant === 'inline' ? ' inline' : ''}`}
      role="search"
      aria-label={fam ? `Tìm gia sư cho ${fam.studentName}` : 'Tìm gia sư, lớp học'}
      onSubmit={(e) => {
        e.preventDefault();
        onSearch({ ...f, sort: hasSlots(f) ? f.sort : '' });
      }}
    >
      <div className="search-grid">
        <Field label="Môn học">
          <input
            value={f.subject}
            list="tgs-subjects"
            placeholder="Toán, Tiếng Anh…"
            onChange={(e) => set('subject', e.target.value)}
          />
        </Field>
        <datalist id="tgs-subjects">
          {SUBJECTS.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <Field label="Khối lớp">
          <select value={f.grade} onChange={(e) => set('grade', e.target.value)}>
            <option value="">Mọi khối</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
              <option key={g} value={g}>
                Lớp {g}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Hình thức">
          <select
            value={f.mode}
            onChange={(e) => set('mode', e.target.value as SearchFilters['mode'])}
          >
            <option value="">Online hoặc tại nhà</option>
            <option value="ONLINE">{MODE_LABEL.ONLINE}</option>
            <option value="OFFLINE">{MODE_LABEL.OFFLINE}</option>
          </select>
        </Field>
        <Field label="Học phí mỗi buổi">
          <select
            value={feeRangeOf(f)}
            onChange={(e) => {
              const [min = '', max = ''] = e.target.value.split('-');
              setF((d) => ({ ...d, feeMin: min, feeMax: max }));
            }}
          >
            {FEE_RANGES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
            {feeRangeOf(f) && !FEE_RANGES.some((r) => r.value === feeRangeOf(f)) && (
              <option value={feeRangeOf(f)}>
                {f.feeMin ? formatMoney(Number(f.feeMin)) : '0'}–
                {f.feeMax ? formatMoney(Number(f.feeMax)) : ''}
              </option>
            )}
          </select>
        </Field>
        {offline && (
          <Field label="Tỉnh / thành phố">
            <select
              value={f.provinceCode}
              onChange={(e) => setF((d) => ({ ...d, provinceCode: e.target.value, wardCode: '' }))}
            >
              <option value="">Mọi nơi</option>
              {provinces.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {offline && province && (
          <Field label="Phường / xã">
            <select value={f.wardCode} onChange={(e) => set('wardCode', e.target.value)}>
              <option value="">Cả tỉnh</option>
              {(wards[province] ?? []).map((w) => (
                <option key={w.code} value={w.code}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>

      <fieldset className="slot-fieldset">
        <legend className="field-label">Lịch rảnh</legend>
        <div className="row">
          {fam ? (
            <>
              <label className="checkbox">
                <input
                  type="radio"
                  name="slot-source"
                  checked={f.profileSlots}
                  onChange={() => setF((d) => ({ ...d, profileSlots: true, sort: 'match' }))}
                />
                Theo hồ sơ học tập của {fam.studentName}
              </label>
              <label className="checkbox">
                <input
                  type="radio"
                  name="slot-source"
                  checked={!f.profileSlots}
                  onChange={() => set('profileSlots', false)}
                />
                Chọn giờ khác
              </label>
            </>
          ) : (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={pickSlots}
                onChange={(e) => {
                  setPickSlots(e.target.checked);
                  setF((d) =>
                    e.target.checked ? { ...d, sort: 'match' } : { ...d, slots: '', sort: '' },
                  );
                }}
              />
              Chọn giờ rảnh để xem lớp, gia sư hợp lịch
            </label>
          )}
          {hasSlots(f) && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={f.sort === 'match'}
                onChange={(e) => set('sort', e.target.checked ? 'match' : '')}
              />
              Hợp lịch nhất lên đầu
            </label>
          )}
        </div>
        {slotsShown && <SlotPicker value={f.slots} onChange={(slots) => set('slots', slots)} />}
      </fieldset>

      <div className="row search-actions">
        <button type="submit" className={`btn primary${variant === 'hero' ? ' large' : ''}`}>
          <Search size={18} aria-hidden="true" />
          Tìm gia sư
        </button>
      </div>
    </form>
  );
}

/** Seven days × morning / afternoon / evening, as toggle buttons. */
function SlotPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const on = new Set(value.split(',').filter(Boolean));
  return (
    <div className="slot-picker" role="group" aria-label="Khung giờ rảnh trong tuần">
      <span aria-hidden="true" />
      {[1, 2, 3, 4, 5, 6, 7].map((d) => (
        <span key={d} className="slot-day" aria-hidden="true">
          {shortDay(d)}
        </span>
      ))}
      {DAY_PARTS.map((p) => (
        <SlotRow key={p.key} part={p} on={on} value={value} onChange={onChange} />
      ))}
    </div>
  );
}

function SlotRow({
  part,
  on,
  value,
  onChange,
}: {
  part: (typeof DAY_PARTS)[number];
  on: Set<string>;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <>
      <span className="slot-part" aria-hidden="true">
        {part.label}
      </span>
      {[1, 2, 3, 4, 5, 6, 7].map((d) => {
        const key = slotKey(d, part);
        return (
          <button
            key={key}
            type="button"
            className="slot-cell"
            aria-pressed={on.has(key)}
            aria-label={`${WEEKDAY_LABEL[d]}, ${part.label.toLowerCase()} ${part.start}–${part.end}`}
            title={`${WEEKDAY_LABEL[d]} ${part.start}–${part.end}`}
            onClick={() => onChange(toggleSlot(value, key))}
          />
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- results

/** Classes and Tutors for the filters, as two tabs with their counts. */
export function SearchResults({
  filters,
  audience,
}: {
  filters: SearchFilters;
  audience: Audience;
}) {
  // No tab chosen yet: Classes, or Tutors when no Class matches but some Tutor does.
  const [chosen, setChosen] = useState<'classes' | 'tutors' | null>(null);
  const [classPage, setClassPage] = useState(1);
  const [tutorPage, setTutorPage] = useState(1);
  const [seen, setSeen] = useState(filters);
  if (seen !== filters) {
    setSeen(filters);
    setChosen(null);
    setClassPage(1);
    setTutorPage(1);
  }
  const slotsOf = audience.kind === 'family' ? audience.slotsOf : undefined;
  const q = apiQuery(filters, slotsOf);
  const key = JSON.stringify(q);
  const classes = useLoad(
    () =>
      api.get<Page<CatalogItem>>('/classes/catalog', {
        ...q,
        // The catalog filters by its own listed fee; there is no lower bound there.
        feeMin: undefined,
        page: classPage,
        pageSize: PAGE_SIZE,
      }),
    [key, classPage],
  );
  const tutors = useLoad(
    () =>
      api.get<Page<DirectoryTutor>>('/tutors/directory', {
        ...q,
        online: filters.mode === 'ONLINE' ? 'true' : undefined,
        page: tutorPage,
        pageSize: PAGE_SIZE,
      }),
    [key, tutorPage],
  );
  const names = useTutorNames((classes.data?.items ?? []).map((c) => c.tutorId));
  const fav = useFavouritesOf(audience);
  const tab =
    chosen ?? (classes.data?.total === 0 && (tutors.data?.total ?? 0) > 0 ? 'tutors' : 'classes');
  const count = (n: number | undefined) => (n === undefined ? '' : ` (${n})`);

  return (
    <section aria-label="Kết quả tìm kiếm" className="results">
      <Tabs
        label="Loại kết quả"
        value={tab}
        onChange={setChosen}
        tabs={[
          {
            key: 'classes',
            label: `Lớp đang tuyển sinh${count(classes.data?.total)}`,
            icon: BookOpen,
          },
          { key: 'tutors', label: `Gia sư${count(tutors.data?.total)}`, icon: GraduationCap },
        ]}
      />
      {fav && <ErrorBox error={fav.error} />}
      {tab === 'classes' ? (
        <TabPanel id="classes">
          <Loaded state={classes}>
            {({ items, total, page, pageSize }) =>
              items.length === 0 ? (
                <EmptyState icon={BookOpen} title="Chưa có lớp nào khớp">
                  Thử bỏ bớt điều kiện (phường, học phí, lịch rảnh) hoặc xem tab Gia sư: trung tâm
                  có thể mở lớp mới theo yêu cầu.
                </EmptyState>
              ) : (
                <>
                  <div className="result-list">
                    {items.map((c) => (
                      <ClassResult
                        key={c.id}
                        c={c}
                        tutorName={names.get(c.tutorId)}
                        audience={audience}
                        favourite={fav?.hasClass(c.id)}
                        onFavourite={fav ? (on) => fav.toggle('classes', c.id, on) : undefined}
                      />
                    ))}
                  </div>
                  <Pager
                    total={total}
                    page={page}
                    pageSize={pageSize}
                    unit="lớp"
                    label="Trang kết quả lớp"
                    onPage={setClassPage}
                  />
                </>
              )
            }
          </Loaded>
        </TabPanel>
      ) : (
        <TabPanel id="tutors">
          <Loaded state={tutors}>
            {({ items, total, page, pageSize }) =>
              items.length === 0 ? (
                <EmptyState icon={GraduationCap} title="Chưa có gia sư nào khớp">
                  Thử bỏ bớt điều kiện, hoặc gửi phiếu yêu cầu để trung tâm tìm gia sư cho bạn.
                </EmptyState>
              ) : (
                <>
                  <div className="result-list">
                    {items.map((t) => (
                      <TutorResult
                        key={t.tutorId}
                        t={t}
                        audience={audience}
                        favourite={fav?.hasTutor(t.tutorId)}
                        onFavourite={fav ? (on) => fav.toggle('tutors', t.tutorId, on) : undefined}
                      />
                    ))}
                  </div>
                  <Pager
                    total={total}
                    page={page}
                    pageSize={pageSize}
                    unit="gia sư"
                    label="Trang kết quả gia sư"
                    onPage={setTutorPage}
                  />
                </>
              )
            }
          </Loaded>
        </TabPanel>
      )}
    </section>
  );
}

/** Favourites belong to an account: a guest never calls /favourites (it would answer 401). */
function useFavouritesOf(audience: Audience) {
  const fav = useFavourites(audience.kind === 'family');
  return audience.kind === 'family' ? fav : null;
}

export function MatchChip({ m }: { m: { matched: number; total: number } | null | undefined }) {
  if (!m || m.total === 0) return null;
  return (
    <span className={`match ${matchTone(m)}`}>
      <CalendarClock size={14} aria-hidden="true" />
      {matchText(m)}
    </span>
  );
}

function FavouriteToggle({
  on,
  label,
  onToggle,
}: {
  on: boolean;
  label: string;
  onToggle: (on: boolean) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={`icon-btn fav${on ? ' on' : ''}`}
      aria-pressed={on}
      aria-label={on ? `Bỏ yêu thích ${label}` : `Yêu thích ${label}`}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await onToggle(!on);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Heart size={20} aria-hidden="true" fill={on ? 'currentColor' : 'none'} />
    </button>
  );
}

export function ClassResult({
  c,
  tutorName,
  audience,
  favourite,
  onFavourite,
}: {
  c: CatalogItem;
  tutorName: string | undefined;
  audience: Audience;
  favourite?: boolean;
  onFavourite?: (on: boolean) => Promise<unknown>;
}) {
  const { label } = useLocations(
    c.provinceCode !== null
      ? [{ kind: 'LOCAL', provinceCode: c.provinceCode, wardCode: c.wardCode }]
      : [],
  );
  const tutorHref =
    audience.kind === 'family' ? `${audience.base}/tutors/${c.tutorId}` : `/tutors/${c.tutorId}`;
  return (
    <article className="result-card" aria-label={c.name}>
      <div className="result-head">
        <div>
          <h3>{c.name}</h3>
          <div className="meta">
            <span>
              <BookOpen size={14} aria-hidden="true" />
              {c.subject} · {gradeRange(c)}
            </span>
            <span>
              {c.mode === 'ONLINE' ? (
                <Monitor size={14} aria-hidden="true" />
              ) : (
                <MapPin size={14} aria-hidden="true" />
              )}
              {c.mode ? MODE_LABEL[c.mode] : 'Hình thức chưa ghi'}
              {c.mode === 'OFFLINE' &&
                c.provinceCode !== null &&
                `: ${label({ kind: 'LOCAL', provinceCode: c.provinceCode, wardCode: c.wardCode })}`}
            </span>
            <span>
              <Users size={14} aria-hidden="true" />
              {c.type === 'ONE_ON_ONE' ? 'Lớp 1-1' : `Còn ${c.seatsLeft}/${c.maxStudents} chỗ`}
            </span>
          </div>
        </div>
        <div className="price">
          <span className="hint">Học phí lớp</span>
          <span className="fee">{formatMoney(c.feeAmount)}</span>
          <span className="hint">/{c.feeType === 'MONTHLY' ? 'tháng' : 'buổi'}</span>
        </div>
      </div>
      <div className="row">
        <MatchChip m={c.slotMatch} />
        {!c.slotMatch && c.nextSessionAt && (
          <span className="badge">Buổi tới: {formatDateTime(c.nextSessionAt)}</span>
        )}
      </div>
      <div className="meta">
        <span>
          <Clock3 size={14} aria-hidden="true" />
          {c.weeklySlots.length ? c.weeklySlots.map(slotText).join('; ') : 'Chưa xếp lịch'}
        </span>
        <span>
          <GraduationCap size={14} aria-hidden="true" />
          <Link href={tutorHref}>{tutorName ?? 'Xem hồ sơ gia sư'}</Link>
        </span>
      </div>
      {c.description && <p className="clamp">{c.description}</p>}
      <div className="row result-actions">
        {onFavourite && <FavouriteToggle on={!!favourite} label={c.name} onToggle={onFavourite} />}
        {c.available && (
          <RequestAction audience={audience} target={{ classId: c.id }} name={c.name} />
        )}
      </div>
    </article>
  );
}

function TutorResult({
  t,
  audience,
  favourite,
  onFavourite,
}: {
  t: DirectoryTutor;
  audience: Audience;
  favourite?: boolean;
  onFavourite?: (on: boolean) => Promise<unknown>;
}) {
  const name = t.displayName ?? 'Gia sư';
  const href =
    audience.kind === 'family' ? `${audience.base}/tutors/${t.tutorId}` : `/tutors/${t.tutorId}`;
  const { label } = useLocations(t.areas);
  return (
    <article className="result-card" aria-label={name}>
      <div className="result-head">
        <div className="tutor-id">
          <span className="avatar big" aria-hidden="true">
            {initialOf(name)}
          </span>
          <div>
            <h3>
              <Link href={href}>{name}</Link>
            </h3>
            <div className="meta">
              <span>
                <BadgeCheck size={14} aria-hidden="true" />
                Đã xác minh bởi Trung tâm
              </span>
              <span>
                {t.kind ? KIND_LABEL[t.kind] : 'Gia sư'}
                {t.school && ` · ${t.school}`}
              </span>
            </div>
          </div>
        </div>
        <div className="price">
          {t.estimatedFeeFrom ? (
            <>
              <span className="hint">Học phí dự kiến từ</span>
              <span className="fee">{formatMoney(t.estimatedFeeFrom)}</span>
              <span className="hint">/buổi</span>
            </>
          ) : (
            <span className="hint">Học phí theo bảng giá trung tâm</span>
          )}
        </div>
      </div>
      <div className="row">
        <MatchChip m={t.slotMatch} />
        {t.stats.averageRating !== null && (
          <span className="badge star">
            <Star size={12} aria-hidden="true" fill="currentColor" />
            {t.stats.averageRating.toFixed(1)} ({t.stats.ratingCount})
          </span>
        )}
        <span className="badge">{t.stats.sessionsTaught} buổi đã dạy</span>
      </div>
      <div className="subject-chips" aria-label="Môn dạy">
        {t.subjects.map((s) => (
          <span key={`${s.subject}-${s.gradeFrom}-${s.gradeTo}`} className="subject-chip">
            {s.subject} · {gradeRange(s)}
            {s.estimatedFee && <b>{formatMoney(s.estimatedFee.amount)}</b>}
          </span>
        ))}
      </div>
      <div className="meta">
        <span>
          <MapPin size={14} aria-hidden="true" />
          {t.areas.map(label).join('; ') || 'Chưa ghi khu vực'}
        </span>
      </div>
      <div className="row result-actions">
        {onFavourite && <FavouriteToggle on={!!favourite} label={name} onToggle={onFavourite} />}
        <Link className="btn secondary" href={href}>
          Xem hồ sơ
        </Link>
        <RequestAction
          audience={audience}
          target={{ tutorId: t.tutorId, subjects: [...new Set(t.subjects.map((x) => x.subject))] }}
          name={name}
        />
      </div>
    </article>
  );
}

// ---------------------------------------------------------------- writes

/** The current page, to come back to after signing in. */
function useHere() {
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.toString();
  return `${pathname}${q ? `?${q}` : ''}`;
}

/**
 * "Đăng ký học" (a Class) / "Gửi yêu cầu" (a Tutor). Guests are asked to sign in; a Parent or
 * an adult Student sends a learning request to the centre; a Student under 18 proposes it to
 * their Parent (docs/08 §4.1–4.2).
 */
export function RequestAction({
  audience,
  target,
  name,
}: {
  audience: Audience;
  target: Target;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  const label = 'classId' in target ? 'Đăng ký học' : 'Gửi yêu cầu';
  return (
    <>
      <button type="button" className="btn primary" onClick={() => setOpen(true)}>
        {audience.kind === 'family' && audience.sender === 'MINOR_STUDENT' ? (
          <>
            <Send size={16} aria-hidden="true" />
            Gửi cho phụ huynh
          </>
        ) : (
          label
        )}
      </button>
      {open &&
        (audience.kind === 'guest' ? (
          <SignInPrompt action={label} name={name} onClose={() => setOpen(false)} />
        ) : (
          <SendRequestDialog
            audience={audience}
            target={target}
            name={name}
            label={label}
            onClose={() => setOpen(false)}
          />
        ))}
    </>
  );
}

/** Guests sign in only when they act (docs/10 G7). */
export function SignInPrompt({
  action,
  name,
  onClose,
}: {
  action: string;
  name: string;
  onClose: () => void;
}) {
  const here = encodeURIComponent(useHere());
  return (
    <Dialog title={`Đăng nhập để ${action.toLowerCase()}`} onClose={onClose}>
      <p>
        Bạn đang xem <b>{name}</b>. Đăng nhập (hoặc tạo tài khoản phụ huynh, học sinh) để trung tâm
        nhận yêu cầu và xếp lớp cho con. Bạn sẽ quay lại đúng trang này.
      </p>
      <div className="row end" style={{ marginTop: 'var(--s-4)' }}>
        <button type="button" className="btn secondary" onClick={onClose}>
          Để sau
        </button>
        <Link className="btn secondary" href={`/register?next=${here}`}>
          Tạo tài khoản
        </Link>
        <Link className="btn primary" href={`/login?next=${here}`}>
          <LogIn size={16} aria-hidden="true" />
          Đăng nhập
        </Link>
      </div>
    </Dialog>
  );
}

const codeOf = (err: unknown) =>
  (err instanceof ApiError && (err.body as { code?: string } | null)?.code) || '';

function SendRequestDialog({
  audience,
  target,
  name,
  label,
  onClose,
}: {
  audience: Extract<Audience, { kind: 'family' }>;
  target: Target;
  name: string;
  label: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [message, setMessage] = useState('');
  const subjects = 'tutorId' in target ? target.subjects : [];
  const [subject, setSubject] = useState(subjects[0] ?? '');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const named = 'classId' in target ? { classId: target.classId } : { tutorId: target.tutorId };
  const minor = audience.sender === 'MINOR_STUDENT';
  const title = minor ? 'Gửi cho phụ huynh duyệt' : `${label}: ${name}`;

  async function send() {
    setError('');
    try {
      if (minor) {
        await api.post('/proposals', {
          studentId: audience.studentId,
          ...named,
          ...(message.trim() && { message: message.trim() }),
        });
        toast('Đã gửi đề xuất cho phụ huynh.');
      } else {
        await api.post('/learning-requests', {
          studentId: audience.studentId,
          ...named,
          // A request to a Tutor says which subject (docs/08 §4.2); a Class already does.
          ...('tutorId' in named && { subject, ...(audience.grade && { grade: audience.grade }) }),
          ...(message.trim() && { note: message.trim() }),
        });
        toast('Đã gửi yêu cầu học cho trung tâm.');
      }
      setDone(true);
    } catch (err) {
      const code = codeOf(err);
      setError(
        code === 'GUARDIAN_REQUIRED'
          ? 'Em chưa liên kết phụ huynh chính. Vào trang Gia đình để mời phụ huynh trước.'
          : code === 'NOT_A_MINOR'
            ? 'Từ 18 tuổi, em tự gửi yêu cầu học cho trung tâm.'
            : code === 'ASK_A_PARENT'
              ? 'Học sinh dưới 18 tuổi cần phụ huynh chính gửi yêu cầu.'
              : describeError(err, {
                  403: 'Chỉ phụ huynh chính gửi được yêu cầu học cho con.',
                  409: minor
                    ? 'Đề xuất này đang chờ phụ huynh duyệt.'
                    : 'Con đã có một yêu cầu đang mở cho môn này: trung tâm đang xử lý.',
                }),
      );
    }
  }

  return (
    <Dialog title={title} onClose={onClose}>
      {done ? (
        <>
          <p>
            {minor
              ? `Phụ huynh của ${audience.studentName} sẽ thấy đề xuất "${name}" và quyết định gửi cho trung tâm.`
              : `Trung tâm đã nhận yêu cầu cho ${audience.studentName}. Giáo vụ sẽ liên hệ, xếp buổi học thử nếu cần; học phí đóng cho trung tâm.`}
          </p>
          <div className="row end" style={{ marginTop: 'var(--s-4)' }}>
            <Link
              className="btn secondary"
              href={`${audience.base}/${minor ? 'proposals' : 'requests'}`}
            >
              {minor ? 'Xem đề xuất' : 'Xem yêu cầu học'}
            </Link>
            <button type="button" className="btn primary" onClick={onClose}>
              Xong
            </button>
          </div>
        </>
      ) : (
        <form className="stack" onSubmit={(e) => e.preventDefault()}>
          <p>
            {minor
              ? `Em gửi "${name}" cho phụ huynh duyệt; phụ huynh chính sẽ gửi yêu cầu cho trung tâm.`
              : `Gửi yêu cầu cho trung tâm để ${audience.studentName} học "${name}". Mọi liên hệ và học phí đều qua trung tâm.`}
          </p>
          {!minor && subjects.length > 0 && (
            <Field label="Môn muốn học">
              <select value={subject} onChange={(e) => setSubject(e.target.value)}>
                {subjects.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field
            label={minor ? 'Lời nhắn cho phụ huynh' : 'Ghi chú cho trung tâm'}
            hint="Không bắt buộc"
          >
            <textarea
              maxLength={500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </Field>
          <ErrorBox error={error} />
          <div className="row end">
            <button type="button" className="btn secondary" onClick={onClose}>
              Hủy
            </button>
            <ActionButton type="submit" busyLabel="Đang gửi…" onClick={send}>
              {minor ? 'Gửi đề xuất' : 'Gửi yêu cầu'}
            </ActionButton>
          </div>
        </form>
      )}
    </Dialog>
  );
}
