'use client';
/**
 * "Xem thông tin" of a Tutor (docs/11 §8): read-only, for the Admin and Staff. Personal info, the
 * code and rank, credentials with their files, subjects, areas, free slots, current Classes,
 * ratings, review history, violations, and (Admin only) the bank account, masked. The Admin may
 * raise the rank by one ("Lên rank") or disable the account ("Vô hiệu hóa"); Staff never see pay
 * or bank data and change nothing here.
 */
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import {
  Badge,
  Confirm,
  DateText,
  DateTime,
  Empty,
  ErrorBox,
  Field,
  Loaded,
  Notice,
  useLoad,
} from '@/components/ui';
import { formatPhone, useProvinceName } from '@/components/contact-fields';
import { AreaList } from '@/components/locations';
import { ApiError, api, describeError, downloadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { TutorPublicProfile } from '@/lib/discovery';
import { formatDate, formatMoney, formatPeriod, WEEKDAY_LABEL } from '@/lib/format';
import {
  CREDENTIAL_LABEL,
  DECISION_LABEL,
  gradesLabel,
  ITEM_STATUS,
  KIND_LABEL,
  PROFILE_STATUS,
  RANK_LABEL,
  RANK_RATE_PER_HOUR,
  type TutorProfileView,
  type TutorRank,
} from '@/lib/tutors';
import type { ClassView, UserView } from '@/lib/types';
import type { CentreViolation } from '@/lib/violations';
import { RecordDialog, ViolationTable } from '@/components/violations';
import { rankStep, UpRankConditions } from '@/components/uprank';
import type { UpRankRow } from '@/lib/uprank';

const NEXT_RANK: Record<TutorRank, TutorRank | null> = { C: 'TC', TC: 'TT', TT: null };
const ACCOUNT_STATUS: Record<UserView['status'], [string, string]> = {
  ACTIVE: ['Đang hoạt động', 'green'],
  PENDING: ['Chờ kích hoạt', 'amber'],
  DISABLED: ['Đã vô hiệu hóa', 'red'],
};

interface MaskedBankAccount {
  account: {
    bankBin: string;
    accountNumberMasked: string;
    accountName: string | null;
    status: 'ACTIVE' | 'MASKED';
  } | null;
}

/** A null instead of an error when the resource does not exist (e.g. not VERIFIED yet). */
const orNull = <T,>(p: Promise<T>) =>
  p.catch((err) => {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  });

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="row">
      <span className="hint" style={{ minWidth: '10rem' }}>
        {label}
      </span>
      <span>{children ?? '—'}</span>
    </div>
  );
}

