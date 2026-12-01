'use client';
/**
 * Recruitment of Tutors (docs/11 §4): what an applicant sees on their profile, and the Admin's
 * steps on "Duyệt gia sư": pass the CV round, send the one invitation to the interview and the
 * trial teaching, record both results. Hiring (VERIFY) and rejecting stay on the review form.
 */
import { useState } from 'react';
import { ActionButton, Badge, DateTime, ErrorBox, Field, Notice, useLoad } from '@/components/ui';
import { api, describeError } from '@/lib/api';
import {
  RECRUITMENT_STAGE_LABEL,
  RESULT_LABEL,
  STAGE_TONE,
  type RecruitmentView,
  type RoundResult,
  type TutorProfileView,
} from '@/lib/tutors';

/** `datetime-local` value (Vietnam time) → ISO instant. */
const localToIso = (value: string) => new Date(`${value}:00+07:00`).toISOString();

const ResultBadge = ({ result }: { result: RoundResult | null }) =>
  result ? (
    <Badge tone={RESULT_LABEL[result][1]}>{RESULT_LABEL[result][0]}</Badge>
  ) : (
    <Badge>Chưa có kết quả</Badge>
  );

/** The invitation, as the Tutor and the Admin read it. */
function Invitation({ r }: { r: RecruitmentView }) {
  const i = r.invitation;
  if (!i) return null;
  return (
    <dl className="facts">
      <dt>Phỏng vấn</dt>
      <dd>
        <DateTime value={i.interviewAt} /> <ResultBadge result={r.interviewResult} />
      </dd>
      <dt>Dạy thử</dt>
      <dd>
        <DateTime value={i.trialAt} />, môn {i.trialSubject} <ResultBadge result={r.trialResult} />
      </dd>
      <dt>{i.online ? 'Trực tuyến' : 'Địa điểm'}</dt>
      <dd>
        {i.online ? (
          <a href={i.place} target="_blank" rel="noreferrer">
            {i.place}
          </a>
        ) : (
          i.place
        )}
      </dd>
      {i.note && (
        <>
          <dt>Ghi chú</dt>
          <dd>{i.note}</dd>
        </>
      )}
    </dl>
  );
}

/** The applicant's own view (docs/11 §4): where they stand and the invitation. */
export function RecruitmentStatus({ recruitment: r }: { recruitment: RecruitmentView }) {
  return (
    <section className="card" style={{ marginTop: '1rem' }} aria-label="Tuyển dụng">
      <h2 style={{ marginTop: 0 }}>
        Tuyển dụng <Badge tone={STAGE_TONE[r.stage]}>{RECRUITMENT_STAGE_LABEL[r.stage]}</Badge>
      </h2>
      {r.stage === 'APPLIED' && (
        <p>Trung tâm đang xem CV và hồ sơ của bạn. Khi đạt vòng CV, bạn sẽ nhận email mời.</p>
      )}
      {r.stage === 'CV_PASSED' && (
        <p>Bạn đã đạt vòng CV. Trung tâm sẽ gửi email mời phỏng vấn và dạy thử.</p>
      )}
      {r.stage === 'INVITED' && (
        <p>Trung tâm mời bạn phỏng vấn và dạy thử (đã gửi cả qua email):</p>
      )}
      {r.stage === 'REJECTED' && <p>Rất tiếc, trung tâm chưa thể nhận bạn lần này.</p>}
      <Invitation r={r} />
    </section>
  );
}

/** The Admin's recruitment steps for one applicant (docs/11 §4). */
export function RecruitmentPanel({
  profile: p,
  onChange,
}: {
  profile: TutorProfileView;
  onChange: (p: TutorProfileView) => void;
}) {
  const r = p.recruitment!;
  const open = p.status === 'SUBMITTED';
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function act(path: string, body: object, message: string) {
    setError('');
    setDone('');
    try {
      const { data } = await api.post<TutorProfileView>(
        `/tutors/${p.tutorId}/recruitment/${path}`,
        body,
      );
      onChange(data);
      setDone(message);
    } catch (err) {
      setError(describeError(err));
    }
  }

  const recorded = r.interviewResult !== null || r.trialResult !== null;
  return (
    <section className="card" aria-label="Tuyển dụng" style={{ margin: '1rem 0' }}>
      <h3 style={{ marginTop: 0 }}>
        Tuyển dụng <Badge tone={STAGE_TONE[r.stage]}>{RECRUITMENT_STAGE_LABEL[r.stage]}</Badge>
      </h3>
      <p className="hint">
        Ứng tuyển lúc <DateTime value={r.appliedAt} />
        {r.cvPassedAt && (
          <>
            {' '}
            · đạt vòng CV lúc <DateTime value={r.cvPassedAt} />
          </>
        )}
        {r.cvNote && ` · ${r.cvNote}`}
      </p>
      {!open && r.stage !== 'HIRED' && r.stage !== 'REJECTED' && (
        <Notice tone="warning">Hồ sơ đang chờ gia sư bổ sung; các bước tuyển dụng tạm dừng.</Notice>
      )}
      {open && r.stage === 'APPLIED' && (
        <CvStep onPass={(note) => act('cv', { note }, 'Đã đạt vòng CV.')} />
      )}
      <Invitation r={r} />
      {open && (r.stage === 'CV_PASSED' || (r.stage === 'INVITED' && !recorded)) && (
        <InviteForm
          profile={p}
          onSend={(body) => act('invite', body, 'Đã gửi email mời phỏng vấn và dạy thử.')}
        />
      )}
      {open && r.stage === 'INVITED' && (
        <div className="grid">
          <ResultForm
            label="Kết quả phỏng vấn"
            result={r.interviewResult}
            note={r.interviewNote ?? null}
            onSave={(result, note) =>
              act('results', { round: 'INTERVIEW', result, note }, 'Đã ghi kết quả phỏng vấn.')
            }
          />
          <ResultForm
            label="Kết quả dạy thử"
            result={r.trialResult}
            note={r.trialNote ?? null}
            onSave={(result, note) =>
              act('results', { round: 'TRIAL', result, note }, 'Đã ghi kết quả dạy thử.')
            }
          />
        </div>
      )}
      {open && r.stage === 'INVITED' && (
        <p className="hint">
          {r.interviewResult === 'PASSED' && r.trialResult === 'PASSED'
            ? 'Đạt cả hai vòng: quyết định từng minh chứng và môn bên dưới rồi bấm “Nhận gia sư”.'
            : 'Cần đạt cả phỏng vấn và dạy thử mới nhận được. Không đạt: bấm “Từ chối” kèm lý do (gia sư nhận email).'}
        </p>
      )}
      <ErrorBox error={error} />
      {done && <Notice tone="success">{done}</Notice>}
    </section>
  );
}

