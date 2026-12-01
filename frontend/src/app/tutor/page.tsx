'use client';
/**
 * The Tutor's home (docs/10 2.10, G3), in the owner's order: today's Sessions (join, take
 * Attendance, write notes) → work to grade → new leave requests and disputes → class cards →
 * this month's pay. Admin and Staff land on their own consoles; an Admin who also teaches sees it.
 */
import Link from 'next/link';
import {
  BookOpen,
  CalendarClock,
  ClipboardCheck,
  FilePenLine,
  MessageSquareWarning,
  NotebookPen,
  Users,
  Video,
  Wallet,
} from 'lucide-react';
import { CourseCard } from '@/components/course-card';
import { SessionCheckIn } from '@/components/session-check-in';
import {
  EmptyState,
  Loaded,
  Money,
  PageHead,
  SectionTitle,
  Stat,
  useLoad,
  useToast,
} from '@/components/ui';
import { api } from '@/lib/api';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatPeriod,
  todayVn,
  weekdayOf,
} from '@/lib/format';
import { vnTime, type TutorHome, type WorkSummary } from '@/lib/timgiasu';
import type { ClassView, SessionView } from '@/lib/types';

export default function TutorHomePage() {
  const today = todayVn();
  const period = today.slice(0, 7);
  const home = useLoad(() => api.get<TutorHome>('/academic/tutor/home'));
  const classes = useLoad(() => api.get<ClassView[]>('/classes'));
  const pay = useLoad(() => api.get<WorkSummary>('/billing/payroll/work/summary', { period }));
  // The Join / Start / End presses live with the Session in schedule-service (docs/11 §4.2).
  const presses = useLoad(() => api.get<SessionView[]>('/sessions', { from: today, to: today }));
  const toast = useToast();
  const sessionOf = new Map((presses.data ?? []).map((s) => [s.id, s]));
  const nameOf = new Map((classes.data ?? []).map((c) => [c.id, c]));
  const className = (id: string) => nameOf.get(id)?.name ?? 'Lớp học';

  return (
    <>
      <PageHead title="Tổng quan giáo viên" sub={`${weekdayOf(today)}, ${formatDate(today)}`}>
        <Link className="btn secondary" href="/tutor/calendar">
          <CalendarClock size={18} aria-hidden="true" />
          Lịch tháng
        </Link>
      </PageHead>
      <Loaded state={home}>
        {(h) => {
          // Open Classes, and closed ones that still have work to grade (docs/10 G3).
          const active = h.classes.filter((c) => c.open || c.toGrade > 0);
          const closed = h.classes.length - active.length;
          return (
            <>
              <section aria-labelledby="today-h">
                <SectionTitle icon={CalendarClock} id="today-h" title="Hôm nay">
                  <span className="hint">{h.today.length} buổi</span>
                </SectionTitle>
                {h.today.length === 0 ? (
                  <EmptyState icon={CalendarClock} title="Hôm nay không có buổi dạy">
                    Buổi kế tiếp của từng lớp có ở thẻ lớp bên dưới.
                  </EmptyState>
                ) : (
                  <div className="stack">
                    {h.today.map((s) => (
                      <article
                        key={s.sessionId}
                        className="session-today"
                        aria-label={`Buổi ${vnTime(s.startsAt)} ${className(s.classId)}`}
                      >
                        <div className="time">
                          {vnTime(s.startsAt)}
                          <small>đến {vnTime(s.endsAt)}</small>
                        </div>
                        <div className="stack">
                          <div className="row between">
                            <h3>{className(s.classId)}</h3>
                            <span className="meta">
                              <span>
                                <Users size={14} aria-hidden="true" /> {s.students} học sinh
                              </span>
                            </span>
                          </div>
                          <div className="row">
                            {s.attendanceTaken ? (
                              <span className="badge green">Đã điểm danh</span>
                            ) : (
                              <span className="badge amber">Chưa điểm danh</span>
                            )}
                            {s.notesWritten ? (
                              <span className="badge green">Đã ghi nội dung</span>
                            ) : (
                              <span className="badge amber">Chưa ghi nội dung</span>
                            )}
                          </div>
                          {sessionOf.has(s.sessionId) && (
                            <SessionCheckIn
                              session={sessionOf.get(s.sessionId)!}
                              joinUrl={s.joinUrl}
                              offline={nameOf.get(s.classId)?.mode === 'OFFLINE'}
                              onChanged={(text) => {
                                toast(text);
                                presses.reload();
                                home.reload();
                              }}
                            />
                          )}
                          <div className="row">
                            {s.joinUrl && !sessionOf.has(s.sessionId) && (
                              <a
                                className="btn primary small"
                                href={s.joinUrl}
                                target="_blank"
                                rel="noreferrer noopener"
                              >
                                <Video size={16} aria-hidden="true" />
                                Vào lớp online
                              </a>
                            )}
                            <Link
                              className={`btn ${s.joinUrl ? 'secondary' : 'primary'} small`}
                              href={`/tutor/sessions/${s.sessionId}/attendance`}
                            >
                              <ClipboardCheck size={16} aria-hidden="true" />
                              Điểm danh
                            </Link>
                            <Link
                              className="btn secondary small"
                              href={`/tutor/classes/${s.classId}/learning#s-${s.sessionId}`}
                            >
                              <NotebookPen size={16} aria-hidden="true" />
                              Ghi nội dung buổi
                            </Link>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <div className="two-col" style={{ marginTop: 'var(--s-2)' }}>
                <section aria-labelledby="grade-h">
                  <SectionTitle icon={FilePenLine} id="grade-h" title="Bài chờ chấm">
                    {h.toGrade.count > 0 && <span className="count-dot">{h.toGrade.count}</span>}
                  </SectionTitle>
                  {h.toGrade.items.length === 0 ? (
                    <EmptyState icon={FilePenLine} title="Không có bài nào chờ chấm" />
                  ) : (
                    <ul className="list">
                      {h.toGrade.items.map((w) => (
                        <li key={w.submissionId}>
                          <div>
                            <div className="title">{w.title}</div>
                            <div className="hint">
                              {w.studentName ?? 'Học sinh'} · {className(w.classId)} · nộp{' '}
                              {formatDateTime(w.submittedAt)}
                              {w.status === 'LATE' && ' (muộn)'}
                            </div>
                          </div>
                          <Link
                            className="btn secondary small"
                            href={`/tutor/classes/${w.classId}/learning/${w.assignmentId}`}
                          >
                            Chấm bài
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  {h.toGrade.count > h.toGrade.items.length && (
                    <p className="hint">
                      Còn {h.toGrade.count - h.toGrade.items.length} bài nữa trong các lớp.
                    </p>
                  )}
                </section>

                <section aria-labelledby="leave-h">
                  <SectionTitle
                    icon={MessageSquareWarning}
                    id="leave-h"
                    title="Đơn xin nghỉ, phản ánh"
                  >
                    {h.leaveRequests.count + h.disputes.count > 0 && (
                      <span className="count-dot">{h.leaveRequests.count + h.disputes.count}</span>
                    )}
                  </SectionTitle>
                  {h.leaveRequests.items.length + h.disputes.items.length === 0 ? (
                    <EmptyState icon={MessageSquareWarning} title="Không có đơn hay phản ánh mới" />
                  ) : (
                    <ul className="list">
                      {h.leaveRequests.items.map((l) => (
                        <li key={l.leaveRequestId}>
                          <div>
                            <div className="title">
                              {l.studentName ?? 'Học sinh'} xin nghỉ{l.late && ' (báo muộn)'}
                            </div>
                            <div className="hint">
                              {className(l.classId)} · buổi {formatDateTime(l.sessionStartAt)}
                            </div>
                          </div>
                          <span className={`badge ${l.status === 'ACCEPTED' ? 'green' : 'amber'}`}>
                            {l.status === 'ACCEPTED' ? 'Đã nhận' : 'Chờ phụ huynh'}
                          </span>
                        </li>
                      ))}
                      {h.disputes.items.map((d) => (
                        <li key={d.confirmationId}>
                          <div>
                            <div className="title">
                              Phản ánh buổi học của {d.studentName ?? 'học sinh'}
                            </div>
                            <div className="hint">{className(d.classId)} · Giáo vụ đang xử lý</div>
                          </div>
                          <span className="badge red">Đang phản ánh</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              <section aria-labelledby="classes-h">
                <SectionTitle icon={BookOpen} id="classes-h" title="Lớp của tôi">
                  <Link href="/tutor/classes">Tất cả lớp</Link>
                </SectionTitle>
                {active.length === 0 ? (
                  <EmptyState icon={BookOpen} title="Bạn chưa có lớp nào đang mở">
                    Trung tâm sẽ xếp lớp khi có học sinh phù hợp với bạn.
                  </EmptyState>
                ) : (
                  <div className="course-grid">
                    {active.map((c) => {
                      const info = nameOf.get(c.classId);
                      return (
                        <CourseCard
                          key={c.classId}
                          id={c.classId}
                          href={`/tutor/classes/${c.classId}/learning`}
                          title={info?.name ?? (c.kind === 'TRIAL' ? 'Lớp học thử' : 'Lớp học')}
                          subtitle={
                            info
                              ? `${info.subject}${c.kind === 'TRIAL' ? ' · học thử' : ''}`
                              : undefined
                          }
                        >
                          <span className="meta">
                            <span>
                              <Users size={14} aria-hidden="true" /> {c.students} học sinh
                            </span>
                            {c.toGrade > 0 && (
                              <span>
                                <FilePenLine size={14} aria-hidden="true" /> {c.toGrade} chờ chấm
                              </span>
                            )}
                          </span>
                          <span className="hint">
                            {c.nextSessionAt
                              ? `Buổi kế: ${formatDateTime(c.nextSessionAt)}`
                              : c.open
                                ? 'Chưa có buổi sắp tới'
                                : 'Lớp đã đóng'}
                          </span>
                        </CourseCard>
                      );
                    })}
                  </div>
                )}
                {closed > 0 && (
                  <p className="hint">
                    {closed} lớp đã đóng không hiện ở đây.{' '}
                    <Link href="/tutor/classes">Xem trong danh sách lớp</Link>
                  </p>
                )}
              </section>
            </>
          );
        }}
      </Loaded>

      <section aria-labelledby="pay-h">
        <SectionTitle icon={Wallet} id="pay-h" title={`Công tháng ${formatPeriod(period)}`}>
          <Link href="/tutor/pay">Xem bảng công</Link>
        </SectionTitle>
        <Loaded state={pay}>
          {(p) => (
            <div className="stat-grid">
              <Stat
                label="Tổng công"
                value={<Money value={p.total} />}
                hint={`${p.sessions} buổi`}
              />
              <Stat label="Đã trả" value={<Money value={p.paid + p.inRun} />} />
              <Stat label="Đủ điều kiện, chờ chốt" value={<Money value={p.payable} />} />
              <Stat
                label="Chờ gia đình xác nhận"
                value={<Money value={p.waiting} />}
                hint={p.disputed > 0 ? `Đang phản ánh: ${formatMoney(p.disputed)}` : undefined}
              />
            </div>
          )}
        </Loaded>
      </section>
    </>
  );
}
