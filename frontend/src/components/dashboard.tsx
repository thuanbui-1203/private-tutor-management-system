'use client';
/**
 * The centre's console for Staff and the Admin (docs/08 P7): requests waiting for a Tutor,
 * upcoming free trials, open disputes, overdue Invoices, Tutor profiles and ratings waiting for a
 * review, each with its count and a link to the screen where it is handled. Every service is asked
 * on its own, so one that is down only blanks its own cards.
 */
import Link from 'next/link';
import { Badge, DateText, DateTime, Empty, Loaded, Money, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import type {
  InvoicesDashboard,
  RequestsDashboard,
  SessionsDashboard,
  TutorsDashboard,
} from '@/lib/dashboard';
import { LEARNING_REQUEST_STATUS } from '@/lib/discovery';
import { formatMoney, formatPeriod } from '@/lib/format';

type State<T> = ReturnType<typeof useLoad<T>>;

function Card<T>({
  title,
  state,
  count,
  href,
  action,
  children,
}: {
  title: string;
  state: State<T>;
  count: (data: T) => number;
  href: string;
  action: string;
  children?: (data: T) => React.ReactNode;
}) {
  return (
    <section className="card" aria-label={title}>
      <h2>{title}</h2>
      <Loaded state={state}>
        {(data) => (
          <>
            <p className="big">{count(data)}</p>
            {children && <p className="hint">{children(data)}</p>}
          </>
        )}
      </Loaded>
      <Link href={href}>{action}</Link>
    </section>
  );
}

const who = (name: string | null) => name ?? 'Học sinh';
const what = (subject: string | null, grade?: number | null) =>
  [subject, grade ? `lớp ${grade}` : null].filter(Boolean).join(' ') || 'Chưa ghi môn';

export function CentreDashboard() {
  const requests = useLoad(() => api.get<RequestsDashboard>('/learning-requests/dashboard'));
  const sessions = useLoad(() => api.get<SessionsDashboard>('/sessions/dashboard'));
  const invoices = useLoad(() => api.get<InvoicesDashboard>('/billing/invoices/dashboard'));
  const tutors = useLoad(() => api.get<TutorsDashboard>('/tutors/dashboard'));

  return (
    <>
      <div className="grid" style={{ marginTop: '1rem' }}>
        <Card
          title="Yêu cầu chờ ghép gia sư"
          state={requests}
          count={(r) => r.waitingForMatch}
          href="/admin/requests"
          action="Ghép gia sư"
        >
          {(r) =>
            `${r.counts.SUBMITTED} mới gửi · ${r.counts.MATCHING} đang tìm gia sư · ${r.counts.PROPOSED} chờ gia đình chọn`
          }
        </Card>
        <Card
          title="Học thử sắp tới"
          state={sessions}
          count={(s) => s.upcomingTrials}
          href="/admin/requests"
          action="Xem yêu cầu học"
        >
          {() =>
            requests.data
              ? `${requests.data.counts.TRIAL_DONE} yêu cầu đã học thử, chờ ghi danh hoặc đổi gia sư`
              : 'Buổi học thử chưa dạy'
          }
        </Card>
        <Card
          title="Phản ánh đang mở"
          state={sessions}
          count={(s) => s.openDisputes}
          href="/admin/disputes"
          action="Xử lý phản ánh"
        >
          {(s) => `${s.leaveAwaitingParent} đơn xin nghỉ chờ phụ huynh chính đồng ý`}
        </Card>
        <Card
          title="Hóa đơn quá hạn"
          state={invoices}
          count={(i) => i.overdue}
          href="/tutor/invoices?status=OVERDUE"
          action="Xem hóa đơn quá hạn"
        >
          {(i) =>
            `Còn phải thu ${formatMoney(i.overdueOwed)} · ${i.awaitingPayment} hóa đơn chờ thanh toán`
          }
        </Card>
        <Card
          title="Hồ sơ gia sư chờ duyệt"
          state={tutors}
          count={(t) => t.waitingReview}
          href="/admin/tutors"
          action="Duyệt hồ sơ"
        >
          {(t) => `${t.verified} gia sư đã xác minh`}
        </Card>
        <Card
          title="Đánh giá chờ duyệt"
          state={sessions}
          count={(s) => s.pendingRatings}
          href="/admin/ratings"
          action="Duyệt đánh giá"
        />
      </div>

      <div className="grid" style={{ marginTop: '0.5rem' }}>
        <section className="card" aria-label="Chờ ghép lâu nhất">
          <h2>Chờ ghép lâu nhất</h2>
          <Loaded state={requests}>
            {(r) =>
              r.waiting.length === 0 ? (
                <Empty>Không có yêu cầu nào chờ ghép.</Empty>
              ) : (
                <ul className="stack">
                  {r.waiting.map((w) => (
                    <li key={w.id}>
                      <Link href={`/admin/requests/${w.id}`}>{who(w.studentName)}</Link>
                      {' · '}
                      {what(w.subject, w.grade)} <Badge>{LEARNING_REQUEST_STATUS[w.status]}</Badge>
                      <div className="hint">
                        Gửi lúc <DateTime value={w.createdAt} />
                      </div>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </section>

        <section className="card" aria-label="Lịch học thử">
          <h2>Lịch học thử</h2>
          <Loaded state={sessions}>
            {(s) =>
              s.nextTrials.length === 0 ? (
                <Empty>Không có buổi học thử nào sắp tới.</Empty>
              ) : (
                <ul className="stack">
                  {s.nextTrials.map((t) => {
                    const req = requests.data?.trials.find((x) => x.trialClassId === t.classId);
                    return (
                      <li key={t.id}>
                        <DateTime value={t.startsAt} />
                        {' · '}
                        {req ? (
                          <Link href={`/admin/requests/${req.requestId}`}>
                            {who(req.studentName)} ({what(req.subject)})
                          </Link>
                        ) : (
                          <Link href={`/tutor/sessions/${t.id}`}>Buổi học thử</Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )
            }
          </Loaded>
        </section>

        <section className="card" aria-label="Quá hạn lâu nhất">
          <h2>Quá hạn lâu nhất</h2>
          <Loaded state={invoices}>
            {(i) =>
              i.oldestOverdue.length === 0 ? (
                <Empty>Không có hóa đơn quá hạn.</Empty>
              ) : (
                <ul className="stack">
                  {i.oldestOverdue.map((inv) => (
                    <li key={inv.id}>
                      <Link href={`/tutor/invoices/${inv.id}`}>{inv.studentName}</Link>
                      {' · '}kỳ {formatPeriod(inv.period)} · còn <Money value={inv.outstanding} />
                      {inv.dueDate && (
                        <div className="hint">
                          Hạn <DateText value={inv.dueDate} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </section>

        <section className="card" aria-label="Hồ sơ chờ duyệt lâu nhất">
          <h2>Hồ sơ chờ duyệt lâu nhất</h2>
          <Loaded state={tutors}>
            {(t) =>
              t.waiting.length === 0 ? (
                <Empty>Không có hồ sơ nào chờ duyệt.</Empty>
              ) : (
                <ul className="stack">
                  {t.waiting.map((p) => (
                    <li key={p.tutorId}>
                      <Link href="/admin/tutors">{p.displayName ?? 'Gia sư chưa đặt tên'}</Link>
                      {p.status === 'VERIFIED' && ' (đã xác minh, có mục mới)'}
                      {p.submittedAt && (
                        <div className="hint">
                          Gửi lúc <DateTime value={p.submittedAt} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </section>
      </div>
    </>
  );
}
