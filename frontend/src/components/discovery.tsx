'use client';
/**
 * Discovery for Students and Parents (docs/08 §4.1): the catalog of open Classes, the directory
 * of Tutors verified by the centre (public profile only), favourites, and proposals a Student
 * under 18 sends to their Parents. The primary Parent approves (a learning request goes to the
 * centre) or declines with a reason.
 */
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useFamily } from '@/components/family';
import { AreaList, useLocations } from '@/components/locations';
import {
  ActionButton,
  Badge,
  DateText,
  Empty,
  ErrorBox,
  Field,
  Loaded,
  Money,
  Notice,
  Pager,
  useLoad,
} from '@/components/ui';
import { api, ApiError, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  gradeRange,
  LEARNING_REQUEST_STATUS,
  MODE_LABEL,
  PROPOSAL_STATUS,
  type CatalogItem,
  type DirectoryTutor,
  type Favourites,
  type LearningRequestView,
  type ProposalList,
  type ProposalView,
  type TutorPublicProfile,
  type WeeklySlot,
} from '@/lib/discovery';
import { formatDate, formatDateTime, WEEKDAY_LABEL } from '@/lib/format';
import { FEE_TYPE_LABEL } from '@/lib/labels';
import { CREDENTIAL_LABEL, KIND_LABEL } from '@/lib/tutors';
import type { Page } from '@/lib/types';

/** The catalog and the directory page by 20; at most 50 a page (docs/08 P8). */
const CATALOG_PAGE_SIZE = 20;
const DIRECTORY_PAGE_SIZE = 20;
const PAGE_SIZE_MAX = 50;

const slotText = (s: WeeklySlot) => `${WEEKDAY_LABEL[s.weekday]} ${s.startTime}–${s.endTime}`;

/** These Tutors' directory cards: one call per 50 ids (the directory's page size limit). */
export async function directoryByIds(ids: string[]): Promise<DirectoryTutor[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += PAGE_SIZE_MAX) chunks.push(ids.slice(i, i + PAGE_SIZE_MAX));
  const pages = await Promise.all(
    chunks.map((c) =>
      api.get<Page<DirectoryTutor>>('/tutors/directory', { ids: c.join(','), pageSize: c.length }),
    ),
  );
  return pages.flatMap((p) => p.items);
}

/** Names of Tutors by id, from the directory (one call per 50 ids). */
export function useTutorNames(ids: string[]) {
  const key = [...new Set(ids)].sort().join(',');
  const list = useLoad(() => directoryByIds(key ? key.split(',') : []), [key]);
  return useMemo(
    () => new Map((list.data ?? []).map((t) => [t.tutorId, t.displayName ?? 'Gia sư'])),
    [list.data],
  );
}

/** The viewer's favourites, with add / remove that keep the list in step. */
function useFavourites() {
  const favs = useLoad(() => api.get<Favourites>('/favourites'));
  const [error, setError] = useState('');
  async function toggle(kind: 'classes' | 'tutors', id: string, on: boolean) {
    setError('');
    try {
      const res = on
        ? await api.put<Favourites>(`/favourites/${kind}/${id}`)
        : await api.delete<Favourites>(`/favourites/${kind}/${id}`);
      favs.setData(res.data);
    } catch (err) {
      setError(describeError(err, { 404: 'Lớp hoặc gia sư này không còn nhận học sinh.' }));
    }
  }
  return {
    favs,
    error,
    hasClass: (id: string) => favs.data?.classes.some((c) => c.id === id) ?? false,
    hasTutor: (id: string) => favs.data?.tutorIds.includes(id) ?? false,
    toggle,
  };
}

function FavouriteButton({
  on,
  label,
  onToggle,
}: {
  on: boolean;
  label: string;
  onToggle: (on: boolean) => Promise<unknown>;
}) {
  return (
    <ActionButton variant="secondary" onClick={() => onToggle(!on)} busyLabel="Đang lưu…">
      <span aria-label={on ? `Bỏ yêu thích ${label}` : `Yêu thích ${label}`}>
        {on ? '★ Đã yêu thích' : '☆ Yêu thích'}
      </span>
    </ActionButton>
  );
}