export default function TutorInfoPage() {
  const { id } = useParams<{ id: string }>();
  const isAdmin = useAuth().session?.role === 'ADMIN';
  const provinceName = useProvinceName();
  const profile = useLoad(() => api.get<TutorProfileView>(`/tutors/${id}`), [id]);
  const account = useLoad(
    () => api.get<UserView[]>('/users', { ids: id }).then((list) => list[0] ?? null),
    [id],
  );
  const pub = useLoad(() => orNull(api.get<TutorPublicProfile>(`/tutors/directory/${id}`)), [id]);
  const classes = useLoad(
    () =>
      api
        .get<ClassView[]>('/classes')
        .then((list) => list.filter((c) => c.tutorId === id && c.status === 'OPEN')),
    [id],
  );
  const banks = useLoad(
    () =>
      isAdmin
        ? api.get<{ bin: string; shortName: string }[]>('/billing/banks')
        : Promise.resolve([]),
    [isAdmin],
  );
  const bank = useLoad(
    () =>
      isAdmin
        ? api.get<MaskedBankAccount>(`/billing/bank-accounts/tutors/${id}`)
        : Promise.resolve(null),
    [id, isAdmin],
  );
  const violations = useLoad(
    () =>
      api.get<{ violations: CentreViolation[]; alerts: CentreViolation[] }>('/tutors/violations', {
        tutorId: id,
      }),
    [id],
  );
  // The up-rank conditions (docs/11 §6): Admin only, as the queue is.
  const upRank = useLoad(
    () =>
      isAdmin
        ? api.get<{ candidate: UpRankRow | null }>(`/tutors/${id}/up-rank`)
        : Promise.resolve(null),
    [id, isAdmin],
  );
  const [recording, setRecording] = useState(false);
  const [confirm, setConfirm] = useState<'rank' | 'disable' | null>(null);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const p = profile.data;
  const next = p?.rank ? NEXT_RANK[p.rank] : null;
  const user = account.data;

  return (
    <>
      <p>
        <Link href="/admin">← Danh sách gia sư</Link>
      </p>
      <Loaded state={profile}>
        {(p) => (
          <>
            <div className="row between">
              <h1 style={{ margin: 0 }}>
                {p.displayName ?? '(chưa đặt tên)'}{' '}
                <Badge tone={PROFILE_STATUS[p.status][1]}>{PROFILE_STATUS[p.status][0]}</Badge>
              </h1>
              {isAdmin && (
                <div className="row">
                  <button
                    className="btn small"
                    disabled={!next}
                    title={
                      !p.rank
                        ? 'Gia sư chưa được nhận'
                        : !next
                          ? 'Đã ở cấp cao nhất'
                          : `Lên ${RANK_LABEL[next]}`
                    }
                    onClick={() => setConfirm('rank')}
                  >
                    Lên rank
                  </button>
                  <button
                    className="btn secondary small"
                    disabled={user?.status !== 'ACTIVE'}
                    onClick={() => setConfirm('disable')}
                  >
                    Vô hiệu hóa
                  </button>
                </div>
              )}
            </div>
            {message && <Notice tone="success">{message}</Notice>}
            <ErrorBox error={error} />

            <section className="card stack" aria-label="Thông tin cá nhân">
              <h2 style={{ marginTop: 0 }}>Thông tin cá nhân</h2>
              <Row label="Mã GS">{p.code}</Row>
              <Row label="Cấp độ">
                {p.rank
                  ? `${RANK_LABEL[p.rank]}${isAdmin ? ` (${formatMoney(RANK_RATE_PER_HOUR[p.rank])}/giờ)` : ''}`
                  : 'Chưa được nhận'}
              </Row>
              <Row label="Ngày nhận">
                <DateText value={p.hiredAt} />
              </Row>
              <Row label="Loại hồ sơ">{p.kind ? KIND_LABEL[p.kind] : null}</Row>
              <Row label="Trường">
                {p.school ? `${p.school} (${p.schoolCountry ?? '—'})` : null}
              </Row>
              <Row label="Số điện thoại">{formatPhone(p.phone)}</Row>
              <Row label="Email">{user?.email}</Row>
              <Row label="Tỉnh/thành">{provinceName(p.provinceCode)}</Row>
              <Row label="Tài khoản">
                {user ? (
                  <Badge tone={ACCOUNT_STATUS[user.status][1]}>
                    {ACCOUNT_STATUS[user.status][0]}
                  </Badge>
                ) : null}
              </Row>
              {p.gpa !== null && (
                <Row label="GPA">
                  {p.gpa}/{p.gpaScale}
                </Row>
              )}
              {p.bio && <Row label="Giới thiệu">{p.bio}</Row>}
            </section>

            {isAdmin && upRank.data?.candidate && (
              <section className="card stack" aria-label="Điều kiện lên cấp">
                <div className="row between">
                  <h2 style={{ margin: 0 }}>
                    Điều kiện lên cấp ({rankStep(upRank.data.candidate.check)})
                  </h2>
                  <Link className="btn secondary small" href="/admin/uprank">
                    Duyệt Up Rank
                  </Link>
                </div>
                <UpRankConditions
                  check={upRank.data.candidate.check}
                  since={upRank.data.candidate.since}
                />
              </section>
            )}

            {p.codeHistory && p.codeHistory.length > 0 && (
              <section className="card stack" aria-label="Lịch sử mã">
                <h2 style={{ marginTop: 0 }}>Lịch sử mã và cấp độ</h2>
                <ul>
                  {p.codeHistory.map((c) => (
                    <li key={`${c.code}-${c.createdAt}`}>
                      <DateTime value={c.createdAt} />: <b>{c.code}</b> ({RANK_LABEL[c.rank]},{' '}
                      {c.change === 'HIRED' ? 'nhận vào' : 'lên cấp'}; đơn giá từ{' '}
                      {formatPeriod(c.payFrom)}){c.reason && ` – ${c.reason}`}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="card stack" aria-label="Minh chứng">
              <h2 style={{ marginTop: 0 }}>Minh chứng</h2>
              {p.credentials.length === 0 && <Empty>Không có.</Empty>}
              <ul className="stack">
                {p.credentials.map((c) => (
                  <li key={c.id}>
                    <b>{CREDENTIAL_LABEL[c.kind]}</b>: {c.title}, {c.issuer} ({c.country})
                    {c.issuedOn && `, cấp ${formatDate(c.issuedOn)}`}
                    {c.expiresOn && `, hết hạn ${formatDate(c.expiresOn)}`}{' '}
                    <Badge tone={ITEM_STATUS[c.status][1]}>{ITEM_STATUS[c.status][0]}</Badge>{' '}
                    {c.file && (
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() =>
                          downloadFile(
                            `/tutors/${id}/credentials/${c.id}/file`,
                            c.file!.name,
                          ).catch((e) => setError(describeError(e)))
                        }
                      >
                        Tải tệp
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <section className="card stack" aria-label="Môn, khu vực, giờ rảnh">
              <h2 style={{ marginTop: 0 }}>Môn dạy, khu vực, giờ rảnh</h2>
              <Row label="Môn">
                {p.subjects
                  .map((s) => `${s.subject} (${gradesLabel(s)}, ${ITEM_STATUS[s.status][0]})`)
                  .join('; ') || null}
              </Row>
              <Row label="Khu vực">
                <AreaList areas={p.areas} />
              </Row>
              <Row label="Giờ dạy được">
                {p.availability
                  .map((a) => `${WEEKDAY_LABEL[a.weekday]} ${a.startTime}–${a.endTime}`)
                  .join('; ') || null}
              </Row>
              <Row label="Giờ còn trống">
                {pub.data?.freeSlots.length
                  ? pub.data.freeSlots
                      .slice(0, 12)
                      .map((s) => `${formatDate(s.date)} ${s.startTime}–${s.endTime}`)
                      .join('; ')
                  : null}
              </Row>
            </section>

            <section className="card stack" aria-label="Lớp đang dạy">
              <h2 style={{ marginTop: 0 }}>Lớp đang dạy</h2>
              <Loaded state={classes}>
                {(list) =>
                  list.length === 0 ? (
                    <Empty>Không có lớp nào đang mở.</Empty>
                  ) : (
                    <ul>
                      {list.map((c) => (
                        <li key={c.id}>
                          {c.name} ({c.subject}){c.kind === 'TRIAL' && ' – học thử'}
                        </li>
                      ))}
                    </ul>
                  )
                }
              </Loaded>
            </section>

            <section className="card stack" aria-label="Đánh giá">
              <h2 style={{ marginTop: 0 }}>Đánh giá</h2>
              {pub.data ? (
                <>
                  <Row label="Điểm trung bình">
                    {pub.data.stats.averageRating !== null
                      ? `${pub.data.stats.averageRating.toFixed(1)} / 5 (${pub.data.stats.ratingCount} đánh giá)`
                      : 'Chưa có'}
                  </Row>
                  <Row label="Đã dạy">
                    {pub.data.stats.sessionsTaught} buổi, {pub.data.stats.studentsTaught} học sinh
                  </Row>
                  <ul>
                    {(pub.data.ratings ?? []).map((r, i) => (
                      <li key={i}>
                        {'★'.repeat(r.score)} ({formatPeriod(r.month)})
                        {r.comment && `: ${r.comment}`}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <Empty>Chưa có đánh giá nào.</Empty>
              )}
            </section>

            <section className="card stack" aria-label="Lịch sử duyệt">
              <h2 style={{ marginTop: 0 }}>Lịch sử duyệt</h2>
              {p.reviews && p.reviews.length > 0 ? (
                <ul>
                  {p.reviews.map((r, i) => (
                    <li key={i}>
                      <DateTime value={r.createdAt} />: {DECISION_LABEL[r.decision]}
                      {r.reason && ` – ${r.reason}`}
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>Chưa có quyết định nào.</Empty>
              )}
            </section>

            <section className="card stack" aria-label="Vi phạm">
              <div className="row between">
                <h2 style={{ margin: 0 }}>Vi phạm</h2>
                {p.code && (
                  <button className="btn secondary small" onClick={() => setRecording(true)}>
                    Ghi nhận vi phạm
                  </button>
                )}
              </div>
              <Loaded state={violations}>
                {(v) =>
                  v.violations.length === 0 ? (
                    <Empty>Chưa có vi phạm nào được ghi nhận.</Empty>
                  ) : (
                    <>
                      {v.alerts.length > 0 && (
                        <Notice tone="warning">
                          Gia sư đang có {v.alerts.length} cảnh báo cho thôi việc. Xem xét ở{' '}
                          <Link href="/admin/violations">Quản lý vi phạm</Link>.
                        </Notice>
                      )}
                      <ViolationTable rows={v.violations} showTutor={false} />
                    </>
                  )
                }
              </Loaded>
            </section>

            {isAdmin && (
              <section className="card stack" aria-label="Tài khoản ngân hàng">
                <h2 style={{ marginTop: 0 }}>Tài khoản ngân hàng</h2>
                <Loaded state={bank}>
                  {(b) =>
                    b?.account ? (
                      <>
                        <Row label="Ngân hàng">
                          {banks.data?.find((x) => x.bin === b.account!.bankBin)?.shortName ??
                            b.account.bankBin}
                        </Row>
                        <Row label="Số tài khoản">{b.account.accountNumberMasked}</Row>
                        <Row label="Chủ tài khoản">{b.account.accountName}</Row>
                        {b.account.status === 'MASKED' && (
                          <p className="hint">Gia sư đã rút đồng ý: không chuyển tiền được.</p>
                        )}
                      </>
                    ) : (
                      <Empty>Gia sư chưa khai tài khoản ngân hàng.</Empty>
                    )
                  }
                </Loaded>
              </section>
            )}
          </>
        )}
      </Loaded>

      {recording && (
        <RecordDialog
          tutorId={id}
          onClose={() => setRecording(false)}
          onDone={() => {
            setRecording(false);
            setMessage('Đã ghi nhận vi phạm. Gia sư có 3 ngày để giải trình.');
            violations.reload();
          }}
        />
      )}

      <Confirm
        open={confirm === 'rank'}
        title={`Nâng ${p?.displayName ?? 'gia sư'} lên ${next ? RANK_LABEL[next] : ''}?`}
        confirmLabel="Lên rank"
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          setConfirm(null);
          setError('');
          setMessage('');
          try {
            const { data } = await api.post<TutorProfileView>(`/tutors/${id}/rank-up`, {
              reason: reason.trim() || undefined,
            });
            profile.setData(data);
            upRank.reload();
            setReason('');
            setMessage(
              `Đã nâng lên ${RANK_LABEL[data.rank!]}, mã mới ${data.code}. Đơn giá mới áp dụng từ tháng sau.`,
            );
          } catch (err) {
            setError(describeError(err));
          }
        }}
      >
        <p>
          Chỉ đổi tiền tố của mã, 5 chữ số giữ nguyên. Đơn giá{' '}
          {next && `${formatMoney(RANK_RATE_PER_HOUR[next])}/giờ`} áp dụng từ tháng sau; lớp có đơn
          giá riêng giữ nguyên.
        </p>
        <Field label="Lý do (không bắt buộc)">
          <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Confirm>

      <Confirm
        open={confirm === 'disable'}
        title={`Vô hiệu hóa ${user?.email ?? 'gia sư'}?`}
        confirmLabel="Vô hiệu hóa"
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          setConfirm(null);
          setError('');
          setMessage('');
          try {
            await api.patch(`/users/${id}`, { status: 'DISABLED' });
            setMessage('Đã vô hiệu hóa tài khoản.');
            account.reload();
          } catch (err) {
            const open =
              err instanceof ApiError
                ? (err.body as { openClassIds?: string[] })?.openClassIds
                : undefined;
            setError(
              open?.length
                ? `Không vô hiệu hóa được: gia sư còn ${open.length} lớp đang mở. Hãy chuyển hoặc đóng các lớp đó trước.`
                : describeError(err),
            );
          }
        }}
      >
        <p>
          Gia sư sẽ bị đăng xuất ngay và không đăng nhập được nữa. Không vô hiệu hóa được khi còn
          lớp đang mở.
        </p>
      </Confirm>
    </>
  );
}
