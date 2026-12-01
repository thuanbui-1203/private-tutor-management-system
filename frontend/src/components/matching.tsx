'use client';
/**
 * Learning requests and matching (docs/08 §4.2, C3): the family's request form and tracker, the
 * centre's matching queue (Staff, Admin), and the trial assessment of a proposed Tutor. A trial
 * is free for the family; the Tutor's pay for it is shown only to that Tutor and the centre.
 */
import { formatPhone } from '@/components/contact-fields';
import { ListToolbar, SearchBox, useDebounced } from '@/components/search-box';
import { CurrencyInput } from '@/components/currency-input';
import { RANK_LABEL, RANK_RATE_PER_HOUR } from '@/lib/tutors';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useTutorNames } from '@/components/discovery';
import { useFamily } from '@/components/family';
import { useLocations } from '@/components/locations';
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
  useLoad,
} from '@/components/ui';
import { api, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  LEARNING_MODE_LABEL,
  LEARNING_REQUEST_STATUS,
  MATCH_STATUS,
  type DirectoryTutor,
  type LearningMode,
  type LearningRequestStatus,
  type LearningRequestView,
  type MatchView,
  type TutorRequestView,
  type WeeklySlot,
} from '@/lib/discovery';
import type { PlacementSurveyView } from '@/lib/family';
import { addDays, ageOn, formatDateTime, todayVn, WEEKDAY_LABEL } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/labels';
import type { ClassView, Page, SessionView } from '@/lib/types';

const slotText = (s: WeeklySlot) => `${WEEKDAY_LABEL[s.weekday]} ${s.startTime}–${s.endTime}`;
const STATUS_TONE: Record<LearningRequestStatus, string> = {
  SUBMITTED: 'amber',
  MATCHING: 'amber',
  PROPOSED: 'amber',
  TRIAL_SCHEDULED: 'blue',
  TRIAL_DONE: 'blue',
  ENROLLED: 'green',
  CANCELLED: 'red',
};
const RequestBadge = ({ status }: { status: LearningRequestStatus }) => (
  <Badge tone={STATUS_TONE[status]}>{LEARNING_REQUEST_STATUS[status]}</Badge>
);
const chosenOf = (r: { matches: MatchView[] }) => r.matches.find((m) => m.status === 'CHOSEN');

/** What the request asks for, in one line. */
function needText(r: { subject: string | null; grade: number | null; mode: LearningMode | null }) {
  return [
    r.subject,
    r.grade ? `lớp ${r.grade}` : null,
    r.mode ? LEARNING_MODE_LABEL[r.mode].toLowerCase() : null,
  ]
    .filter(Boolean)
    .join(', ');
}