/** "Gửi đề xuất cho phụ huynh": only a Student under 18 who has a primary Parent. */
function ProposeButton({ target }: { target: { classId: string } | { tutorId: string } }) {
  const { current } = useFamily();
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  if (session?.role !== 'STUDENT') return null;
  if (done) return <Notice tone="success">Đã gửi đề xuất cho phụ huynh.</Notice>;
  if (!open)
    return (
      <button type="button" className="btn secondary" onClick={() => setOpen(true)}>
        Gửi đề xuất cho phụ huynh
      </button>
    );
  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()}>
      <Field label="Lời nhắn cho phụ huynh" hint="Không bắt buộc">
        <textarea maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
      </Field>
      <ErrorBox error={error} />
      <div className="row">
        <ActionButton
          type="submit"
          busyLabel="Đang gửi…"
          onClick={async () => {
            setError('');
            try {
              await api.post('/proposals', {
                studentId: current.id,
                ...target,
                ...(message.trim() && { message: message.trim() }),
              });
              setDone(true);
            } catch (err) {
              const code = (err instanceof ApiError && (err.body as { code?: string })?.code) || '';
              setError(
                code === 'NOT_A_MINOR'
                  ? 'Từ 18 tuổi, em tự gửi yêu cầu học cho trung tâm, không cần đề xuất cho phụ huynh.'
                  : code === 'GUARDIAN_REQUIRED'
                    ? 'Em chưa liên kết phụ huynh chính. Vào trang Gia đình để mời phụ huynh trước.'
                    : describeError(err, { 409: 'Đề xuất này đang chờ phụ huynh duyệt.' }),
              );
            }
          }}
        >
          Gửi đề xuất
        </ActionButton>
        <button type="button" className="btn secondary" onClick={() => setOpen(false)}>
          Hủy
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- catalog

interface CatalogFilters {
  subject: string;
  grade: string;
  mode: string;
  provinceCode: string;
  weekday: string;
  from: string;
  to: string;
  feeMax: string;
}
const NO_FILTERS: CatalogFilters = {
  subject: '',
  grade: '',
  mode: '',
  provinceCode: '',
  weekday: '',
  from: '',
  to: '',
  feeMax: '',
};

function ClassCard({
  c,
  tutorName,
  favourite,
  onFavourite,
}: {
  c: CatalogItem;
  tutorName: string | undefined;
  favourite: boolean;
  onFavourite: (on: boolean) => Promise<unknown>;
}) {
  const { base } = useFamily();
  const { label } = useLocations(
    c.provinceCode !== null
      ? [{ kind: 'LOCAL', provinceCode: c.provinceCode, wardCode: c.wardCode }]
      : [],
  );
  return (
    <article className="card stack" aria-label={c.name}>
      <div className="row between">
        <h3 style={{ margin: 0 }}>{c.name}</h3>
        {!c.available && <Badge tone="neutral">Ngừng nhận học sinh</Badge>}
      </div>
      <div className="grid">
        <div>
          <div className="hint">Môn, khối</div>
          {c.subject} · {gradeRange(c)}
        </div>
        <div>
          <div className="hint">Hình thức</div>
          {c.mode ? MODE_LABEL[c.mode] : 'Chưa ghi'}
          {c.mode === 'OFFLINE' &&
            c.provinceCode !== null &&
            `: ${label({ kind: 'LOCAL', provinceCode: c.provinceCode, wardCode: c.wardCode })}`}
        </div>
        <div>
          <div className="hint">Học phí niêm yết</div>
          <Money value={c.feeAmount} /> / {c.feeType === 'MONTHLY' ? 'tháng' : 'buổi'} (
          {FEE_TYPE_LABEL[c.feeType]})
        </div>
        <div>
          <div className="hint">Lịch học</div>
          {c.weeklySlots.length ? c.weeklySlots.map(slotText).join('; ') : 'Chưa xếp lịch'}
        </div>
        <div>
          <div className="hint">Gia sư</div>
          <Link href={`${base}/tutors/${c.tutorId}`}>{tutorName ?? 'Xem hồ sơ gia sư'}</Link>
        </div>
        <div>
          <div className="hint">Chỗ trống</div>
          {c.type === 'ONE_ON_ONE' ? 'Lớp 1-1' : `${c.seatsLeft}/${c.maxStudents} chỗ`}
        </div>
      </div>
      {c.description && <p style={{ margin: 0 }}>{c.description}</p>}
      <div className="row">
        <FavouriteButton on={favourite} label={c.name} onToggle={onFavourite} />
        {c.available && <ProposeButton target={{ classId: c.id }} />}
      </div>
    </article>
  );
}

