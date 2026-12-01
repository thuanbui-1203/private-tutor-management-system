'use client';
/**
 * What families and the centre do around a Session (docs/08 §5.2): a leave request before it (with
 * the primary Parent's answer to a minor's own request), the confirmation or dispute after it,
 * with a rating of the Tutor, and the centre's queues: disputes to resolve, ratings to approve.
 */
import { useState } from 'react';
import { useClassNames, useFamily } from '@/components/family';
import {
  ActionButton,
  Badge,
  DateTime,
  Empty,
  ErrorBox,
  Field,
  Loaded,
  Notice,
  useLoad,
} from '@/components/ui';
import { api, describeError } from '@/lib/api';
import { CONFIRMATION_STATUS, LEAVE_STATUS, RATING_STATUS, leaveRule, stars } from '@/lib/feedback';
import { addDays, formatDate, todayVn, weekdayOf } from '@/lib/format';
import { ATTENDANCE_LABEL } from '@/lib/labels';
import type {
  AttendanceStatus,
  ConfirmationView,
  LeaveRequestView,
  SessionView,
  TutorRatingView,
} from '@/lib/types';

const HOUR = 3_600_000;
const when = (s: { date: string; startTime: string; endTime: string }) =>
  `${weekdayOf(s.date)}, ${formatDate(s.date)} ${s.startTime}–${s.endTime}`;

const StatusBadge = ({
  map,
  status,
}: {
  map: Record<string, [string, string]>;
  status: string;
}) => <Badge tone={map[status]?.[1] ?? 'neutral'}>{map[status]?.[0] ?? status}</Badge>;

// ---------------------------------------------------------------- leave requests (family)