function CvStep({ onPass }: { onPass: (note: string | null) => Promise<void> }) {
  const [note, setNote] = useState('');
  return (
    <div className="row" style={{ alignItems: 'flex-end' }}>
      <Field label="Ghi chú vòng CV" hint="Không bắt buộc, chỉ trung tâm thấy">
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <ActionButton onClick={() => onPass(note.trim() || null)}>Đạt vòng CV</ActionButton>
    </div>
  );
}

function InviteForm({
  profile: p,
  onSend,
}: {
  profile: TutorProfileView;
  onSend: (body: object) => Promise<void>;
}) {
  const defaults = useLoad(() =>
    api.get<{ centreAddress: string }>('/tutors/recruitment/defaults'),
  );
  const i = p.recruitment?.invitation;
  const [interviewAt, setInterviewAt] = useState('');
  const [trialAt, setTrialAt] = useState('');
  const [online, setOnline] = useState(i?.online ?? false);
  const [place, setPlace] = useState(i?.place ?? '');
  const [trialSubject, setTrialSubject] = useState(i?.trialSubject ?? p.subjects[0]?.subject ?? '');
  const [note, setNote] = useState(i?.note ?? '');
  const centre = defaults.data?.centreAddress ?? '';
  const ready =
    !!interviewAt &&
    !!trialAt &&
    !!trialSubject.trim() &&
    (!online || /^https?:\/\/\S+$/.test(place));
  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()} style={{ marginTop: '0.5rem' }}>
      <h4 style={{ margin: 0 }}>
        {i ? 'Đổi lịch và gửi lại email mời' : 'Gửi email mời phỏng vấn và dạy thử'}
      </h4>
      <div className="grid">
        <Field label="Ngày giờ phỏng vấn">
          <input
            type="datetime-local"
            value={interviewAt}
            onChange={(e) => setInterviewAt(e.target.value)}
          />
        </Field>
        <Field label="Ngày giờ dạy thử">
          <input
            type="datetime-local"
            value={trialAt}
            onChange={(e) => setTrialAt(e.target.value)}
          />
        </Field>
        <Field label="Môn dạy thử">
          <select value={trialSubject} onChange={(e) => setTrialSubject(e.target.value)}>
            {[...new Set(p.subjects.map((s) => s.subject))].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Hình thức">
          <select
            value={online ? 'ONLINE' : 'OFFLINE'}
            onChange={(e) => setOnline(e.target.value === 'ONLINE')}
          >
            <option value="OFFLINE">Tại trung tâm / địa chỉ</option>
            <option value="ONLINE">Trực tuyến</option>
          </select>
        </Field>
        <Field
          label={online ? 'Link phòng họp' : 'Địa điểm'}
          hint={online ? 'https://…' : `Để trống: ${centre || 'địa chỉ trung tâm'}`}
        >
          <input
            value={place}
            placeholder={online ? 'https://meet.google.com/…' : centre}
            onChange={(e) => setPlace(e.target.value)}
          />
        </Field>
        <Field label="Ghi chú" hint="Gửi kèm trong email">
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <div>
        <ActionButton
          type="submit"
          disabled={!ready}
          onClick={() =>
            onSend({
              interviewAt: localToIso(interviewAt),
              trialAt: localToIso(trialAt),
              online,
              place: place.trim() || null,
              trialSubject: trialSubject.trim(),
              note: note.trim() || null,
            })
          }
        >
          Gửi email mời
        </ActionButton>
      </div>
    </form>
  );
}

function ResultForm({
  label,
  result,
  note: savedNote,
  onSave,
}: {
  label: string;
  result: RoundResult | null;
  note: string | null;
  onSave: (result: RoundResult, note: string | null) => Promise<void>;
}) {
  const [value, setValue] = useState<RoundResult | ''>(result ?? '');
  const [note, setNote] = useState(savedNote ?? '');
  return (
    <fieldset className="stack">
      <legend>{label}</legend>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => setValue(e.target.value as RoundResult | '')}
      >
        <option value="">Chưa có kết quả</option>
        <option value="PASSED">Đạt</option>
        <option value="FAILED">Không đạt</option>
      </select>
      <input
        aria-label={`Ghi chú ${label.toLowerCase()}`}
        placeholder="Ghi chú"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div>
        <ActionButton
          variant="secondary"
          disabled={!value}
          onClick={() => onSave(value as RoundResult, note.trim() || null)}
        >
          Lưu kết quả
        </ActionButton>
      </div>
    </fieldset>
  );
}