/** Tìm lớp: the catalog with its filters. */
export function CatalogPage() {
  const [draft, setDraft] = useState<CatalogFilters>(NO_FILTERS);
  const [applied, setApplied] = useState<CatalogFilters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const { provinces } = useLocations();
  const fav = useFavourites();
  const catalog = useLoad(
    () =>
      api.get<Page<CatalogItem>>('/classes/catalog', {
        subject: applied.subject.trim(),
        grade: applied.grade,
        mode: applied.mode,
        provinceCode: applied.mode === 'ONLINE' ? '' : applied.provinceCode,
        weekday: applied.weekday,
        from: applied.from,
        to: applied.to,
        feeMax: applied.feeMax,
        page,
        pageSize: CATALOG_PAGE_SIZE,
      }),
    [applied, page],
  );
  const names = useTutorNames((catalog.data?.items ?? []).map((c) => c.tutorId));
  // New filters start again from the first page.
  const apply = (f: CatalogFilters) => {
    setApplied(f);
    setPage(1);
  };
  const set = (k: keyof CatalogFilters) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [k]: e.target.value }));

  return (
    <>
      <h1>Tìm lớp</h1>
      <p className="hint">
        Các lớp đang tuyển sinh của gia sư đã được trung tâm xác minh, còn chỗ trống.
      </p>
      <form
        className="card stack"
        aria-label="Bộ lọc lớp"
        onSubmit={(e) => {
          e.preventDefault();
          apply(draft);
        }}
      >
        <div className="grid">
          <Field label="Môn học">
            <input value={draft.subject} onChange={set('subject')} placeholder="Toán, Tiếng Anh…" />
          </Field>
          <Field label="Khối lớp">
            <select value={draft.grade} onChange={set('grade')}>
              <option value="">Tất cả</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
                <option key={g} value={g}>
                  Lớp {g}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Hình thức">
            <select value={draft.mode} onChange={set('mode')}>
              <option value="">Tất cả</option>
              <option value="OFFLINE">{MODE_LABEL.OFFLINE}</option>
              <option value="ONLINE">{MODE_LABEL.ONLINE}</option>
            </select>
          </Field>
          {draft.mode !== 'ONLINE' && (
            <Field label="Tỉnh / thành phố">
              <select value={draft.provinceCode} onChange={set('provinceCode')}>
                <option value="">Tất cả</option>
                {provinces.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Thứ">
            <select value={draft.weekday} onChange={set('weekday')}>
              <option value="">Tất cả</option>
              {Object.entries(WEEKDAY_LABEL).map(([d, l]) => (
                <option key={d} value={d}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Bắt đầu từ">
            <input type="time" value={draft.from} onChange={set('from')} />
          </Field>
          <Field label="Kết thúc trước">
            <input type="time" value={draft.to} onChange={set('to')} />
          </Field>
          <Field label="Học phí tối đa (VND)">
            <input
              type="number"
              min={0}
              step={10000}
              value={draft.feeMax}
              onChange={set('feeMax')}
            />
          </Field>
        </div>
        <div className="row">
          <button type="submit" className="btn primary">
            Tìm lớp
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setDraft(NO_FILTERS);
              apply(NO_FILTERS);
            }}
          >
            Xóa bộ lọc
          </button>
        </div>
      </form>
      <ErrorBox error={fav.error} />
      <Loaded state={catalog}>
        {({ items, total, pageSize }) =>
          items.length === 0 ? (
            <Empty>Không có lớp nào khớp bộ lọc. Hãy thử bỏ bớt điều kiện.</Empty>
          ) : (
            <div className="stack" style={{ marginTop: '1rem' }}>
              <p className="hint">{total} lớp phù hợp</p>
              {items.map((c) => (
                <ClassCard
                  key={c.id}
                  c={c}
                  tutorName={names.get(c.tutorId)}
                  favourite={fav.hasClass(c.id)}
                  onFavourite={(on) => fav.toggle('classes', c.id, on)}
                />
              ))}
              <Pager
                total={total}
                page={page}
                pageSize={pageSize}
                unit="lớp"
                label="Trang danh mục lớp"
                onPage={setPage}
              />
            </div>
          )
        }
      </Loaded>
    </>
  );
}

// ---------------------------------------------------------------- directory

function TutorCard({ t }: { t: DirectoryTutor }) {
  const { base } = useFamily();
  return (
    <article className="card stack" aria-label={t.displayName ?? 'Gia sư'}>
      <div className="row between">
        <h3 style={{ margin: 0 }}>
          <Link href={`${base}/tutors/${t.tutorId}`}>{t.displayName ?? 'Gia sư'}</Link>
        </h3>
        <Badge tone="green">Đã xác minh bởi Trung tâm</Badge>
      </div>
      <div className="grid">
        <div>
          <div className="hint">Gia sư</div>
          {t.kind ? KIND_LABEL[t.kind] : '—'}
          {t.school && ` · ${t.school}`}
        </div>
        <div>
          <div className="hint">Môn dạy</div>
          {t.subjects.map((s) => `${s.subject} (${gradeRange(s)})`).join('; ') || '—'}
        </div>
        <div>
          <div className="hint">Khu vực</div>
          <AreaList areas={t.areas} />
        </div>
        <div>
          <div className="hint">Đã dạy</div>
          {t.stats.sessionsTaught} buổi · {t.stats.studentsTaught} học sinh
        </div>
      </div>
    </article>
  );
}

/** Danh bạ gia sư: Tutors verified by the centre. */
export function DirectoryPage() {
  const [draft, setDraft] = useState({ subject: '', grade: '', provinceCode: '', online: false });
  const [applied, setApplied] = useState(draft);
  const [page, setPage] = useState(1);
  const { provinces } = useLocations();
  const list = useLoad(
    () =>
      api.get<Page<DirectoryTutor>>('/tutors/directory', {
        subject: applied.subject.trim(),
        grade: applied.grade,
        provinceCode: applied.provinceCode,
        online: applied.online ? 'true' : undefined,
        page,
        pageSize: DIRECTORY_PAGE_SIZE,
      }),
    [applied, page],
  );
  return (
    <>
      <h1>Gia sư</h1>
      <p className="hint">
        Hồ sơ công khai của các gia sư đã được trung tâm xác minh. Trung tâm không hiển thị số điện
        thoại hay email của gia sư: hãy gửi yêu cầu học qua trung tâm.
      </p>
      <form
        className="card stack"
        aria-label="Bộ lọc gia sư"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(draft);
          setPage(1);
        }}
      >
        <div className="grid">
          <Field label="Môn học">
            <input
              value={draft.subject}
              onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
            />
          </Field>
          <Field label="Khối lớp">
            <select
              value={draft.grade}
              onChange={(e) => setDraft({ ...draft, grade: e.target.value })}
            >
              <option value="">Tất cả</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
                <option key={g} value={g}>
                  Lớp {g}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tỉnh / thành phố">
            <select
              value={draft.provinceCode}
              onChange={(e) => setDraft({ ...draft, provinceCode: e.target.value })}
            >
              <option value="">Tất cả</option>
              {provinces.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.online}
            onChange={(e) => setDraft({ ...draft, online: e.target.checked })}
          />
          Dạy online
        </label>
        <div>
          <button type="submit" className="btn primary">
            Tìm gia sư
          </button>
        </div>
      </form>
      <Loaded state={list}>
        {({ items, total, pageSize }) =>
          items.length === 0 ? (
            <Empty>Không có gia sư nào khớp bộ lọc.</Empty>
          ) : (
            <div className="stack" style={{ marginTop: '1rem' }}>
              {items.map((t) => (
                <TutorCard key={t.tutorId} t={t} />
              ))}
              <Pager
                total={total}
                page={page}
                pageSize={pageSize}
                unit="gia sư"
                label="Trang danh bạ gia sư"
                onPage={setPage}
              />
            </div>
          )
        }
      </Loaded>
    </>
  );
}

/** One Tutor's public profile, real free slots and open Classes. */
export function TutorProfilePage({ tutorId }: { tutorId: string }) {
  const profile = useLoad(
    () => api.get<TutorPublicProfile>(`/tutors/directory/${tutorId}`),
    [tutorId],
  );
  const classes = useLoad(
    () =>
      api
        .get<Page<CatalogItem>>('/classes/catalog', { tutorId, pageSize: PAGE_SIZE_MAX })
        .then((p) => p.items),
    [tutorId],
  );
  const fav = useFavourites();
  return (
    <Loaded state={profile}>
      {(t) => (
        <>
          <div className="row between">
            <h1>{t.displayName ?? 'Gia sư'}</h1>
            <Badge tone="green">Đã xác minh bởi Trung tâm</Badge>
          </div>
          <ErrorBox error={fav.error} />
          <div className="row">
            <FavouriteButton
              on={fav.hasTutor(t.tutorId)}
              label={t.displayName ?? 'gia sư'}
              onToggle={(on) => fav.toggle('tutors', t.tutorId, on)}
            />
            <ProposeButton target={{ tutorId: t.tutorId }} />
          </div>
          <section className="card" style={{ marginTop: '1rem' }}>
            <div className="grid">
              <div>
                <div className="hint">Gia sư</div>
                {t.kind ? KIND_LABEL[t.kind] : '—'}
              </div>
              <div>
                <div className="hint">Trường</div>
                {t.school ?? '—'}
              </div>
              <div>
                <div className="hint">Khu vực</div>
                <AreaList areas={t.areas} />
              </div>
              <div>
                <div className="hint">Thống kê</div>
                {t.stats.sessionsTaught} buổi đã dạy · {t.stats.studentsTaught} học sinh ·{' '}
                {t.stats.averageRating === null
                  ? 'chưa có đánh giá'
                  : `${t.stats.averageRating.toFixed(1)}/5 (${t.stats.ratingCount} đánh giá)`}
              </div>
            </div>
          </section>

          <section className="card" style={{ marginTop: '1rem' }} aria-label="Môn dạy">
            <h2 style={{ marginTop: 0 }}>Môn dạy đã duyệt</h2>
            <ul>
              {t.subjects.map((s) => (
                <li key={`${s.subject}-${s.gradeFrom}`}>
                  {s.subject}: {gradeRange(s)}
                </li>
              ))}
            </ul>
          </section>

          <section className="card" style={{ marginTop: '1rem' }} aria-label="Chứng chỉ">
            <h2 style={{ marginTop: 0 }}>Bằng cấp, chứng chỉ</h2>
            {t.certificates.length === 0 ? (
              <Empty>Chưa có chứng chỉ công khai.</Empty>
            ) : (
              <ul>
                {t.certificates.map((c, i) => (
                  <li key={i}>
                    {CREDENTIAL_LABEL[c.kind]}: <b>{c.title}</b> ({c.issuer})
                    {c.score && <> · điểm {c.score}</>} <Badge tone="green">{c.verification}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card" style={{ marginTop: '1rem' }} aria-label="Lịch trống">
            <h2 style={{ marginTop: 0 }}>Lịch trống 4 tuần tới</h2>
            <p className="hint">Khung giờ dạy của gia sư, đã trừ các buổi đã xếp.</p>
            {t.freeSlots.length === 0 ? (
              <Empty>Gia sư chưa còn giờ trống trong 4 tuần tới.</Empty>
            ) : (
              <ul>
                {t.freeSlots.map((s) => (
                  <li key={`${s.date}-${s.startTime}`}>
                    {WEEKDAY_LABEL[s.weekday]} {formatDate(s.date)}: {s.startTime}–{s.endTime}
                    {s.timezone !== 'Asia/Ho_Chi_Minh' && ` (${s.timezone})`}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {t.ratings && t.ratings.length > 0 && (
            <section className="card" style={{ marginTop: '1rem' }} aria-label="Đánh giá">
              <h2 style={{ marginTop: 0 }}>Đánh giá của học sinh, phụ huynh</h2>
              <p className="hint">Đã được trung tâm duyệt; không hiện tên người đánh giá.</p>
              <ul>
                {t.ratings.map((r, i) => (
                  <li key={i}>
                    {'★'.repeat(r.score)}
                    {'☆'.repeat(5 - r.score)} · tháng {r.month.slice(5)}/{r.month.slice(0, 4)}
                    {r.comment && <>: “{r.comment}”</>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section style={{ marginTop: '1rem' }} aria-label="Lớp đang tuyển sinh">
            <h2>Lớp đang tuyển sinh</h2>
            <Loaded state={classes}>
              {(items) =>
                items.length === 0 ? (
                  <Empty>Gia sư chưa có lớp nào đang tuyển sinh.</Empty>
                ) : (
                  <div className="stack">
                    {items.map((c) => (
                      <ClassCard
                        key={c.id}
                        c={c}
                        tutorName={t.displayName ?? undefined}
                        favourite={fav.hasClass(c.id)}
                        onFavourite={(on) => fav.toggle('classes', c.id, on)}
                      />
                    ))}
                  </div>
                )
              }
            </Loaded>
          </section>
        </>
      )}
    </Loaded>
  );
}

// ---------------------------------------------------------------- favourites

export function FavouritesPage() {
  const fav = useFavourites();
  const { base } = useFamily();
  const tutors = useLoad(
    () => directoryByIds(fav.favs.data?.tutorIds ?? []),
    [fav.favs.data?.tutorIds.join(',')],
  );
  const names = useTutorNames((fav.favs.data?.classes ?? []).map((c) => c.tutorId));
  return (
    <>
      <h1>Yêu thích</h1>
      <ErrorBox error={fav.error} />
      <Loaded state={fav.favs}>
        {(f) => (
          <>
            <h2>Lớp</h2>
            {f.classes.length === 0 ? (
              <Empty>
                Chưa có lớp yêu thích. <Link href={`${base}/catalog`}>Tìm lớp</Link>
              </Empty>
            ) : (
              <div className="stack">
                {f.classes.map((c) => (
                  <ClassCard
                    key={c.id}
                    c={c}
                    tutorName={names.get(c.tutorId)}
                    favourite
                    onFavourite={(on) => fav.toggle('classes', c.id, on)}
                  />
                ))}
              </div>
            )}
            <h2>Gia sư</h2>
            {f.tutorIds.length === 0 ? (
              <Empty>
                Chưa có gia sư yêu thích. <Link href={`${base}/tutors`}>Xem danh bạ gia sư</Link>
              </Empty>
            ) : (
              <Loaded state={tutors}>
                {(list) => (
                  <div className="stack">
                    {list.map((t) => (
                      <TutorCard key={t.tutorId} t={t} />
                    ))}
                    {list.length < f.tutorIds.length && (
                      <p className="hint">
                        Có gia sư không còn hiển thị trong danh bạ (tạm ngừng nhận học sinh).
                      </p>
                    )}
                  </div>
                )}
              </Loaded>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

// ---------------------------------------------------------------- proposals

function ProposalTarget({ p, tutorNames }: { p: ProposalView; tutorNames: Map<string, string> }) {
  const { base } = useFamily();
  if (p.tutorId)
    return (
      <>
        Gia sư{' '}
        <Link href={`${base}/tutors/${p.tutorId}`}>{tutorNames.get(p.tutorId) ?? 'xem hồ sơ'}</Link>
      </>
    );
  return <>Lớp {p.class ? `${p.class.name} (${p.class.subject})` : 'đã chọn'}</>;
}

function DeclineForm({ onDone, id }: { id: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  if (!open)
    return (
      <button type="button" className="btn secondary" onClick={() => setOpen(true)}>
        Không đồng ý
      </button>
    );
  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()}>
      <Field label="Lý do" hint="Con sẽ thấy lý do này">
        <textarea maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <ErrorBox error={error} />
      <div className="row">
        <ActionButton
          type="submit"
          variant="danger"
          disabled={!reason.trim()}
          onClick={async () => {
            setError('');
            try {
              await api.post(`/proposals/${id}/decline`, { reason: reason.trim() });
              onDone();
            } catch (err) {
              setError(describeError(err));
            }
          }}
        >
          Gửi lý do
        </ActionButton>
        <button type="button" className="btn secondary" onClick={() => setOpen(false)}>
          Hủy
        </button>
      </div>
    </form>
  );
}

/** Parents: the proposals from their child; Students: the ones they sent. */
export function ProposalsPage() {
  const { current } = useFamily();
  const { session } = useAuth();
  const isParent = session?.role === 'PARENT';
  const list = useLoad(
    () => api.get<ProposalList>('/proposals', { studentId: current.id }),
    [current.id],
  );
  const requests = useLoad(
    () => api.get<LearningRequestView[]>('/learning-requests', { studentId: current.id }),
    [current.id],
  );
  const tutorNames = useTutorNames(
    (list.data?.items ?? []).flatMap((p) => (p.tutorId ? [p.tutorId] : [])),
  );
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const reload = () => {
    list.reload();
    requests.reload();
  };

  return (
    <>
      <h1>{isParent ? `Đề xuất của ${current.fullName}` : 'Đề xuất đã gửi phụ huynh'}</h1>
      {message && <Notice tone="success">{message}</Notice>}
      <ErrorBox error={error} />
      <Loaded state={list}>
        {({ canDecide, items }) =>
          items.length === 0 ? (
            <Empty>
              {isParent
                ? 'Con chưa gửi đề xuất nào.'
                : 'Em chưa gửi đề xuất nào. Tìm lớp hoặc gia sư rồi bấm "Gửi đề xuất cho phụ huynh".'}
            </Empty>
          ) : (
            <div className="stack">
              {isParent && !canDecide && (
                <Notice tone="info">Chỉ phụ huynh chính đồng ý hoặc từ chối đề xuất.</Notice>
              )}
              {items.map((p) => (
                <article className="card stack" key={p.id} aria-label="Đề xuất">
                  <div className="row between">
                    <b>
                      <ProposalTarget p={p} tutorNames={tutorNames} />
                    </b>
                    <Badge tone={PROPOSAL_STATUS[p.status][1]}>
                      {PROPOSAL_STATUS[p.status][0]}
                    </Badge>
                  </div>
                  <div className="hint">Gửi lúc {formatDateTime(p.createdAt)}</div>
                  {p.message && <p style={{ margin: 0 }}>“{p.message}”</p>}
                  {p.declineReason && <p style={{ margin: 0 }}>Lý do: {p.declineReason}</p>}
                  {p.status === 'APPROVED' && (
                    <p className="hint" style={{ margin: 0 }}>
                      Đã gửi yêu cầu học cho trung tâm; Giáo vụ sẽ liên hệ.
                    </p>
                  )}
                  {canDecide && p.status === 'PENDING' && (
                    <div className="row">
                      <ActionButton
                        busyLabel="Đang gửi…"
                        onClick={async () => {
                          setError('');
                          try {
                            await api.post(`/proposals/${p.id}/approve`);
                            setMessage('Đã đồng ý. Yêu cầu học đã được gửi cho trung tâm.');
                            reload();
                          } catch (err) {
                            setError(describeError(err));
                          }
                        }}
                      >
                        Đồng ý, gửi yêu cầu học
                      </ActionButton>
                      <DeclineForm
                        id={p.id}
                        onDone={() => {
                          setMessage('Đã gửi lý do cho con.');
                          reload();
                        }}
                      />
                    </div>
                  )}
                </article>
              ))}
            </div>
          )
        }
      </Loaded>
      <h2>Yêu cầu học đã gửi trung tâm</h2>
      <Loaded state={requests}>
        {(rs) =>
          rs.length === 0 ? (
            <Empty>Chưa có yêu cầu học nào.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ngày gửi</th>
                    <th>Nội dung</th>
                    <th>Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {rs.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <DateText value={r.createdAt.slice(0, 10)} />
                      </td>
                      <td>
                        {r.class
                          ? `Lớp ${r.class.name} (${r.class.subject})`
                          : r.tutorId
                            ? `Gia sư ${tutorNames.get(r.tutorId) ?? ''}`.trim()
                            : '—'}
                      </td>
                      <td>{LEARNING_REQUEST_STATUS[r.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loaded>
    </>
  );
}
