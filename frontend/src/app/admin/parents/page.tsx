'use client';
/**
 * "Duyệt phụ huynh" (docs/hoc-sinh-phu-huynh.md G1, Q1a), Admin and Staff: Parents who signed up
 * on their own wait here until the centre checks they really are the family's (e.g. calls the
 * phone they gave). A paying primary Parent must be verified before the child's first paid
 * enrollment (PARENT_NOT_VERIFIED). Parents the centre or a Tutor entered are verified already.
 */
import { useState } from 'react';
import { AccountInfo } from '@/components/account-info';
import { formatPhone, useProvinceName } from '@/components/contact-fields';
import { ListToolbar, SearchBox, useDebounced } from '@/components/search-box';
import {
  Badge,
  Confirm,
  DateText,
  Empty,
  ErrorBox,
  Field,
  Loaded,
  Notice,
  PageHead,
  useLoad,
} from '@/components/ui';
import { api, describeError } from '@/lib/api';
import { ageOn } from '@/lib/format';
import type { Page, ParentVerification, UserView } from '@/lib/types';

interface ParentRow {
  id: string;
  userId: string | null;
  fullName: string;
  phone: string;
  email: string | null;
  provinceCode: number | null;
  verification: ParentVerification;
  rejectionReason: string | null;
  reviewedAt: string | null;
  createdAt: string;
  children: {
    id: string;
    code: string | null;
    fullName: string;
    dob: string;
    isPrimary: boolean;
    hasAccount: boolean;
  }[];
}

const STATUS_LABEL: Record<ParentVerification, [string, string]> = {
  PENDING: ['Chờ duyệt', 'amber'],
  VERIFIED: ['Đã duyệt', 'green'],
  REJECTED: ['Không được duyệt', 'red'],
};