/** The status history: who did what, when (actor roles only for the family). */
function Steps({ steps }: { steps: LearningRequestView['steps'] }) {
  return (
    <ol className="stack" aria-label="Các bước" style={{ margin: 0, paddingLeft: '1.2rem' }}>
      {steps.map((s, i) => (
        <li key={i}>
          {formatDateTime(s.at)}: {LEARNING_REQUEST_STATUS[s.to]}
          {s.from === s.to && s.note ? ' (gia đình chọn gia sư)' : ''} ·{' '}
          {ROLE_LABEL[s.actorRole as keyof typeof ROLE_LABEL] ?? s.actorRole}
          {s.note && s.from !== s.to ? `: ${s.note}` : ''}
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------- family: form

interface SlotDraft {
  weekday: string;
  startTime: string;
  endTime: string;
}

/** The request form (scenario 2) with a short placement survey sent alongside. */
export function RequestFormPage() {
  const { current, base } = useFamily();
  const { session } = useAuth();
  const router = useRouter();
  const places = useLocations();
  const isStudent = session?.role === 'STUDENT';
  const [form, setForm] = useState({
    subject: '',
    grade: '',
    goal: '',
    mode: '',
    provinceCode: '',
    wardCode: '',
    tutorWishes: '',
    budget: '',
    note: '',
    selfLevel: '',
    lastScore: '',
    weakAreas: '',
  });
  const [slots, setSlots] = useState<SlotDraft[]>([
    { weekday: '', startTime: '18:00', endTime: '19:30' },
  ]);
  const [error, setError] = useState('');
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  if (isStudent && ageOn(current.dob) < 18) {
    return (
      <>
        <h1>Gửi yêu cầu học</h1>
        <Notice tone="info">
          Học sinh dưới 18 tuổi gửi lớp hoặc gia sư mình thích cho phụ huynh ở mục{' '}
          <Link href={`${base}/proposals`}>Đề xuất</Link>; phụ huynh chính sẽ gửi yêu cầu cho trung
          tâm.
        </Notice>
      </>
    );
  }

  async function submit() {
    setError('');
    const num = (v: string) => (v ? Number(v) : undefined);
    const offline = form.mode !== 'ONLINE';
    try {
      const { data } = await api.post<LearningRequestView>('/learning-requests', {
        studentId: current.id,
        subject: form.subject.trim(),
        grade: num(form.grade),
        goal: form.goal.trim() || undefined,
        mode: form.mode || undefined,
        provinceCode: offline ? num(form.provinceCode) : undefined,
        wardCode: offline ? num(form.wardCode) : undefined,
        preferredSlots: slots
          .filter((s) => s.weekday)
          .map((s) => ({ weekday: Number(s.weekday), startTime: s.startTime, endTime: s.endTime })),
        tutorWishes: form.tutorWishes.trim() || undefined,
        budget: num(form.budget),
        note: form.note.trim() || undefined,
      });
      if (form.selfLevel) {
        await api.post(`/students/${current.id}/placement-surveys`, {
          subject: form.subject.trim(),
          selfLevel: Number(form.selfLevel),
          lastScore: form.lastScore.trim() || undefined,
          weakAreas: form.weakAreas.trim() || undefined,
          goal: form.goal.trim() || undefined,
          learningRequestId: data.id,
        });
      }
      router.push(`${base}/requests?sent=1`);
    } catch (err) {
      setError(
        describeError(err, {
          403: 'Chỉ phụ huynh chính gửi yêu cầu học cho trung tâm.',
          409: 'Học sinh đã có một yêu cầu đang xử lý cho môn này.',
        }),
      );
    }
  }

  return (
    <>
      <h1>Gửi yêu cầu học cho {current.fullName}</h1>
      <p className="muted">
        Giáo vụ của trung tâm sẽ chọn 1–3 gia sư phù hợp để gia đình chọn, rồi xếp tối đa 2 buổi học
        thử miễn phí.
      </p>
      <ErrorBox error={error} />
      <form
        className="card stack"
        aria-label="Phiếu yêu cầu học"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <div className="grid">
          <Field label="Môn học">
            <input value={form.subject} onChange={set('subject')} maxLength={50} required />
          </Field>
          <Field label="Khối lớp">
            <select value={form.grade} onChange={set('grade')}>
              <option value="">—</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
                <option key={g} value={g}>
                  Lớp {g}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Hình thức">
            <select value={form.mode} onChange={set('mode')}>
              <option value="">Không yêu cầu</option>
              {(Object.keys(LEARNING_MODE_LABEL) as LearningMode[]).map((m) => (
                <option key={m} value={m}>
                  {LEARNING_MODE_LABEL[m]}
                </option>
              ))}
            </select>
          </Field>
          {form.mode !== 'ONLINE' && (
            <>
              <Field label="Tỉnh / thành phố">
                <select
                  value={form.provinceCode}
                  onChange={(e) => {
                    set('provinceCode')(e);
                    setForm((f) => ({ ...f, wardCode: '' }));
                    if (e.target.value) places.loadWards(Number(e.target.value));
                  }}
                >
                  <option value="">—</option>
                  {places.provinces.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Phường / xã">
                <select
                  value={form.wardCode}
                  onChange={set('wardCode')}
                  disabled={!form.provinceCode}
                >
                  <option value="">—</option>
                  {(places.wards[Number(form.provinceCode)] ?? []).map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
        </div>
        <Field label="Mục tiêu">
          <textarea value={form.goal} onChange={set('goal')} maxLength={1000} rows={2} />
        </Field>
        <fieldset className="stack">
          <legend>Lịch mong muốn</legend>
          {slots.map((s, i) => (
            <div className="row" key={i}>
              <Field label={`Thứ (khung ${i + 1})`}>
                <select
                  value={s.weekday}
                  onChange={(e) =>
                    setSlots((all) =>
                      all.map((x, j) => (j === i ? { ...x, weekday: e.target.value } : x)),
                    )
                  }
                >
                  <option value="">—</option>
                  {Object.entries(WEEKDAY_LABEL).map(([n, label]) => (
                    <option key={n} value={n}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={`Từ (khung ${i + 1})`}>
                <input
                  type="time"
                  value={s.startTime}
                  onChange={(e) =>
                    setSlots((all) =>
                      all.map((x, j) => (j === i ? { ...x, startTime: e.target.value } : x)),
                    )
                  }
                />
              </Field>
              <Field label={`Đến (khung ${i + 1})`}>
                <input
                  type="time"
                  value={s.endTime}
                  onChange={(e) =>
                    setSlots((all) =>
                      all.map((x, j) => (j === i ? { ...x, endTime: e.target.value } : x)),
                    )
                  }
                />
              </Field>
            </div>
          ))}
          {slots.length < 7 && (
            <button
              type="button"
              className="btn secondary"
              onClick={() =>
                setSlots((all) => [...all, { weekday: '', startTime: '18:00', endTime: '19:30' }])
              }
            >
              Thêm khung giờ
            </button>
          )}
        </fieldset>
        <div className="grid">
          <Field label="Yêu cầu về gia sư">
            <input value={form.tutorWishes} onChange={set('tutorWishes')} maxLength={500} />
          </Field>
          <Field label="Ngân sách mỗi buổi (VND)">
            <CurrencyInput
              value={form.budget}
              onValueChange={(v) => set('budget')({ target: { value: v } })}
            />
          </Field>
        </div>
        <Field label="Ghi chú cho trung tâm">
          <input value={form.note} onChange={set('note')} maxLength={500} />
        </Field>
        <fieldset className="stack">
          <legend>Khảo sát đầu vào (không bắt buộc)</legend>
          <div className="grid">
            <Field label="Tự đánh giá mức độ (1–5)">
              <select value={form.selfLevel} onChange={set('selfLevel')}>
                <option value="">—</option>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Điểm gần nhất">
              <input value={form.lastScore} onChange={set('lastScore')} maxLength={20} />
            </Field>
          </div>
          <Field label="Phần còn yếu">
            <input value={form.weakAreas} onChange={set('weakAreas')} maxLength={1000} />
          </Field>
        </fieldset>
        <div className="row">
          <ActionButton busyLabel="Đang gửi…" disabled={!form.subject.trim()} onClick={submit}>
            Gửi yêu cầu
          </ActionButton>
          <Link href={`${base}/requests`}>Quay lại</Link>
        </div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------- family: tracker

function FeedbackForm({ id, onDone }: { id: string; onDone: (m: string) => void }) {
  const [fit, setFit] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  return (
    <form className="stack" aria-label="Đánh giá buổi học thử" onSubmit={(e) => e.preventDefault()}>
      <ErrorBox error={error} />
      <div className="row">
        <Field label="Mức độ phù hợp (1–5)">
          <select value={fit} onChange={(e) => setFit(e.target.value)}>
            <option value="">—</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Nhận xét">
          <input value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} />
        </Field>
      </div>
      <ActionButton
        variant="secondary"
        disabled={!fit}
        onClick={async () => {
          setError('');
          try {
            await api.post(`/learning-requests/${id}/feedback`, {
              fit: Number(fit),
              comment: comment.trim() || undefined,
            });
            onDone('Đã gửi đánh giá buổi học thử.');
          } catch (err) {
            setError(describeError(err, { 409: 'Chưa có buổi học thử nào diễn ra.' }));
          }
        }}
      >
        Gửi đánh giá
      </ActionButton>
    </form>
  );
}

function FamilyRequestCard({
  r,
  names,
  reload,
  say,
}: {
  r: LearningRequestView;
  names: Map<string, string>;
  reload: () => void;
  say: (m: string, error?: boolean) => void;
}) {
  const { base } = useFamily();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const open = !['ENROLLED', 'CANCELLED'].includes(r.status);
  const live = r.matches.filter((m) => m.status !== 'NOT_CHOSEN');
  const chosen = chosenOf(r);
  const act = async (path: string, body: object, done: string) => {
    try {
      await api.post(`/learning-requests/${r.id}/${path}`, body);
      say(done);
      reload();
    } catch (err) {
      say(describeError(err), true);
    }
  };
  return (
    <article className="card stack" aria-label={`Yêu cầu học ${r.subject ?? ''}`.trim()}>
      <div className="row between">
        <b>
          {r.class ? `Lớp ${r.class.name}` : needText(r) || 'Yêu cầu học'}
          {r.tutorId && ` · gia sư ${names.get(r.tutorId) ?? ''}`}
        </b>
        <RequestBadge status={r.status} />
      </div>
      <div className="hint">Gửi lúc {formatDateTime(r.createdAt)}</div>
      {r.goal && <p style={{ margin: 0 }}>Mục tiêu: {r.goal}</p>}
      {r.preferredSlots.length > 0 && (
        <p style={{ margin: 0 }}>Lịch mong muốn: {r.preferredSlots.map(slotText).join('; ')}</p>
      )}
      {r.cancelReason && <p style={{ margin: 0 }}>Lý do hủy: {r.cancelReason}</p>}

      {live.length > 0 && (
        <section className="stack" aria-label="Gia sư được đề xuất">
          <h3 style={{ margin: 0 }}>Gia sư được đề xuất</h3>
          {live.map((m) => (
            <div
              className="card stack"
              role="group"
              key={m.id}
              aria-label={`Gia sư ${names.get(m.tutorId) ?? ''}`}
            >
              <div className="row between">
                <Link href={`${base}/tutors/${m.tutorId}`}>{names.get(m.tutorId) ?? 'Gia sư'}</Link>
                <Badge tone={MATCH_STATUS[m.status][1]}>{MATCH_STATUS[m.status][0]}</Badge>
              </div>
              {m.note && <p style={{ margin: 0 }}>Giáo vụ: {m.note}</p>}
              {m.trialClass && <p className="hint">Lớp học thử: {m.trialClass.name} (miễn phí)</p>}
              {m.assessment && (
                <div>
                  <b>Đánh giá đầu vào của gia sư:</b> {m.assessment}
                  <br />
                  <b>Lộ trình đề xuất:</b> {m.plan}
                </div>
              )}
              {m.feedback.length > 0 && (
                <p className="hint" style={{ margin: 0 }}>
                  Gia đình đánh giá:{' '}
                  {m.feedback
                    .map((f) => `${f.fit}/5${f.comment ? ` (“${f.comment}”)` : ''}`)
                    .join('; ')}
                </p>
              )}
              {r.status === 'PROPOSED' && !chosen && m.status === 'PROPOSED' && r.canDecide && (
                <ActionButton
                  onClick={() =>
                    act('choose', { matchId: m.id }, 'Đã chọn gia sư. Giáo vụ sẽ xếp buổi học thử.')
                  }
                >
                  Chọn gia sư này
                </ActionButton>
              )}
            </div>
          ))}
          {r.status === 'PROPOSED' && !chosen && !r.canDecide && (
            <Notice tone="info">Phụ huynh chính chọn gia sư.</Notice>
          )}
        </section>
      )}

      {(r.status === 'TRIAL_SCHEDULED' || r.status === 'TRIAL_DONE') && (
        <FeedbackForm id={r.id} onDone={(m) => (say(m), reload())} />
      )}

      <details>
        <summary>Các bước xử lý</summary>
        <Steps steps={r.steps} />
      </details>

      {open && r.canDecide && (
        <div className="row">
          {cancelling ? (
            <>
              <Field label="Lý do hủy">
                <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
              </Field>
              <ActionButton
                variant="danger"
                disabled={!reason.trim()}
                onClick={() => act('cancel', { reason: reason.trim() }, 'Đã hủy yêu cầu học.')}
              >
                Xác nhận hủy
              </ActionButton>
            </>
          ) : (
            <button type="button" className="btn secondary" onClick={() => setCancelling(true)}>
              Hủy yêu cầu
            </button>
          )}
        </div>
      )}
    </article>
  );
}

/** The family's requests to the centre and where each one is (docs/08 §4.2). */
export function FamilyRequestsPage() {
  const { current, base } = useFamily();
  const list = useLoad(
    () => api.get<LearningRequestView[]>('/learning-requests', { studentId: current.id }),
    [current.id],
  );
  const names = useTutorNames(
    (list.data ?? []).flatMap((r) => [
      ...r.matches.map((m) => m.tutorId),
      ...(r.tutorId ? [r.tutorId] : []),
    ]),
  );
  const justSent = useSearchParams().get('sent') === '1';
  const [message, setMessage] = useState(
    justSent ? 'Đã gửi yêu cầu học. Giáo vụ sẽ đề xuất gia sư cho gia đình.' : '',
  );
  const [error, setError] = useState('');
  const say = (m: string, isError = false) => {
    setMessage(isError ? '' : m);
    setError(isError ? m : '');
  };
  return (
    <>
      <div className="row between">
        <h1>Yêu cầu học của {current.fullName}</h1>
        <Link className="btn primary" href={`${base}/requests/new`}>
          Gửi yêu cầu học mới
        </Link>
      </div>
      {message && <Notice tone="success">{message}</Notice>}
      <ErrorBox error={error} />
      <Loaded state={list}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Chưa có yêu cầu học nào.</Empty>
          ) : (
            <div className="stack">
              {rows.map((r) => (
                <FamilyRequestCard key={r.id} r={r} names={names} reload={list.reload} say={say} />
              ))}
            </div>
          )
        }
      </Loaded>
    </>
  );
}

// ---------------------------------------------------------------- centre: queue

const QUEUE_FILTERS: (LearningRequestStatus | '')[] = [
  '',
  'SUBMITTED',
  'MATCHING',
  'PROPOSED',
  'TRIAL_SCHEDULED',
  'TRIAL_DONE',
  'ENROLLED',
  'CANCELLED',
];

/** GET /students/contacts: who to call about a Student (docs/11 S1). */
interface StudentContact {
  studentId: string;
  phone: string | null;
  from: 'STUDENT' | 'PARENT' | null;
  parentName: string | null;
}

/** Staff / Admin: every learning request, newest first, by status (docs/08 §4.2). */
export function MatchingQueuePage() {
  const [status, setStatus] = useState<LearningRequestStatus | ''>('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useLoad(async () => {
    const rows = await api.get<LearningRequestView[]>('/learning-requests', {
      status: status || undefined,
      q: q || undefined,
    });
    // Who to call: the Student's own phone, or the primary Parent's (docs/11 S1). The endpoint
    // takes at most 100 ids per call, so larger queues are fetched in chunks.
    const ids = [...new Set(rows.map((r) => r.studentId))];
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
    let contactsFailed = false;
    const contacts = (
      await Promise.all(
        chunks.map((c) =>
          api.get<StudentContact[]>('/students/contacts', { ids: c.join(',') }).catch(() => {
            contactsFailed = true;
            return [] as StudentContact[];
          }),
        ),
      )
    ).flat();
    return { rows, contactsFailed, contacts: new Map(contacts.map((c) => [c.studentId, c])) };
  }, [status, q]);
  return (
    <>
      <h1>Yêu cầu học</h1>
      <p className="muted">
        Nhận yêu cầu, đề xuất 1–3 gia sư, xếp học thử miễn phí (tối đa 2 buổi), rồi ghi danh vào lớp
        chính thức hoặc đổi gia sư.
      </p>
      <ListToolbar
        filters={
          <Field label="Trạng thái">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as LearningRequestStatus | '')}
            >
              {QUEUE_FILTERS.map((s) => (
                <option key={s} value={s}>
                  {s ? LEARNING_REQUEST_STATUS[s] : 'Tất cả'}
                </option>
              ))}
            </select>
          </Field>
        }
        search={
          <SearchBox
            value={search}
            onChange={setSearch}
            label="Tìm yêu cầu"
            placeholder="Tên học sinh, môn"
          />
        }
      />
      <Loaded state={list}>
        {({ rows, contacts, contactsFailed }) =>
          rows.length === 0 ? (
            <Empty>
              {q ? `Không tìm thấy yêu cầu nào khớp “${q}”.` : 'Không có yêu cầu học nào.'}
            </Empty>
          ) : (
            <>
              {contactsFailed && (
                <Notice tone="warning">
                  Không tải được số điện thoại của một số học sinh. Tải lại trang để thử lại.
                </Notice>
              )}
              <div className="table-wrap">
                <table aria-label="Hàng đợi yêu cầu học">
                  <thead>
                    <tr>
                      <th>Ngày gửi</th>
                      <th>Học sinh</th>
                      <th>Số điện thoại</th>
                      <th>Nhu cầu</th>
                      <th>Trạng thái</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <DateText value={r.createdAt.slice(0, 10)} />
                        </td>
                        <td>{r.studentName ?? '(chưa rõ tên)'}</td>
                        <td>
                          {formatPhone(contacts.get(r.studentId)?.phone)}
                          {contacts.get(r.studentId)?.from === 'PARENT' && (
                            <div className="hint">
                              Phụ huynh: {contacts.get(r.studentId)?.parentName}
                            </div>
                          )}
                        </td>
                        <td>{r.class ? `Lớp ${r.class.name}` : needText(r) || '—'}</td>
                        <td>
                          <RequestBadge status={r.status} />
                        </td>
                        <td>
                          <Link href={`/admin/requests/${r.id}`}>Mở</Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        }
      </Loaded>
    </>
  );
}

// ---------------------------------------------------------------- centre: one request

/**
 * Pick 1–3 VERIFIED Tutors from the directory, each shown "<Tên> - <Cấp độ> - <Môn>". Only an
 * Admin gives the hourly pay of the assignment (P0: Staff never set pay): prefilled with the
 * Tutor's rank rate (docs/11 §1); only a changed amount is sent and becomes the Class's own rate.
 */
function ProposeForm({ r, onDone }: { r: LearningRequestView; onDone: (m: string) => void }) {
  const isAdmin = useAuth().session?.role === 'ADMIN';
  const [subject, setSubject] = useState(r.subject ?? '');
  const [picked, setPicked] = useState<
    Record<string, { payRate: string; rankRate: string; note: string }>
  >(r.tutorId ? { [r.tutorId]: { payRate: '', rankRate: '', note: '' } } : {});
  const [error, setError] = useState('');
  const directory = useLoad(
    () =>
      api
        .get<Page<DirectoryTutor>>('/tutors/directory', {
          subject: subject || undefined,
          grade: r.grade ?? undefined,
          // The best 50 matches; narrow by subject for more (docs/08 P8).
          pageSize: 50,
        })
        .then((p) => p.items),
    [subject, r.grade],
  );
  const rankRateOf = (t: Pick<DirectoryTutor, 'rank'>) => String(RANK_RATE_PER_HOUR[t.rank ?? 'C']);
  // The Tutor the family asked for is ticked from the start; their rate once their rank is known.
  const asked = directory.data?.find((t) => t.tutorId === r.tutorId);
  if (asked && picked[asked.tutorId]?.rankRate === '') {
    const rate = rankRateOf(asked);
    setPicked((all) => ({
      ...all,
      [asked.tutorId]: { ...all[asked.tutorId], payRate: rate, rankRate: rate },
    }));
  }
  const ids = Object.keys(picked);
  return (
    <section className="card stack" aria-label="Đề xuất gia sư">
      <h2>Đề xuất gia sư (1–3)</h2>
      <ErrorBox error={error} />
      <Field label="Lọc theo môn">
        <input value={subject} onChange={(e) => setSubject(e.target.value)} />
      </Field>
      <Loaded state={directory}>
        {(tutors) =>
          tutors.length === 0 ? (
            <Empty>Không có gia sư đã xác minh phù hợp.</Empty>
          ) : (
            <ul className="stack" style={{ listStyle: 'none', padding: 0 }}>
              {tutors.map((t) => {
                const p = picked[t.tutorId];
                const name = t.displayName ?? 'Gia sư';
                const label = [
                  name,
                  RANK_LABEL[t.rank ?? 'C'],
                  t.subjects.map((s) => s.subject).join(', ') || '—',
                ].join(' - ');
                return (
                  <li key={t.tutorId} className="row">
                    <label className="row">
                      <input
                        type="checkbox"
                        checked={Boolean(p)}
                        disabled={!p && ids.length >= 3}
                        onChange={(e) =>
                          setPicked((all) => {
                            const next = { ...all };
                            if (e.target.checked)
                              next[t.tutorId] = {
                                payRate: rankRateOf(t),
                                rankRate: rankRateOf(t),
                                note: '',
                              };
                            else delete next[t.tutorId];
                            return next;
                          })
                        }
                      />
                      {label}
                    </label>
                    {p && (
                      <>
                        {isAdmin && (
                          <Field
                            label={`Đơn giá công (VND/giờ) – ${name}`}
                            hint="Theo cấp độ của gia sư; sửa thì thành đơn giá riêng của lớp này"
                          >
                            <CurrencyInput
                              value={p.payRate}
                              onValueChange={(v) =>
                                setPicked((all) => ({
                                  ...all,
                                  [t.tutorId]: { ...p, payRate: v },
                                }))
                              }
                            />
                          </Field>
                        )}
                        <Field label={`Ghi chú – ${name}`}>
                          <input
                            value={p.note}
                            maxLength={500}
                            onChange={(e) =>
                              setPicked((all) => ({
                                ...all,
                                [t.tutorId]: { ...p, note: e.target.value },
                              }))
                            }
                          />
                        </Field>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      {!isAdmin && (
        <p className="hint">Gia sư được trả công theo cấp độ; Admin có thể đặt đơn giá riêng.</p>
      )}
      <ActionButton
        disabled={
          ids.length === 0 ||
          ids.some((id) => picked[id].payRate !== '' && !(Number(picked[id].payRate) > 0))
        }
        onClick={async () => {
          setError('');
          try {
            await api.post(`/learning-requests/${r.id}/matches`, {
              tutors: ids.map((tutorId) => ({
                tutorId,
                // Only an amount the Admin changed: otherwise the Class follows the rank.
                payRate:
                  isAdmin &&
                  picked[tutorId].payRate !== '' &&
                  picked[tutorId].payRate !== picked[tutorId].rankRate
                    ? Number(picked[tutorId].payRate)
                    : undefined,
                note: picked[tutorId].note.trim() || undefined,
              })),
            });
            onDone('Đã gửi đề xuất gia sư cho gia đình.');
          } catch (err) {
            setError(describeError(err));
          }
        }}
      >
        Gửi đề xuất
      </ActionButton>
    </section>
  );
}

/** Admin only: the hourly pay of one proposal, until the Student joins a Class (docs/11 §1). */
function PayRateForm({
  requestId,
  m,
  name,
  onDone,
}: {
  requestId: string;
  m: MatchView;
  name: string;
  onDone: (msg: string) => void;
}) {
  const [value, setValue] = useState(m.payRate != null ? String(m.payRate) : '');
  const [error, setError] = useState('');
  return (
    <div className="row" role="group" aria-label={`Đặt đơn giá công – ${name}`}>
      <Field label={`Đơn giá công (VND/giờ) – ${name}`}>
        <CurrencyInput value={value} onValueChange={setValue} />
      </Field>
      <ActionButton
        variant="secondary"
        disabled={!(Number(value) > 0)}
        onClick={async () => {
          setError('');
          try {
            await api.put(`/learning-requests/${requestId}/matches/${m.id}/pay-rate`, {
              payRate: Number(value),
            });
            onDone('Đã đặt đơn giá công.');
          } catch (err) {
            setError(describeError(err));
          }
        }}
      >
        Lưu đơn giá
      </ActionButton>
      <ErrorBox error={error} />
    </div>
  );
}

/** The trial Class's Sessions; Staff add up to 2. */
function TrialSessions({ classId }: { classId: string }) {
  const today = todayVn();
  const sessions = useLoad(
    () =>
      api.get<SessionView[]>('/sessions', {
        classId,
        from: addDays(today, -30),
        to: addDays(today, 60),
      }),
    [classId],
  );
  const [slot, setSlot] = useState({
    date: addDays(today, 2),
    startTime: '18:00',
    endTime: '19:30',
  });
  const [error, setError] = useState('');
  return (
    <div className="stack" role="group" aria-label="Buổi học thử">
      <Loaded state={sessions}>
        {(list) =>
          list.length === 0 ? (
            <Empty>Chưa có buổi học thử nào.</Empty>
          ) : (
            <ul>
              {list.map((s) => (
                <li key={s.id}>
                  <DateText value={s.date} /> {s.startTime}–{s.endTime} ({s.status})
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <ErrorBox error={error} />
      <div className="row">
        <Field label="Ngày học thử">
          <input
            type="date"
            value={slot.date}
            onChange={(e) => setSlot((s) => ({ ...s, date: e.target.value }))}
          />
        </Field>
        <Field label="Bắt đầu">
          <input
            type="time"
            value={slot.startTime}
            onChange={(e) => setSlot((s) => ({ ...s, startTime: e.target.value }))}
          />
        </Field>
        <Field label="Kết thúc">
          <input
            type="time"
            value={slot.endTime}
            onChange={(e) => setSlot((s) => ({ ...s, endTime: e.target.value }))}
          />
        </Field>
        <ActionButton
          variant="secondary"
          onClick={async () => {
            setError('');
            try {
              await api.post('/sessions', { classId, ...slot });
              sessions.reload();
            } catch (err) {
              setError(
                describeError(err, {
                  409: 'Lịch trùng với buổi khác của gia sư, hoặc lớp học thử chưa kịp đồng bộ; thử lại sau giây lát.',
                  422: 'Mỗi lần học thử tối đa 2 buổi.',
                }),
              );
            }
          }}
        >
          Thêm buổi học thử
        </ActionButton>
      </div>
    </div>
  );
}

/** Enroll into a regular open Class (of the chosen Tutor, after a trial). */
function EnrollForm({ r, onDone }: { r: LearningRequestView; onDone: (m: string) => void }) {
  const chosen = chosenOf(r);
  const classes = useLoad(() => api.get<ClassView[]>('/classes', { status: 'OPEN' }));
  const [classId, setClassId] = useState(r.classId ?? '');
  const [error, setError] = useState('');
  return (
    <section className="card stack" aria-label="Ghi danh chính thức">
      <h2>Ghi danh chính thức</h2>
      <p className="hint">
        Theo luồng ghi danh thường: lớp thu theo tháng phát hành hóa đơn ghi danh; học sinh dưới 18
        tuổi cần phụ huynh chính cho lớp có thu phí.
      </p>
      <ErrorBox error={error} />
      <Loaded state={classes}>
        {(list) => (
          <Field label="Lớp chính thức">
            <select value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="">—</option>
              {list
                .filter((c) => c.kind !== 'TRIAL' && (!chosen || c.tutorId === chosen.tutorId))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.subject})
                  </option>
                ))}
            </select>
          </Field>
        )}
      </Loaded>
      <ActionButton
        disabled={!classId}
        onClick={async () => {
          setError('');
          try {
            await api.post(`/learning-requests/${r.id}/enroll`, { classId });
            onDone('Đã ghi danh học sinh vào lớp chính thức.');
          } catch (err) {
            setError(describeError(err));
          }
        }}
      >
        Ghi danh
      </ActionButton>
    </section>
  );
}

/** One request, with what Staff may do at its status. */
export function MatchingRequestPage({ id }: { id: string }) {
  const isAdmin = useAuth().session?.role === 'ADMIN';
  const req = useLoad(() => api.get<LearningRequestView>(`/learning-requests/${id}`), [id]);
  const surveys = useLoad(
    () =>
      req.data
        ? api.get<(PlacementSurveyView & { learningRequestId: string | null })[]>(
            `/students/${req.data.studentId}/placement-surveys`,
          )
        : Promise.resolve([]),
    [req.data?.studentId],
  );
  const names = useTutorNames(req.data?.matches.map((m) => m.tutorId) ?? []);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const done = (m: string) => {
    setMessage(m);
    setError('');
    req.reload();
  };
  const act = async (path: string, body: object, ok: string) => {
    setError('');
    try {
      await api.post(`/learning-requests/${id}/${path}`, body);
      done(ok);
    } catch (err) {
      setError(describeError(err));
    }
  };
  return (
    <>
      <Link href="/admin/requests">← Hàng đợi yêu cầu học</Link>
      {message && <Notice tone="success">{message}</Notice>}
      <ErrorBox error={error} />
      <Loaded state={req}>
        {(r) => {
          const chosen = chosenOf(r);
          const open = !['ENROLLED', 'CANCELLED'].includes(r.status);
          return (
            <div className="stack">
              <div className="row between">
                <h1>Yêu cầu học: {r.studentName ?? 'học sinh'}</h1>
                <RequestBadge status={r.status} />
              </div>
              <section className="card stack" aria-label="Nhu cầu">
                <div>
                  <b>Nhu cầu:</b> {r.class ? `Lớp ${r.class.name}` : needText(r) || '—'}
                  {r.tutorId && ` · gia sư chỉ định: ${names.get(r.tutorId) ?? r.tutorId}`}
                </div>
                {r.goal && <div>Mục tiêu: {r.goal}</div>}
                {r.preferredSlots.length > 0 && (
                  <div>Lịch mong muốn: {r.preferredSlots.map(slotText).join('; ')}</div>
                )}
                {r.tutorWishes && <div>Yêu cầu về gia sư: {r.tutorWishes}</div>}
                {r.budget != null && (
                  <div>
                    Ngân sách: <Money value={r.budget} /> / buổi
                  </div>
                )}
                {r.note && <div>Ghi chú: {r.note}</div>}
                <Loaded state={surveys}>
                  {(list) => {
                    const mine = list.filter((s) => s.learningRequestId === r.id);
                    return mine.length === 0 ? null : (
                      <div>
                        <b>Khảo sát đầu vào:</b>{' '}
                        {mine
                          .map(
                            (s) =>
                              `${s.subject}: tự đánh giá ${s.selfLevel}/5${s.lastScore ? `, điểm gần nhất ${s.lastScore}` : ''}${s.weakAreas ? `, còn yếu: ${s.weakAreas}` : ''}`,
                          )
                          .join('; ')}
                      </div>
                    );
                  }}
                </Loaded>
              </section>

              {r.status === 'SUBMITTED' && (
                <ActionButton onClick={() => act('take', {}, 'Đã nhận xử lý yêu cầu.')}>
                  Nhận xử lý
                </ActionButton>
              )}

              {r.matches.length > 0 && (
                <section className="card stack" aria-label="Các đề xuất">
                  <h2>Các đề xuất</h2>
                  {r.matches.map((m) => (
                    <div
                      key={m.id}
                      className="stack"
                      role="group"
                      aria-label={`Đề xuất ${names.get(m.tutorId) ?? ''}`}
                    >
                      <div className="row between">
                        <b>{names.get(m.tutorId) ?? m.tutorId}</b>
                        <Badge tone={MATCH_STATUS[m.status][1]}>{MATCH_STATUS[m.status][0]}</Badge>
                      </div>
                      {m.payRate != null ? (
                        <div className="hint">
                          Đơn giá công riêng: <Money value={m.payRate} /> / giờ (lớp chính thức; học
                          thử trả theo cấp độ)
                        </div>
                      ) : (
                        ['PROPOSED', 'CHOSEN'].includes(m.status) && (
                          <div className="hint">Đơn giá công theo cấp độ của gia sư.</div>
                        )
                      )}
                      {isAdmin &&
                        ['PROPOSED', 'TRIAL_SCHEDULED', 'TRIAL_DONE'].includes(r.status) &&
                        ['PROPOSED', 'CHOSEN'].includes(m.status) && (
                          <PayRateForm
                            requestId={r.id}
                            m={m}
                            name={names.get(m.tutorId) ?? 'gia sư'}
                            onDone={done}
                          />
                        )}
                      {m.trialClass && <div className="hint">Lớp học thử: {m.trialClass.name}</div>}
                      {m.assessment && (
                        <div>
                          Đánh giá đầu vào: {m.assessment}. Lộ trình: {m.plan}
                        </div>
                      )}
                      {m.feedback.map((f, i) => (
                        <div key={i} className="hint">
                          {ROLE_LABEL[f.role as keyof typeof ROLE_LABEL] ?? f.role}: {f.fit}/5
                          {f.comment && ` – ${f.comment}`}
                        </div>
                      ))}
                      {m.endReason && <div className="hint">Lý do kết thúc: {m.endReason}</div>}
                      {r.status === 'PROPOSED' && !chosen && m.status === 'PROPOSED' && (
                        <ActionButton
                          variant="secondary"
                          onClick={() =>
                            act('choose', { matchId: m.id }, 'Đã ghi nhận gia sư gia đình chọn.')
                          }
                        >
                          Ghi nhận gia đình chọn
                        </ActionButton>
                      )}
                      {m.status === 'CHOSEN' && m.trialClassId && (
                        <TrialSessions classId={m.trialClassId} />
                      )}
                    </div>
                  ))}
                </section>
              )}

              {(r.status === 'MATCHING' || (r.status === 'PROPOSED' && !chosen)) && (
                <ProposeForm r={r} onDone={done} />
              )}

              {r.status === 'PROPOSED' && chosen && (
                <>
                  <ActionButton
                    onClick={() =>
                      act('trial', {}, 'Đã tạo lớp học thử miễn phí. Thêm 1–2 buổi học thử.')
                    }
                  >
                    Xếp học thử
                  </ActionButton>
                </>
              )}

              {r.status === 'TRIAL_DONE' && (
                <section className="card stack" aria-label="Đổi gia sư">
                  <h2>Đổi gia sư</h2>
                  <Field label="Lý do đổi gia sư">
                    <input value={reason} onChange={(e) => setReason(e.target.value)} />
                  </Field>
                  <ActionButton
                    variant="secondary"
                    disabled={!reason.trim()}
                    onClick={() =>
                      act(
                        'switch-tutor',
                        { reason: reason.trim() },
                        'Đã đổi gia sư: yêu cầu quay lại bước ghép gia sư.',
                      )
                    }
                  >
                    Đổi gia sư
                  </ActionButton>
                </section>
              )}

              {['SUBMITTED', 'MATCHING', 'TRIAL_DONE'].includes(r.status) ||
              (r.status === 'PROPOSED' && chosen) ? (
                <EnrollForm r={r} onDone={done} />
              ) : null}

              {open && (
                <section className="row" aria-label="Hủy yêu cầu">
                  <Field label="Lý do hủy">
                    <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
                  </Field>
                  <ActionButton
                    variant="danger"
                    disabled={!cancelReason.trim()}
                    onClick={() =>
                      act('cancel', { reason: cancelReason.trim() }, 'Đã hủy yêu cầu học.')
                    }
                  >
                    Hủy yêu cầu
                  </ActionButton>
                </section>
              )}

              <section className="card" aria-label="Lịch sử xử lý">
                <h2>Lịch sử xử lý</h2>
                <Steps steps={r.steps} />
              </section>
            </div>
          );
        }}
      </Loaded>
    </>
  );
}

// ---------------------------------------------------------------- Tutor

function AssessmentForm({ r, onDone }: { r: TutorRequestView; onDone: () => void }) {
  const [assessment, setAssessment] = useState(r.match.assessment ?? '');
  const [plan, setPlan] = useState(r.match.plan ?? '');
  const [error, setError] = useState('');
  return (
    <form className="stack" aria-label="Đánh giá đầu vào" onSubmit={(e) => e.preventDefault()}>
      <ErrorBox error={error} />
      <Field label="Đánh giá đầu vào">
        <textarea
          value={assessment}
          onChange={(e) => setAssessment(e.target.value)}
          maxLength={2000}
          rows={3}
        />
      </Field>
      <Field label="Lộ trình đề xuất">
        <textarea
          value={plan}
          onChange={(e) => setPlan(e.target.value)}
          maxLength={2000}
          rows={3}
        />
      </Field>
      <ActionButton
        disabled={!assessment.trim() || !plan.trim()}
        onClick={async () => {
          setError('');
          try {
            await api.post(`/learning-requests/${r.id}/assessment`, {
              assessment: assessment.trim(),
              plan: plan.trim(),
            });
            onDone();
          } catch (err) {
            setError(describeError(err, { 409: 'Chưa có buổi học thử nào được điểm danh.' }));
          }
        }}
      >
        Gửi đánh giá
      </ActionButton>
    </form>
  );
}

/** The requests the centre proposed this Tutor for; the trial assessment once chosen. */
export function TutorRequestsPage() {
  const list = useLoad(() => api.get<TutorRequestView[]>('/learning-requests'));
  const [message, setMessage] = useState('');
  return (
    <>
      <h1>Yêu cầu học được đề xuất</h1>
      <p className="muted">
        Trung tâm đề xuất bạn cho các yêu cầu dưới đây. Buổi học thử miễn phí cho gia đình; bạn được
        trả đủ đơn giá công mỗi buổi. Sau buổi học thử, hãy gửi đánh giá đầu vào và lộ trình.
      </p>
      {message && <Notice tone="success">{message}</Notice>}
      <Loaded state={list}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Chưa có yêu cầu nào.</Empty>
          ) : (
            <div className="stack">
              {rows.map((r) => (
                <article
                  key={`${r.id}-${r.match.id}`}
                  className="card stack"
                  aria-label={`Yêu cầu của ${r.studentName ?? 'học sinh'}`}
                >
                  <div className="row between">
                    <b>
                      {r.studentName ?? 'Học sinh'} · {needText(r) || '—'}
                    </b>
                    <Badge tone={MATCH_STATUS[r.match.status][1]}>
                      {MATCH_STATUS[r.match.status][0]}
                    </Badge>
                  </div>
                  {r.goal && <div>Mục tiêu: {r.goal}</div>}
                  {r.preferredSlots.length > 0 && (
                    <div>Lịch mong muốn: {r.preferredSlots.map(slotText).join('; ')}</div>
                  )}
                  <div>
                    Đơn giá công:{' '}
                    {r.match.payRate != null ? (
                      <>
                        <Money value={r.match.payRate} /> / giờ (lớp chính thức; học thử theo cấp
                        độ)
                      </>
                    ) : (
                      'theo cấp độ của bạn (VND/giờ)'
                    )}
                  </div>
                  {r.match.note && <div className="hint">Giáo vụ: {r.match.note}</div>}
                  {r.match.trialClassId && (
                    <Link href={`/tutor/classes/${r.match.trialClassId}`}>Lớp học thử</Link>
                  )}
                  {r.match.status === 'CHOSEN' &&
                    (r.status === 'TRIAL_SCHEDULED' || r.status === 'TRIAL_DONE') && (
                      <AssessmentForm
                        r={r}
                        onDone={() => {
                          setMessage('Đã gửi đánh giá đầu vào và lộ trình.');
                          list.reload();
                        }}
                      />
                    )}
                </article>
              ))}
            </div>
          )
        }
      </Loaded>
    </>
  );
}