/** `/parent/leave`, `/student/leave`: ask for a day off before a Session, follow the answer. */
export function FamilyLeavePage() {
  const { current } = useFamily();
  const names = useClassNames(current.id);
  const from = todayVn();
  const sessions = useLoad(
    () =>
      api.get<SessionView[]>('/sessions', { studentId: current.id, from, to: addDays(from, 28) }),
    [current.id],
  );
  const requests = useLoad(
    () => api.get<LeaveRequestView[]>('/leave-requests', { studentId: current.id }),
    [current.id],
  );
  const [now] = useState(Date.now);
  const live = new Map(
    (requests.data ?? [])
      .filter((r) => r.status === 'PENDING_PARENT' || r.status === 'ACCEPTED')
      .map((r) => [r.sessionId, r]),
  );

  return (
    <>
      <h1>Xin nghỉ học của {current.fullName}</h1>
      <p className="hint">
        Báo nghỉ <b>từ 24 giờ trở lên</b> trước giờ học: vắng có phép, không tính học phí. Báo{' '}
        <b>dưới 24 giờ</b>: trung tâm vẫn nhận đơn nhưng tính là vắng không phép (theo quy định của
        lớp). Học sinh dưới 18 tuổi tự gửi đơn thì cần phụ huynh chính xác nhận trước giờ học.
      </p>
      <h2>Đơn xin nghỉ</h2>
      <Loaded state={requests}>
        {(list) =>
          list.length === 0 ? (
            <Empty>Chưa có đơn xin nghỉ nào.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Buổi học</th>
                    <th>Lớp</th>
                    <th>Lý do</th>
                    <th>Trạng thái</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <LeaveRow
                      key={r.id}
                      request={r}
                      className={names.get(r.classId) ?? '—'}
                      onChanged={requests.reload}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loaded>
      <h2>Buổi học sắp tới</h2>
      <Loaded state={sessions}>
        {(list) => {
          const upcoming = list.filter(
            (s) => s.status === 'SCHEDULED' && new Date(s.startsAt).getTime() > now,
          );
          return upcoming.length === 0 ? (
            <Empty>Không có buổi học nào trong 4 tuần tới.</Empty>
          ) : (
            <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {upcoming.map((s) => (
                <UpcomingLeave
                  key={s.id}
                  session={s}
                  className={names.get(s.classId) ?? '—'}
                  studentId={current.id}
                  existing={live.get(s.id)}
                  now={now}
                  onSent={requests.reload}
                />
              ))}
            </ul>
          );
        }}
      </Loaded>
    </>
  );
}

function LeaveRow({
  request: r,
  className,
  onChanged,
}: {
  request: LeaveRequestView;
  className: string;
  onChanged: () => void;
}) {
  const [error, setError] = useState('');
  const act =
    (path: string, body: object = {}) =>
    async () => {
      setError('');
      try {
        await api.post(`/leave-requests/${r.id}/${path}`, body);
        onChanged();
      } catch (err) {
        setError(describeError(err));
      }
    };
  return (
    <tr>
      <td>{r.session ? when(r.session) : '—'}</td>
      <td>{className}</td>
      <td>{r.reason}</td>
      <td>
        <StatusBadge map={LEAVE_STATUS} status={r.status} />
        {(r.status === 'ACCEPTED' || r.status === 'PENDING_PARENT') && (
          <div className="hint">
            {r.late ? 'Báo dưới 24 giờ: vắng không phép' : 'Báo trước 24 giờ: vắng có phép'}
          </div>
        )}
        {r.decisionNote && <div className="hint">Ghi chú: {r.decisionNote}</div>}
        <ErrorBox error={error} />
      </td>
      <td>
        <div className="row">
          {r.canAnswer && (
            <>
              <ActionButton onClick={act('approve')}>Đồng ý cho con nghỉ</ActionButton>
              <ActionButton variant="secondary" onClick={act('reject')}>
                Không đồng ý
              </ActionButton>
            </>
          )}
          {r.canCancel && (
            <ActionButton variant="secondary" onClick={act('cancel')}>
              Rút đơn
            </ActionButton>
          )}
        </div>
      </td>
    </tr>
  );
}

function UpcomingLeave({
  session: s,
  className,
  studentId,
  existing,
  now,
  onSent,
}: {
  session: SessionView;
  className: string;
  studentId: string;
  existing?: LeaveRequestView;
  now: number;
  onSent: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const late = new Date(s.startsAt).getTime() - now < 24 * HOUR;

  async function send() {
    setError('');
    if (!reason.trim()) return setError('Nhập lý do xin nghỉ.');
    try {
      await api.post('/leave-requests', { sessionId: s.id, studentId, reason: reason.trim() });
      setOpen(false);
      setReason('');
      onSent();
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <li>
      <div className="row between">
        <span>
          {when(s)} · {className}
        </span>
        {existing ? (
          <StatusBadge map={LEAVE_STATUS} status={existing.status} />
        ) : (
          !open && (
            <button type="button" className="btn secondary small" onClick={() => setOpen(true)}>
              Xin nghỉ buổi này
            </button>
          )
        )}
      </div>
      {open && (
        <div className="card">
          <Notice tone={late ? 'warning' : 'info'}>{leaveRule(late)}</Notice>
          <Field label="Lý do xin nghỉ">
            <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="row">
            <ActionButton onClick={send}>Gửi đơn xin nghỉ</ActionButton>
            <button type="button" className="btn secondary" onClick={() => setOpen(false)}>
              Hủy
            </button>
          </div>
          <ErrorBox error={error} />
        </div>
      )}
    </li>
  );
}

// ---------------------------------------------------------------- confirmation (family)

/** `/parent/confirmations`, `/student/confirmations`: confirm or dispute within 48 hours (C6). */
export function FamilyConfirmationsPage() {
  const { current } = useFamily();
  const names = useClassNames(current.id);
  const list = useLoad(
    () => api.get<ConfirmationView[]>('/session-confirmations', { studentId: current.id }),
    [current.id],
  );
  return (
    <>
      <h1>Xác nhận buổi học của {current.fullName}</h1>
      <p className="hint">
        Sau mỗi buổi, khi gia sư đã điểm danh và ghi nội dung buổi, học sinh từ 18 tuổi hoặc phụ
        huynh chính xác nhận buổi học, hoặc gửi phản ánh trong <b>48 giờ</b>. Quá 48 giờ thì buổi tự
        được xác nhận. Phản ánh được Giáo vụ xem xét.
      </p>
      <Loaded state={list}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Chưa có buổi học nào cần xác nhận.</Empty>
          ) : (
            <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {rows.map((c) => (
                <ConfirmationItem
                  key={c.id}
                  c={c}
                  className={names.get(c.classId) ?? '—'}
                  onChanged={list.reload}
                />
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function ConfirmationItem({
  c,
  className,
  onChanged,
}: {
  c: ConfirmationView;
  className: string;
  onChanged: () => void;
}) {
  const [mode, setMode] = useState<'none' | 'confirm' | 'dispute'>('none');
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  async function confirm() {
    setError('');
    try {
      await api.post(`/session-confirmations/${c.id}/confirm`, {
        ...(score > 0 && {
          rating: { score, ...(comment.trim() && { comment: comment.trim() }) },
        }),
      });
      onChanged();
    } catch (err) {
      setError(describeError(err));
    }
  }
  async function dispute() {
    setError('');
    if (!reason.trim()) return setError('Nhập nội dung phản ánh.');
    try {
      await api.post(`/session-confirmations/${c.id}/dispute`, { reason: reason.trim() });
      onChanged();
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <li>
      <div className="row between">
        <span>
          {when(c.session)} · {className}
          {c.attendance && <> · {ATTENDANCE_LABEL[c.attendance]}</>}
        </span>
        <StatusBadge map={CONFIRMATION_STATUS} status={c.status} />
      </div>
      {c.status === 'PENDING' && (
        <p className="hint">
          Hạn xác nhận: <DateTime value={c.dueAt} />
        </p>
      )}
      {c.disputeReason && <p className="hint">Phản ánh: {c.disputeReason}</p>}
      {c.resolutionNote && <p className="hint">Giáo vụ trả lời: {c.resolutionNote}</p>}
      {c.rating && (
        <p className="hint">
          Đánh giá gia sư: {stars(c.rating.score)}{' '}
          <StatusBadge map={RATING_STATUS} status={c.rating.status} />
        </p>
      )}
      {c.canRespond && mode === 'none' && (
        <div className="row">
          <button type="button" className="btn primary small" onClick={() => setMode('confirm')}>
            Xác nhận buổi học
          </button>
          <button type="button" className="btn secondary small" onClick={() => setMode('dispute')}>
            Gửi phản ánh
          </button>
        </div>
      )}
      {mode === 'confirm' && (
        <div className="card">
          {c.canRate ? (
            <>
              <Field
                label="Đánh giá gia sư (không bắt buộc)"
                hint="Mỗi tháng một lần cho mỗi gia sư. Giáo vụ duyệt trước khi công khai, không hiện tên học sinh."
              >
                <select value={score} onChange={(e) => setScore(Number(e.target.value))}>
                  <option value={0}>Không đánh giá</option>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {stars(n)} ({n}/5)
                    </option>
                  ))}
                </select>
              </Field>
              {score > 0 && (
                <Field label="Nhận xét về gia sư" hint="Không bắt buộc: chỉ chấm sao cũng được">
                  <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
                </Field>
              )}
            </>
          ) : (
            <p className="hint">
              Buổi này không kèm đánh giá được: tháng này đã đánh giá gia sư, hoặc em vắng buổi này.
            </p>
          )}
          <div className="row">
            <ActionButton onClick={confirm}>Xác nhận</ActionButton>
            <button type="button" className="btn secondary" onClick={() => setMode('none')}>
              Hủy
            </button>
          </div>
        </div>
      )}
      {mode === 'dispute' && (
        <div className="card">
          <Field label="Nội dung phản ánh">
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="row">
            <ActionButton variant="danger" onClick={dispute}>
              Gửi phản ánh
            </ActionButton>
            <button type="button" className="btn secondary" onClick={() => setMode('none')}>
              Hủy
            </button>
          </div>
        </div>
      )}
      <ErrorBox error={error} />
    </li>
  );
}

// ---------------------------------------------------------------- the centre's queues

const ATTENDANCE: AttendanceStatus[] = ['PRESENT', 'LATE', 'EXCUSED', 'ABSENT'];

/** `/admin/disputes` (Staff, Admin): open disputes; uphold (optionally correcting) or dismiss. */
export function DisputeQueuePage() {
  const list = useLoad(
    () => api.get<ConfirmationView[]>('/session-confirmations', { status: 'DISPUTED' }),
    [],
  );
  return (
    <>
      <h1>Phản ánh sau buổi học</h1>
      <p className="hint">
        Buổi đang bị phản ánh thì công của gia sư chưa được chi (docs/08 C6). Phản ánh đúng: sửa
        điểm danh nếu cần (học phí và công được điều chỉnh tự động). Không đúng: bác bỏ kèm lý do.
      </p>
      <Loaded state={list}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Không có phản ánh nào đang chờ xử lý.</Empty>
          ) : (
            <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {rows.map((c) => (
                <DisputeItem key={c.id} c={c} onDone={list.reload} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function DisputeItem({ c, onDone }: { c: ConfirmationView; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [attendance, setAttendance] = useState<AttendanceStatus | ''>('');
  const [error, setError] = useState('');
  const resolve = (decision: 'UPHOLD' | 'DISMISS') => async () => {
    setError('');
    if (!note.trim()) return setError('Nhập ghi chú xử lý (gia đình sẽ thấy).');
    try {
      await api.post(`/session-confirmations/${c.id}/resolve`, {
        decision,
        note: note.trim(),
        ...(decision === 'UPHOLD' && attendance && { attendance }),
      });
      onDone();
    } catch (err) {
      setError(describeError(err));
    }
  };
  return (
    <li className="card">
      <p>
        <b>{c.studentName ?? 'Học sinh'}</b> · {when(c.session)}
        {c.attendance && <> · Điểm danh: {ATTENDANCE_LABEL[c.attendance]}</>}
      </p>
      <p>Phản ánh: {c.disputeReason}</p>
      {c.respondedAt && (
        <p className="hint">
          Gửi lúc <DateTime value={c.respondedAt} />
        </p>
      )}
      <Field label="Ghi chú xử lý">
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label="Sửa điểm danh (khi phản ánh đúng)">
        <select
          value={attendance}
          onChange={(e) => setAttendance(e.target.value as AttendanceStatus | '')}
        >
          <option value="">Giữ nguyên</option>
          {ATTENDANCE.map((s) => (
            <option key={s} value={s}>
              {ATTENDANCE_LABEL[s]}
            </option>
          ))}
        </select>
      </Field>
      <div className="row">
        <ActionButton onClick={resolve('UPHOLD')}>Phản ánh đúng</ActionButton>
        <ActionButton variant="secondary" onClick={resolve('DISMISS')}>
          Bác bỏ phản ánh
        </ActionButton>
      </div>
      <ErrorBox error={error} />
    </li>
  );
}

/** `/admin/ratings` (Staff, Admin): ratings of Tutors waiting to be made public (BR-TU-05). */
export function RatingQueuePage() {
  const list = useLoad(
    () => api.get<TutorRatingView[]>('/tutor-ratings', { status: 'PENDING' }),
    [],
  );
  return (
    <>
      <h1>Duyệt đánh giá gia sư</h1>
      <p className="hint">
        Đánh giá được duyệt sẽ hiện trên hồ sơ công khai của gia sư, không kèm tên học sinh.
      </p>
      <Loaded state={list}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Không có đánh giá nào chờ duyệt.</Empty>
          ) : (
            <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {rows.map((r) => (
                <RatingItem key={r.id} r={r} onDone={list.reload} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function RatingItem({ r, onDone }: { r: TutorRatingView; onDone: () => void }) {
  const [error, setError] = useState('');
  const act = (path: 'approve' | 'reject') => async () => {
    setError('');
    try {
      await api.post(`/tutor-ratings/${r.id}/${path}`, {});
      onDone();
    } catch (err) {
      setError(describeError(err));
    }
  };
  return (
    <li className="card">
      <p>
        <b>{stars(r.score)}</b> ({r.score}/5) · tháng {r.month.slice(5)}/{r.month.slice(0, 4)} · từ{' '}
        {r.studentName ?? 'học sinh'}
      </p>
      {r.comment ? <p>“{r.comment}”</p> : <p className="hint">Chỉ chấm sao, không có nhận xét.</p>}
      <div className="row">
        <ActionButton onClick={act('approve')}>Duyệt, công khai</ActionButton>
        <ActionButton variant="secondary" onClick={act('reject')}>
          Không duyệt
        </ActionButton>
      </div>
      <ErrorBox error={error} />
    </li>
  );
}
