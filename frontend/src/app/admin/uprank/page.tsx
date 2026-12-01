'use client';
/**
 * "Duyệt Up Rank" (docs/11 §6, S5), Admin only: every hired Tutor below the top rank with the
 * conditions counted since their last rank change (seniority, ratings, violations,
 * responsibility) and the families' feedback. The eligible ones come first; "Duyệt Up Rank"
 * raises the rank by one (the code's prefix changes, the new rate applies from next month).
 */
import Link from 'next/link';
import { useState } from 'react';
import { ListToolbar, SearchBox, useDebounced } from '@/components/search-box';
import { rankStep, UpRankConditions } from '@/components/uprank';
import {
  Badge,
  Confirm,
  Empty,
  ErrorBox,
  Field,
  Loaded,
  Notice,
  PageHead,
  useLoad,
} from '@/components/ui';
import { formatPhone } from '@/components/contact-fields';
import { api, describeError } from '@/lib/api';
import { formatMoney, formatPeriod } from '@/lib/format';
import { RANK_LABEL, RANK_RATE_PER_HOUR, type TutorProfileView } from '@/lib/tutors';
import type { UserView } from '@/lib/types';
import type { UpRankRow } from '@/lib/uprank';

type Show = 'ELIGIBLE' | 'WAITING' | 'ALL';

export default function UpRankPage() {
  const [show, setShow] = useState<Show>('ELIGIBLE');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useLoad(async () => {
    // E-mails are the account's (identity-service): matches go as orIds, as on "Quản lý vi phạm".
    const byEmail = q
      ? await api.get<UserView[]>('/users', { role: 'TUTOR', q }).catch(() => [] as UserView[])
      : [];
    const rows = await api.get<UpRankRow[]>('/tutors/up-rank', {
      q: q || undefined,
      orIds: byEmail.length
        ? byEmail
            .slice(0, 200)
            .map((u) => u.id)
            .join(',')
        : undefined,
    });
    const accounts = rows.length
      ? await api
          .get<UserView[]>('/users', { role: 'TUTOR', ids: rows.map((r) => r.tutorId).join(',') })
          .catch(() => [] as UserView[])
      : [];
    return { rows, emails: new Map(accounts.map((u) => [u.id, u.email])) };
  }, [q]);
  const [approving, setApproving] = useState<UpRankRow | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  return (
    <>
      <PageHead
        title="Duyệt Up Rank"
        sub="Hệ thống tự xét điều kiện từ lần đổi cấp gần nhất (hoặc ngày nhận); Admin duyệt. Lên cấp chỉ đổi tiền tố mã, đơn giá mới áp dụng từ tháng sau."
      />
      {message && <Notice tone="success">{message}</Notice>}
      <ErrorBox error={error} />
      <ListToolbar
        filters={
          <Field label="Hiển thị">
            <select value={show} onChange={(e) => setShow(e.target.value as Show)}>
              <option value="ELIGIBLE">Đủ điều kiện</option>
              <option value="WAITING">Chưa đủ điều kiện</option>
              <option value="ALL">Tất cả</option>
            </select>
          </Field>
        }
        search={
          <SearchBox
            value={search}
            onChange={setSearch}
            label="Tìm gia sư"
            placeholder="Mã GS, tên, số điện thoại, email"
          />
        }
      />
      <Loaded state={list}>
        {({ rows, emails }) => {
          const shown = rows.filter((r) =>
            show === 'ALL' ? true : show === 'ELIGIBLE' ? r.check.eligible : !r.check.eligible,
          );
          if (!shown.length)
            return (
              <Empty>
                {show === 'ELIGIBLE'
                  ? 'Chưa có gia sư nào đủ điều kiện lên cấp.'
                  : 'Không có gia sư nào.'}
              </Empty>
            );
          return (
            <div className="stack">
              {shown.map((r) => (
                <section
                  key={r.tutorId}
                  className="card stack"
                  aria-label={r.displayName ?? r.code}
                >
                  <div className="row between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div>
                      <h2 style={{ margin: 0 }}>
                        <span className="hint">{r.code}</span> {r.displayName ?? '—'}{' '}
                        {r.check.eligible ? (
                          <Badge tone="green">Đủ điều kiện</Badge>
                        ) : (
                          <Badge tone="neutral">Chưa đủ</Badge>
                        )}
                      </h2>
                      <p className="hint" style={{ margin: 0 }}>
                        {rankStep(r.check)}
                        {r.nextCode && ` · mã mới ${r.nextCode}`} · SĐT {formatPhone(r.phone)} ·
                        Email {emails.get(r.tutorId) ?? '—'}
                      </p>
                    </div>
                    <div className="row">
                      <Link className="btn secondary small" href={`/admin/tutors/${r.tutorId}`}>
                        Xem thông tin
                      </Link>
                      <button
                        className="btn small"
                        disabled={!r.check.eligible}
                        title={r.check.eligible ? undefined : 'Chưa đủ điều kiện'}
                        onClick={() => setApproving(r)}
                      >
                        Duyệt Up Rank
                      </button>
                    </div>
                  </div>
                  <UpRankConditions check={r.check} since={r.since} />
                  <details>
                    <summary>Nhận xét của phụ huynh / học sinh ({r.ratings.length})</summary>
                    {r.ratings.length ? (
                      <ul className="stack" style={{ marginTop: '0.5rem' }}>
                        {r.ratings.map((x) => (
                          <li key={x.ratingId}>
                            <span aria-label={`${x.score} sao`}>{'★'.repeat(x.score)}</span>{' '}
                            <span className="hint">({formatPeriod(x.month)})</span>{' '}
                            {x.comment ?? <span className="hint">Chỉ chấm sao</span>}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="hint">Chưa có đánh giá được duyệt trong khoảng này.</p>
                    )}
                  </details>
                </section>
              ))}
            </div>
          );
        }}
      </Loaded>

      <Confirm
        open={approving !== null}
        title={`Duyệt Up Rank cho ${approving?.displayName ?? 'gia sư'}?`}
        confirmLabel="Duyệt Up Rank"
        onCancel={() => setApproving(null)}
        onConfirm={async () => {
          const r = approving!;
          setApproving(null);
          setError('');
          setMessage('');
          try {
            const { data } = await api.post<TutorProfileView>(`/tutors/${r.tutorId}/up-rank`, {});
            setMessage(
              `Đã nâng ${data.displayName ?? ''} lên ${RANK_LABEL[data.rank!]}, mã mới ${data.code}. Đơn giá mới áp dụng từ tháng sau.`,
            );
            list.reload();
          } catch (err) {
            setError(describeError(err));
          }
        }}
      >
        {approving?.check.to && (
          <p>
            {rankStep(approving.check)}: mã {approving.code} → {approving.nextCode}. Đơn giá{' '}
            {formatMoney(RANK_RATE_PER_HOUR[approving.check.to])}/giờ áp dụng từ tháng sau; lớp có
            đơn giá riêng giữ nguyên.
          </p>
        )}
      </Confirm>
    </>
  );
}
