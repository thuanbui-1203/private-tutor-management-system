'use client';
/**
 * "Quản lý vi phạm" (docs/11 §5, S4), for the Admin and Staff: the dismissal alerts on top, then
 * every violation with the Tutor's code, name, phone and e-mail; filters by severity and status
 * on the left, the server-side search on the right. Staff and the Admin record by hand; only the
 * Admin decides on an explanation or a dismissal.
 */
import { useState } from 'react';
import { ListToolbar, SearchBox, useDebounced } from '@/components/search-box';
import { Field, Loaded, Notice, useLoad } from '@/components/ui';
import {
  DecideDialog,
  DismissalDialog,
  RecordDialog,
  ViolationTable,
} from '@/components/violations';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { UserView } from '@/lib/types';
import { penaltyText, VIOLATION_LABEL, type CentreViolation } from '@/lib/violations';

interface Listing {
  violations: CentreViolation[];
  alerts: CentreViolation[];
}

export default function ViolationsPage() {
  const isAdmin = useAuth().session?.role === 'ADMIN';
  const [severity, setSeverity] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useLoad(async () => {
    // E-mails are the account's (identity-service): matches go as orIds, and the e-mails shown
    // are looked up for exactly the listed Tutors. If identity cannot answer, e-mail shows '—'.
    const byEmail = q
      ? await api.get<UserView[]>('/users', { role: 'TUTOR', q }).catch(() => [] as UserView[])
      : [];
    const data = await api.get<Listing>('/tutors/violations', {
      severity: severity || undefined,
      status: status || undefined,
      q: q || undefined,
      orIds: byEmail.length
        ? byEmail
            .slice(0, 200)
            .map((u) => u.id)
            .join(',')
        : undefined,
    });
    const ids = [...new Set([...data.violations, ...data.alerts].map((v) => v.tutorId))];
    const accounts = ids.length
      ? await api
          .get<UserView[]>('/users', { role: 'TUTOR', ids: ids.join(',') })
          .catch(() => [] as UserView[])
      : [];
    return { ...data, emails: new Map(accounts.map((u) => [u.id, u.email])) };
  }, [severity, status, q]);
  const [deciding, setDeciding] = useState<CentreViolation | null>(null);
  const [dismissing, setDismissing] = useState<CentreViolation | null>(null);
  const [recording, setRecording] = useState(false);
  const [message, setMessage] = useState('');

  return (
    <>
      <div className="row between">
        <h1 style={{ margin: 0 }}>Quản lý vi phạm</h1>
        <button className="btn" onClick={() => setRecording(true)}>
          Ghi nhận vi phạm
        </button>
      </div>
      {message && <Notice tone="success">{message}</Notice>}
      <Loaded state={list}>
        {(data) => (
          <>
            {data.alerts.length > 0 && (
              <section
                className="card stack"
                role="alert"
                aria-label="Cảnh báo cho thôi việc"
                style={{ borderColor: 'var(--danger)', background: 'var(--danger-soft)' }}
              >
                <h2 style={{ marginTop: 0 }}>Cảnh báo cho thôi việc ({data.alerts.length})</h2>
                <p className="hint">
                  Gia sư đã chạm mức cho thôi việc theo nội quy. Hệ thống không tự vô hiệu hóa:
                  Admin xem xét, chuyển lớp và xác nhận.
                </p>
                <ul className="stack">
                  {data.alerts.map((v) => (
                    <li key={v.id} className="row between">
                      <span>
                        <b>{v.tutor?.code ?? '—'}</b> {v.tutor?.displayName ?? ''}:{' '}
                        {VIOLATION_LABEL[v.type]}, lần {v.occurrence} – {penaltyText(v)}
                      </span>
                      {isAdmin && (
                        <button className="btn danger small" onClick={() => setDismissing(v)}>
                          Xem xét
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </Loaded>
      <ListToolbar
        filters={
          <>
            <Field label="Mức độ">
              <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
                <option value="">Tất cả</option>
                <option value="LIGHT">Nhẹ</option>
                <option value="LEAVE">Nghỉ có phép</option>
                <option value="HEAVY">Nặng</option>
              </select>
            </Field>
            <Field label="Trạng thái">
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Tất cả</option>
                <option value="AWAITING_EXPLANATION">Chờ giải trình</option>
                <option value="PENDING_REVIEW">Chờ duyệt</option>
                <option value="ACCEPTED">Đã chấp nhận</option>
                <option value="REJECTED">Không chấp nhận</option>
                <option value="AUTO_PENALIZED">Tự động trừ</option>
              </select>
            </Field>
          </>
        }
        search={
          <SearchBox
            value={search}
            onChange={setSearch}
            label="Tìm vi phạm"
            placeholder="Mã GS, tên, số điện thoại, email"
          />
        }
      />
      <Loaded state={list}>
        {(data) => (
          <ViolationTable
            rows={data.violations}
            emails={data.emails}
            onDecide={isAdmin ? setDeciding : undefined}
          />
        )}
      </Loaded>

      {deciding && (
        <DecideDialog
          v={deciding}
          onClose={() => setDeciding(null)}
          onDone={(v) => {
            setDeciding(null);
            setMessage(
              v.status === 'ACCEPTED'
                ? 'Đã chấp nhận giải trình: không phạt, không tính lần vi phạm.'
                : 'Đã không chấp nhận: tiền phạt trừ vào tiền công tháng vi phạm.',
            );
            list.reload();
          }}
        />
      )}
      {dismissing && (
        <DismissalDialog
          v={dismissing}
          onClose={() => setDismissing(null)}
          onDone={(m) => {
            setDismissing(null);
            setMessage(m);
            list.reload();
          }}
        />
      )}
      {recording && (
        <RecordDialog
          onClose={() => setRecording(false)}
          onDone={() => {
            setRecording(false);
            setMessage('Đã ghi nhận vi phạm. Gia sư có 3 ngày để giải trình.');
            list.reload();
          }}
        />
      )}
    </>
  );
}