export default function ParentVerificationPage() {
  const provinceName = useProvinceName();
  const [status, setStatus] = useState<ParentVerification>('PENDING');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useLoad(async () => {
    const page = await api.get<Page<ParentRow>>('/parents/verifications', {
      status,
      q: q || undefined,
      pageSize: 100,
    });
    const ids = page.items.map((p) => p.userId).filter((id): id is string => Boolean(id));
    // The account (status, e-mail) for "Xem thông tin".
    const accounts = ids.length
      ? await api
          .get<UserView[]>('/users', { role: 'PARENT', ids: ids.join(',') })
          .catch(() => [] as UserView[])
      : [];
    return { page, accounts: new Map(accounts.map((u) => [u.id, u])) };
  }, [status, q]);
  const [viewing, setViewing] = useState<UserView | null>(null);
  const [verifying, setVerifying] = useState<ParentRow | null>(null);
  const [rejecting, setRejecting] = useState<ParentRow | null>(null);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function review(
    p: ParentRow,
    body: { decision: 'VERIFY' } | { decision: 'REJECT'; reason: string },
  ) {
    setError('');
    setMessage('');
    try {
      await api.post(`/parents/${p.id}/review`, body);
      setMessage(
        body.decision === 'VERIFY'
          ? `Đã duyệt phụ huynh ${p.fullName}. Con của phụ huynh này ghi danh được lớp có thu phí.`
          : `Đã từ chối phụ huynh ${p.fullName}. Phụ huynh thấy lý do ở trang Gia đình.`,
      );
      list.reload();
    } catch (err) {
      setError(describeError(err, { 409: 'Phụ huynh này đã được xử lý rồi.' }));
      list.reload();
    }
  }

  return (
    <>
      <PageHead
        title="Duyệt phụ huynh"
        sub="Phụ huynh tự đăng ký cần được trung tâm xác minh (ví dụ gọi vào số điện thoại đã khai) trước lần ghi danh có thu phí đầu tiên của con. Phụ huynh do trung tâm hoặc gia sư nhập đã được duyệt sẵn."
      />
      {message && <Notice tone="success">{message}</Notice>}
      <ErrorBox error={error} />
      <ListToolbar
        filters={
          <Field label="Trạng thái">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as ParentVerification)}
            >
              <option value="PENDING">Chờ duyệt</option>
              <option value="REJECTED">Không được duyệt</option>
              <option value="VERIFIED">Đã duyệt</option>
            </select>
          </Field>
        }
        search={
          <SearchBox
            value={search}
            onChange={setSearch}
            label="Tìm phụ huynh"
            placeholder="Tên, số điện thoại, email, tên hoặc mã HS của con"
          />
        }
      />
      <Loaded state={list}>
        {({ page, accounts }) =>
          page.items.length === 0 ? (
            <Empty>
              {status === 'PENDING'
                ? 'Không có phụ huynh nào chờ duyệt.'
                : 'Không có phụ huynh nào.'}
            </Empty>
          ) : (
            <div className="stack">
              {page.total > page.items.length && (
                <p className="hint">
                  Đang hiện {page.items.length}/{page.total}. Dùng ô tìm kiếm để thu hẹp.
                </p>
              )}
              {page.items.map((p) => {
                const account = p.userId ? accounts.get(p.userId) : undefined;
                return (
                  <section key={p.id} className="card stack" aria-label={p.fullName}>
                    <div className="row between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
                      <div>
                        <h2 style={{ margin: 0 }}>
                          {p.fullName}{' '}
                          <Badge tone={STATUS_LABEL[p.verification][1]}>
                            {STATUS_LABEL[p.verification][0]}
                          </Badge>
                        </h2>
                        <p className="hint" style={{ margin: 0 }}>
                          SĐT {formatPhone(p.phone)} · Email {p.email ?? account?.email ?? '—'} ·{' '}
                          {provinceName(p.provinceCode)} · đăng ký <DateText value={p.createdAt} />
                        </p>
                      </div>
                      <div className="row">
                        {account && (
                          <button
                            className="btn secondary small"
                            onClick={() => setViewing(account)}
                          >
                            Xem thông tin
                          </button>
                        )}
                        {p.verification !== 'VERIFIED' && (
                          <button className="btn small" onClick={() => setVerifying(p)}>
                            Duyệt
                          </button>
                        )}
                        {p.verification === 'PENDING' && (
                          <button
                            className="btn danger small"
                            onClick={() => {
                              setReason('');
                              setRejecting(p);
                            }}
                          >
                            Từ chối
                          </button>
                        )}
                      </div>
                    </div>
                    {p.rejectionReason && (
                      <p className="hint" style={{ margin: 0 }}>
                        Lý do từ chối: {p.rejectionReason}
                      </p>
                    )}
                    {p.children.length ? (
                      <ul className="plain-list">
                        {p.children.map((c) => (
                          <li key={c.id}>
                            {c.code && <span className="hint">{c.code}</span>} {c.fullName} ·{' '}
                            {ageOn(c.dob)} tuổi
                            {c.isPrimary ? ' · phụ huynh chính' : ' · phụ huynh phụ'}
                            {c.hasAccount
                              ? ' · con có tài khoản riêng'
                              : ' · con chưa có tài khoản'}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="hint" style={{ margin: 0 }}>
                        Chưa liên kết với học sinh nào.
                      </p>
                    )}
                  </section>
                );
              })}
            </div>
          )
        }
      </Loaded>
      {viewing && <AccountInfo key={viewing.id} user={viewing} onClose={() => setViewing(null)} />}

      <Confirm
        open={verifying !== null}
        title={`Duyệt phụ huynh ${verifying?.fullName ?? ''}?`}
        confirmLabel="Duyệt"
        onCancel={() => setVerifying(null)}
        onConfirm={async () => {
          const p = verifying!;
          setVerifying(null);
          await review(p, { decision: 'VERIFY' });
        }}
      >
        <p>
          Bạn đã xác minh người này đúng là phụ huynh của các con được liên kết (ví dụ đã gọi số{' '}
          {formatPhone(verifying?.phone)}). Sau khi duyệt, con ghi danh được lớp có thu phí với phụ
          huynh này là người thanh toán.
        </p>
      </Confirm>
      <Confirm
        open={rejecting !== null}
        title={`Từ chối phụ huynh ${rejecting?.fullName ?? ''}?`}
        confirmLabel="Từ chối"
        onCancel={() => setRejecting(null)}
        onConfirm={async () => {
          const p = rejecting!;
          setRejecting(null);
          if (!reason.trim()) return setError('Hãy ghi lý do từ chối để phụ huynh biết.');
          await review(p, { decision: 'REJECT', reason: reason.trim() });
        }}
      >
        <Field label="Lý do (phụ huynh sẽ thấy)">
          <textarea
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </Confirm>
    </>
  );
}
