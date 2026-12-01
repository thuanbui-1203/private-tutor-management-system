'use client';
/**
 * Violations of Tutors for the centre (docs/11 §5, S4): the table, recording one by hand (Staff,
 * Admin), the Admin's decision on an explanation, and the dismissal alert. Dismissing a Tutor is
 * never automatic: the Admin moves every open Class to another Tutor (BR-CL-08), disables the
 * account, then confirms.
 */
import { useState } from 'react';
import { formatPhone } from '@/components/contact-fields';
import {
  ActionButton,
  Badge,
  DateText,
  Dialog,
  Empty,
  ErrorBox,
  Field,
  Loaded,
  useLoad,
} from '@/components/ui';
import { api, describeError } from '@/lib/api';
import type { TutorSummary } from '@/lib/tutors';
import type { ClassView } from '@/lib/types';
import {
  MANUAL_TYPES,
  penaltyText,
  SEVERITY_LABEL,
  STATUS_LABEL,
  VIOLATION_LABEL,
  type CentreViolation,
  type ViolationType,
} from '@/lib/violations';

/** The table of "Quản lý vi phạm"; `onDecide` only for the Admin. */
export function ViolationTable({
  rows,
  emails,
  onDecide,
  showTutor = true,
}: {
  rows: CentreViolation[];
  emails?: Map<string, string>;
  onDecide?: (v: CentreViolation) => void;
  showTutor?: boolean;
}) {
  if (rows.length === 0) return <Empty>Không có vi phạm nào.</Empty>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {showTutor && (
              <>
                <th className="nowrap">Mã GS</th>
                <th>Họ và tên</th>
                <th>SĐT</th>
                <th>Email</th>
              </>
            )}
            <th>Ngày</th>
            <th>Loại</th>
            <th>Mức độ</th>
            <th>Lần</th>
            <th>Mức phạt / hình thức</th>
            <th>Lý do gia sư trình bày</th>
            <th>Trạng thái</th>
            {onDecide && <th></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((v) => (
            <tr key={v.id}>
              {showTutor && (
                <>
                  <td className="nowrap">{v.tutor?.code ?? '—'}</td>
                  <td>{v.tutor?.displayName ?? '—'}</td>
                  <td className="nowrap">{formatPhone(v.tutor?.phone ?? null) ?? '—'}</td>
                  <td>{emails?.get(v.tutorId) ?? '—'}</td>
                </>
              )}
              <td className="nowrap">
                <DateText value={v.occurredAt} />
              </td>
              <td>
                {VIOLATION_LABEL[v.type]}
                <div className="hint">{v.detail}</div>
              </td>
              <td>
                <Badge tone={SEVERITY_LABEL[v.severity][1]}>{SEVERITY_LABEL[v.severity][0]}</Badge>
              </td>
              <td>{v.occurrence}</td>
              <td>{penaltyText(v)}</td>
              <td>{v.explanation ?? '—'}</td>
              <td>
                <Badge tone={STATUS_LABEL[v.status][1]}>{STATUS_LABEL[v.status][0]}</Badge>
                {v.decisionNote && <div className="hint">{v.decisionNote}</div>}
              </td>
              {onDecide && (
                <td>
                  {v.status === 'PENDING_REVIEW' && (
                    <button className="btn small" onClick={() => onDecide(v)}>
                      Xét giải trình
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The Admin accepts (no penalty, not counted) or rejects (penalty this month) an explanation. */
export function DecideDialog({
  v,
  onClose,
  onDone,
}: {
  v: CentreViolation;
  onClose: () => void;
  onDone: (v: CentreViolation) => void;
}) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const decide = async (accept: boolean) => {
    setError('');
    try {
      const { data } = await api.post<CentreViolation>(`/tutors/violations/${v.id}/decision`, {
        accept,
        note: note.trim() || null,
      });
      onDone({ ...data, tutor: v.tutor });
    } catch (err) {
      setError(describeError(err));
    }
  };
  return (
    <Dialog title="Xét giải trình" onClose={onClose}>
      <div className="stack">
        <p>
          <b>{v.tutor?.displayName ?? 'Gia sư'}</b> ({v.tutor?.code ?? '—'}):{' '}
          {VIOLATION_LABEL[v.type]}, lần {v.occurrence}. {penaltyText(v)}.
        </p>
        <p>{v.detail}</p>
        <blockquote>{v.explanation}</blockquote>
        <Field label="Ghi chú cho gia sư (bắt buộc khi không chấp nhận)">
          <textarea
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <ErrorBox error={error} />
        <div className="row end">
          <ActionButton variant="secondary" onClick={() => decide(true)}>
            Chấp nhận
          </ActionButton>
          <ActionButton variant="danger" disabled={!note.trim()} onClick={() => decide(false)}>
            Không chấp nhận
          </ActionButton>
        </div>
      </div>
    </Dialog>
  );
}

/** Staff or the Admin record a violation by hand, for one Tutor or a Tutor they pick. */
export function RecordDialog({
  tutorId,
  onClose,
  onDone,
}: {
  tutorId?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const tutors = useLoad(
    () =>
      tutorId
        ? Promise.resolve([] as TutorSummary[])
        : api
            .get<TutorSummary[]>('/tutors', { status: 'VERIFIED' })
            .then((list) => list.filter((t) => t.code)),
    [tutorId],
  );
  const [who, setWho] = useState(tutorId ?? '');
  const [type, setType] = useState<ViolationType>('UNEXCUSED_ABSENCE');
  const [date, setDate] = useState('');
  const [detail, setDetail] = useState('');
  const [error, setError] = useState('');
  return (
    <Dialog title="Ghi nhận vi phạm" onClose={onClose}>
      <div className="stack">
        {!tutorId && (
          <Field label="Gia sư">
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">{tutors.loading ? 'Đang tải…' : 'Chọn gia sư'}</option>
              {(tutors.data ?? []).map((t) => (
                <option key={t.tutorId} value={t.tutorId}>
                  {t.code} – {t.displayName ?? '(chưa đặt tên)'}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Loại vi phạm">
          <select value={type} onChange={(e) => setType(e.target.value as ViolationType)}>
            {MANUAL_TYPES.map((t) => (
              <option key={t} value={t}>
                {VIOLATION_LABEL[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ngày xảy ra (để trống = hôm nay)">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Mô tả">
          <textarea
            rows={3}
            maxLength={500}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
          />
        </Field>
        <p className="hint">
          Lần thứ mấy và mức phạt do hệ thống tính theo nội quy. Gia sư có 3 ngày để giải trình.
        </p>
        <ErrorBox error={error} />
        <div className="row end">
          <ActionButton
            disabled={!who || !detail.trim()}
            onClick={async () => {
              setError('');
              try {
                await api.post(`/tutors/${who}/violations`, {
                  type,
                  detail: detail.trim(),
                  ...(date && { date }),
                });
                onDone();
              } catch (err) {
                setError(describeError(err));
              }
            }}
          >
            Ghi nhận
          </ActionButton>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * The dismissal alert (Admin): keep the Tutor, or move each open Class to another Tutor
 * (BR-CL-08), disable the account and confirm the dismissal.
 */
export function DismissalDialog({
  v,
  onClose,
  onDone,
}: {
  v: CentreViolation;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const classes = useLoad(
    () =>
      api
        .get<ClassView[]>('/classes', { status: 'OPEN' })
        .then((list) => list.filter((c) => c.tutorId === v.tutorId)),
    [v.tutorId],
  );
  const others = useLoad(
    () =>
      api
        .get<TutorSummary[]>('/tutors', { status: 'VERIFIED' })
        .then((list) => list.filter((t) => t.code && t.tutorId !== v.tutorId)),
    [v.tutorId],
  );
  const [target, setTarget] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const open = classes.data ?? [];

  const decide = async (dismiss: boolean) => {
    setError('');
    try {
      // identity-service refuses while the Tutor still has open Classes (BR-CL-08).
      if (dismiss) await api.patch(`/users/${v.tutorId}`, { status: 'DISABLED' });
      await api.post(`/tutors/violations/${v.id}/dismissal`, { dismiss, note: note.trim() });
      onDone(
        dismiss
          ? `Đã cho thôi việc ${v.tutor?.displayName ?? 'gia sư'} và vô hiệu hóa tài khoản.`
          : `Đã giữ lại ${v.tutor?.displayName ?? 'gia sư'}; cảnh báo đã đóng.`,
      );
    } catch (err) {
      setError(describeError(err));
    }
  };

  return (
    <Dialog title="Cảnh báo cho thôi việc" onClose={onClose}>
      <div className="stack">
        <p>
          <b>{v.tutor?.displayName ?? 'Gia sư'}</b> ({v.tutor?.code ?? '—'}):{' '}
          {VIOLATION_LABEL[v.type]}, lần {v.occurrence}. {penaltyText(v)}.
        </p>
        <p className="hint">
          Không bao giờ tự động: chuyển hết các lớp đang mở sang gia sư khác, rồi xác nhận vô hiệu
          hóa (BR-CL-08). Buổi đã dạy vẫn trả công cho gia sư cũ.
        </p>
        <h3>Lớp đang mở</h3>
        <Loaded state={classes}>
          {(list) =>
            list.length === 0 ? (
              <Empty>Không còn lớp nào đang mở.</Empty>
            ) : (
              <ul className="stack">
                {list.map((c) => (
                  <li key={c.id} className="row">
                    <span style={{ minWidth: '10rem' }}>
                      {c.name} ({c.subject})
                    </span>
                    <select
                      aria-label={`Gia sư mới cho ${c.name}`}
                      value={target[c.id] ?? ''}
                      onChange={(e) => setTarget({ ...target, [c.id]: e.target.value })}
                    >
                      <option value="">Chọn gia sư mới</option>
                      {(others.data ?? []).map((t) => (
                        <option key={t.tutorId} value={t.tutorId}>
                          {t.code} – {t.displayName ?? '(chưa đặt tên)'}
                        </option>
                      ))}
                    </select>
                    <ActionButton
                      variant="secondary"
                      disabled={!target[c.id]}
                      onClick={async () => {
                        setError('');
                        try {
                          await api.post(`/classes/${c.id}/transfer`, { tutorId: target[c.id] });
                          classes.reload();
                        } catch (err) {
                          setError(describeError(err));
                        }
                      }}
                    >
                      Chuyển lớp
                    </ActionButton>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <Field label="Ghi chú quyết định (bắt buộc)">
          <textarea
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <ErrorBox error={error} />
        <div className="row end">
          <ActionButton variant="secondary" disabled={!note.trim()} onClick={() => decide(false)}>
            Giữ lại
          </ActionButton>
          <ActionButton
            variant="danger"
            disabled={!note.trim() || open.length > 0 || classes.loading}
            onClick={() => decide(true)}
          >
            Vô hiệu hóa và cho thôi việc
          </ActionButton>
        </div>
      </div>
    </Dialog>
  );
}
