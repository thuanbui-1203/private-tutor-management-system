'use client';
/**
 * The TimGiaSu family screens (docs/10 G3, G8, G9, G10, G11): the home, "Tìm gia sư" for the
 * chosen child, the activity timeline with read / unread, the month calendar, the grades page
 * and the tuition screen ("Cần đóng" with VietQR, invoices by month, payment history, e-mail).
 */
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Award,
  BellRing,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  CalendarX,
  CheckCheck,
  ClipboardCheck,
  FileText,
  GraduationCap,
  ListChecks,
  Mail,
  NotebookPen,
  Receipt,
  Search,
  Undo2,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { InvoiceBadge, SessionBadge } from '@/components/badges';
import { MonthCalendar } from '@/components/calendar';
import { ScoreChart } from '@/components/chart';
import { useAudience, useClassNames, useFamily } from '@/components/family';
import { VietQr } from '@/components/invoice';
import { SearchForm, SearchResults } from '@/components/search';
import { WorkBadge } from '@/components/classroom';
import {
  EmptyState,
  ErrorBox,
  Loaded,
  Loading,
  Money,
  Notice,
  PageHead,
  SectionTitle,
  useLoad,
  useToast,
} from '@/components/ui';
import type { TodoView } from '@/lib/academic';
import { api, ApiError, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { LearningProfileView } from '@/lib/family';
import { CONFIRMATION_STATUS, LEAVE_STATUS } from '@/lib/feedback';
import {
  addDays,
  formatDate,
  formatDateTime,
  formatMoney,
  formatPeriod,
  todayVn,
  weekdayOf,
} from '@/lib/format';
import { ATTENDANCE_LABEL, INVOICE_KIND_LABEL, PAYMENT_METHOD_LABEL } from '@/lib/labels';
import { filtersFromProfile, fromQuery, toQueryString, type SearchFilters } from '@/lib/search';
import type { ActivityItem, ActivityPage, StudentGrades } from '@/lib/timgiasu';
import type {
  AttendanceStatus,
  BalanceView,
  ConfirmationStatus,
  LeaveStatus,
  InvoiceView,
  SessionView,
  StudentView,
} from '@/lib/types';

/** The learner profile, or null when there is none yet (the filters then start empty). */
function useProfile(studentId: string) {
  return useLoad(
    () =>
      api
        .get<LearningProfileView>(`/students/${studentId}/learning-profile`)
        .catch((err: unknown) => {
          if (err instanceof ApiError && (err.kind === 'not-found' || err.kind === 'forbidden'))
            return null;
          throw err;
        }),
    [studentId],
  );
}

const firstName = (s: StudentView) => s.fullName.split(' ').pop() ?? s.fullName;

// ---------------------------------------------------------------- home

/**
 * The family home (docs/10 G3). A Student: find a tutor first, then what is new in their
 * Classes. A Parent: every child at a glance ("Tất cả"), or one child's search, tuition and news.
 */
export function FamilyHome() {
  const { all, current, students, seesTuition } = useFamily();
  const { session } = useAuth();
  const isParent = session?.role === 'PARENT';
  if (all) return <AllChildrenHome students={students} />;
  return (
    <>
      <PageHead
        title={isParent ? `Tổng quan của ${current.fullName}` : `Chào ${firstName(current)}`}
        sub={`${weekdayOf(todayVn())}, ${formatDate(todayVn())}`}
      />
      <div className="home-grid">
        <div className="home-main">
          <HomeSearch />
          <HomeActivity />
        </div>
        <aside className="home-side" aria-label="Tóm tắt">
          {seesTuition && <TuitionSummary studentId={current.id} />}
          <HomeTodo />
          <HomeUpcoming />
        </aside>
      </div>
    </>
  );
}

/** The search card, prefilled from the learner profile; it opens the full results page. */
function HomeSearch() {
  const { current, base } = useFamily();
  const audience = useAudience();
  const router = useRouter();
  const profile = useProfile(current.id);
  const value = useMemo(() => filtersFromProfile(profile.data), [profile.data]);
  return (
    <section aria-labelledby="home-find" className="home-find">
      <SectionTitle icon={Search} id="home-find" title={`Tìm gia sư cho ${firstName(current)}`}>
        <Link href={`${base}/profile`}>Sửa hồ sơ học tập</Link>
      </SectionTitle>
      {profile.loading && profile.data === undefined ? (
        <Loading />
      ) : (
        <>
          {!profile.data && (
            <p className="hint">
              Điền <Link href={`${base}/profile`}>hồ sơ học tập</Link> (khối, nơi học, giờ rảnh) để
              bộ lọc tự điền và thấy lớp, gia sư hợp lịch.
            </p>
          )}
          <SearchForm
            value={value}
            audience={audience}
            onSearch={(f) => router.push(`${base}/find?${toQueryString(f)}`)}
          />
        </>
      )}
    </section>
  );
}

function HomeActivity() {
  const { current, base, unread } = useFamily();
  const n = unread.get(current.id) ?? 0;
  return (
    <section aria-labelledby="home-activity">
      <SectionTitle icon={BellRing} id="home-activity" title="Hoạt động mới">
        <Link href={`${base}/activity`}>Xem tất cả{n > 0 ? ` (${n} chưa xem)` : ''}</Link>
      </SectionTitle>
      <ActivityFeed students={[current]} limit={5} compact />
    </section>
  );
}

function HomeTodo() {
  const { current, base } = useFamily();
  const todo = useLoad(
    () => api.get<TodoView>(`/academic/students/${current.id}/todo`),
    [current.id],
  );
  const names = useClassNames(current.id);
  return (
    <section className="card side-card" aria-labelledby="home-todo">
      <h2 id="home-todo">
        <ListChecks size={18} aria-hidden="true" /> Bài cần làm
      </h2>
      <Loaded state={todo}>
        {(t) =>
          t.todo.length === 0 ? (
            <p className="hint">Không có bài nào cần nộp.</p>
          ) : (
            <ul className="mini-list">
              {t.todo.slice(0, 4).map((a) => (
                <li key={a.assignmentId}>
                  <Link href={`${base}/learning/${a.assignmentId}`}>{a.title}</Link>
                  <span className={`hint${a.overdue ? ' danger-text' : ''}`}>
                    {names.get(a.classId) ?? 'Lớp học'} · hạn {formatDateTime(a.dueAt)}
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </section>
  );
}

function HomeUpcoming() {
  const { current, base } = useFamily();
  const names = useClassNames(current.id);
  const from = todayVn();
  const sessions = useLoad(
    () =>
      api.get<SessionView[]>('/sessions', { studentId: current.id, from, to: addDays(from, 7) }),
    [current.id],
  );
  return (
    <section className="card side-card" aria-labelledby="home-upcoming">
      <h2 id="home-upcoming">
        <CalendarDays size={18} aria-hidden="true" /> Lịch học của {current.fullName}
      </h2>
      <Loaded state={sessions}>
        {(list) =>
          list.length === 0 ? (
            <p className="hint">Không có buổi học nào trong 7 ngày tới.</p>
          ) : (
            <ul className="mini-list">
              {list.slice(0, 5).map((s) => (
                <li key={s.id}>
                  <span>
                    <b>
                      {weekdayOf(s.date)} {formatDate(s.date).slice(0, 5)}
                    </b>{' '}
                    {s.startTime}–{s.endTime}
                  </span>
                  <span className="hint">
                    {names.get(s.classId) ?? 'Lớp học'}{' '}
                    {s.status !== 'SCHEDULED' && <SessionBadge status={s.status} />}
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Link className="btn ghost small" href={`${base}/schedule`}>
        Lịch 4 tuần tới
      </Link>
    </section>
  );
}

/** "Tất cả": each child at a glance; picking one opens their home. */
function AllChildrenHome({ students }: { students: StudentView[] }) {
  const { select, unread, base } = useFamily();
  return (
    <>
      <PageHead title="Tổng quan gia đình" sub={`${students.length} con đang theo dõi`} />
      <div className="child-grid">
        {students.map((s) => (
          <article key={s.id} className="child-card" aria-label={s.fullName}>
            <div className="row">
              <span className="avatar big" aria-hidden="true">
                {firstName(s).slice(0, 1)}
              </span>
              <div>
                <h2>{s.fullName}</h2>
                <span className="hint">
                  {s.grade ? `Lớp ${s.grade}` : 'Chưa ghi khối'}
                  {s.school && ` · ${s.school}`}
                </span>
              </div>
            </div>
            <dl className="child-facts">
              <div>
                <dt>Hoạt động chưa xem</dt>
                <dd>{unread.get(s.id) ?? 0}</dd>
              </div>
              {s.payer === 'PRIMARY_PARENT' && <ChildDue studentId={s.id} />}
            </dl>
            <div className="row">
              <button type="button" className="btn primary small" onClick={() => select(s.id)}>
                Xem của {firstName(s)}
              </button>
              <Link className="btn secondary small" href={`${base}/activity`}>
                Hoạt động
              </Link>
            </div>
          </article>
        ))}
      </div>
      <SectionTitle icon={BellRing} title="Hoạt động mới của các con" />
      <ActivityFeed students={students} limit={6} compact />
    </>
  );
}

function ChildDue({ studentId }: { studentId: string }) {
  const b = useLoad(
    () => api.get<BalanceView>(`/billing/students/${studentId}/balance`),
    [studentId],
  );
  return (
    <div>
      <dt>Cần đóng</dt>
      <dd className={b.data && b.data.overdue > 0 ? 'danger-text' : undefined}>
        {b.data ? formatMoney(b.data.outstanding) : '…'}
      </dd>
    </div>
  );
}

function TuitionSummary({ studentId }: { studentId: string }) {
  const { base, isPayer } = useFamily();
  const b = useLoad(
    () => api.get<BalanceView>(`/billing/students/${studentId}/balance`),
    [studentId],
  );
  return (
    <section className="card side-card tuition-mini" aria-labelledby="home-due">
      <h2 id="home-due">
        <Wallet size={18} aria-hidden="true" /> Cần đóng
      </h2>
      <Loaded state={b}>
        {(x) => (
          <>
            <div className={`big${x.overdue > 0 ? ' danger-text' : ''}`}>
              {formatMoney(x.outstanding)}
            </div>
            {x.overdue > 0 ? (
              <p className="danger-text">Quá hạn {formatMoney(x.overdue)}</p>
            ) : (
              <p className="hint">
                {x.outstanding > 0 ? `Hạn gần nhất ${dueOf(x)}` : 'Không còn khoản nào cần đóng.'}
              </p>
            )}
          </>
        )}
      </Loaded>
      <Link className={`btn ${isPayer ? 'primary' : 'secondary'} small`} href={`${base}/billing`}>
        {isPayer && (b.data?.outstanding ?? 0) > 0 ? 'Đóng học phí' : 'Xem học phí'}
      </Link>
    </section>
  );
}

const dueOf = (b: BalanceView) => {
  const dates = b.invoices.flatMap((i) => (i.dueDate ? [i.dueDate] : [])).sort();
  return dates[0] ? formatDate(dates[0]) : '—';
};

// ---------------------------------------------------------------- find

/** "Tìm gia sư" for the chosen child: filters prefilled from their profile (docs/10 G3–G6). */
export function FindPage() {
  const { current } = useFamily();
  const audience = useAudience();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const profile = useProfile(current.id);
  const fromUrl = params.toString();
  const filters = useMemo<SearchFilters | null>(() => {
    if (fromUrl) return fromQuery(new URLSearchParams(fromUrl));
    if (profile.loading && profile.data === undefined) return null;
    return filtersFromProfile(profile.data);
  }, [fromUrl, profile.loading, profile.data]);
  // Another child's search starts from that child's profile.
  const [child, setChild] = useState(current.id);
  if (child !== current.id) {
    setChild(current.id);
    if (fromUrl) router.replace(pathname);
  }
  return (
    <>
      <PageHead
        title={`Tìm gia sư cho ${current.fullName}`}
        sub="Gia sư đã được trung tâm xác minh. Học phí theo bảng giá niêm yết của trung tâm, đóng cho trung tâm."
      />
      {!filters ? (
        <Loading />
      ) : (
        <>
          <SearchForm
            value={filters}
            audience={audience}
            onSearch={(f) => router.replace(`${pathname}?${toQueryString(f)}`)}
          />
          <SearchResults filters={filters} audience={audience} />
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- activity

const KIND_ICON: Record<ActivityItem['kind'], LucideIcon> = {
  SESSION_HELD: CalendarCheck,
  SESSION_NOTE: NotebookPen,
  MATERIAL: FileText,
  ASSIGNMENT: ListChecks,
  GRADED: Award,
  RETURNED: Undo2,
  LEAVE: CalendarX,
  CONFIRMATION: ClipboardCheck,
};

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' ? v : null);

/** What one item says, and where it leads. */
function describe(item: ActivityItem, base: string): { text: string; href?: string } {
  const d = item.data;
  const cls = `${base}/learning/classes/${item.classId}`;
  switch (item.kind) {
    case 'SESSION_HELD': {
      const att = str(d.attendance) as AttendanceStatus;
      return {
        text: `Buổi học ${formatDateTime(str(d.startsAt))}${att ? `: ${ATTENDANCE_LABEL[att] ?? att}` : ''}`,
        href: `${base}/attendance`,
      };
    }
    case 'SESSION_NOTE':
      return {
        text: `Nội dung buổi${d.startsAt ? ` ${formatDateTime(str(d.startsAt))}` : ' học'}${d.topic ? `: ${str(d.topic)}` : ''}`,
        href: cls,
      };
    case 'MATERIAL':
      return { text: `Tài liệu mới: ${str(d.title)}`, href: cls };
    case 'ASSIGNMENT':
      return {
        text: `Bài tập mới: ${str(d.title)}, hạn ${formatDateTime(str(d.dueAt))}`,
        href: `${base}/learning/${str(d.assignmentId)}`,
      };
    case 'GRADED': {
      const score = num(d.score);
      return {
        text: `Đã chấm "${str(d.title)}"${score !== null ? `: ${score}/${num(d.maxScore) ?? 10}` : ''}`,
        href: `${base}/learning/${str(d.assignmentId)}`,
      };
    }
    case 'RETURNED':
      return {
        text: `Bài "${str(d.title)}" được trả lại để làm lại`,
        href: `${base}/learning/${str(d.assignmentId)}`,
      };
    case 'LEAVE': {
      const st = str(d.status) as LeaveStatus;
      return {
        text: `Đơn xin nghỉ buổi ${formatDateTime(str(d.sessionStartAt))}: ${LEAVE_STATUS[st]?.[0] ?? st}`,
        href: `${base}/leave`,
      };
    }
    case 'CONFIRMATION': {
      const st = str(d.status) as ConfirmationStatus;
      return {
        text: `Xác nhận buổi học: ${CONFIRMATION_STATUS[st]?.[0] ?? st}`,
        href: `${base}/confirmations`,
      };
    }
  }
}

interface FeedItem extends ActivityItem {
  studentId: string;
}

/**
 * The merged timeline of one or more children (docs/10 2.6), newest first. Opening an item, or
 * "Đánh dấu đã xem", marks it read for this account only.
 */
function ActivityFeed({
  students,
  classId,
  unreadOnly = false,
  limit = 20,
  compact = false,
  version = 0,
}: {
  students: StudentView[];
  classId?: string;
  unreadOnly?: boolean;
  limit?: number;
  compact?: boolean;
  version?: number;
}) {
  const { base, refreshBadge } = useFamily();
  const many = students.length > 1;
  const ids = students.map((s) => s.id).join(',');
  const [cursors, setCursors] = useState<Record<string, string | null>>({});
  const [extra, setExtra] = useState<FeedItem[]>([]);
  const [error, setError] = useState('');
  const first = useLoad(async () => {
    setExtra([]);
    const pages = await Promise.all(
      students.map((s) =>
        api
          .get<ActivityPage>(`/academic/students/${s.id}/activity`, {
            classId,
            unread: unreadOnly ? 'true' : undefined,
            limit,
          })
          .then((p) => ({ s, p })),
      ),
    );
    setCursors(Object.fromEntries(pages.map(({ s, p }) => [s.id, p.nextCursor])));
    return pages.flatMap(({ s, p }) => p.items.map((i) => ({ ...i, studentId: s.id })));
  }, [ids, classId, unreadOnly, limit, version]);
  const [readNow, setReadNow] = useState<Set<string>>(new Set());
  const names = new Map(students.map((s) => [s.id, s.fullName]));
  const classNames = useClassNamesOf(students);

  async function markRead(i: FeedItem) {
    if (i.read || readNow.has(i.id)) return;
    setReadNow((r) => new Set(r).add(i.id));
    try {
      await api.post(`/academic/activity/${i.id}/read?studentId=${i.studentId}`);
      refreshBadge();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function more() {
    const next = await Promise.all(
      students
        .filter((s) => cursors[s.id])
        .map((s) =>
          api
            .get<ActivityPage>(`/academic/students/${s.id}/activity`, {
              classId,
              unread: unreadOnly ? 'true' : undefined,
              limit,
              cursor: cursors[s.id]!,
            })
            .then((p) => ({ s, p })),
        ),
    );
    setCursors((c) => ({
      ...c,
      ...Object.fromEntries(next.map(({ s, p }) => [s.id, p.nextCursor])),
    }));
    setExtra((e) => [
      ...e,
      ...next.flatMap(({ s, p }) => p.items.map((i) => ({ ...i, studentId: s.id }))),
    ]);
  }

  return (
    <Loaded state={first}>
      {(items) => {
        const all = [...items, ...extra].sort(
          (a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id),
        );
        const shown = compact ? all.slice(0, limit) : all;
        if (shown.length === 0)
          return (
            <EmptyState icon={BellRing} title={unreadOnly ? 'Đã xem hết' : 'Chưa có hoạt động nào'}>
              {unreadOnly
                ? 'Không còn mục nào chưa xem.'
                : 'Buổi học, bài tập, điểm và tài liệu mới của các lớp sẽ hiện ở đây.'}
            </EmptyState>
          );
        return (
          <>
            <ErrorBox error={error} />
            <ol className={`timeline${compact ? ' compact' : ''}`} aria-label="Dòng thời gian">
              {shown.map((i) => {
                const Icon = KIND_ICON[i.kind];
                const unread = !i.read && !readNow.has(i.id);
                const { text, href } = describe(i, base);
                return (
                  <li key={`${i.studentId}-${i.id}`} className={unread ? 'unread' : undefined}>
                    <span className="dot" aria-hidden="true">
                      <Icon size={18} />
                    </span>
                    <div className="item">
                      <div className="row between">
                        <span className="item-text">
                          {unread && (
                            <>
                              <span className="unread-mark" aria-hidden="true" />
                              <span className="sr-only">Chưa xem: </span>
                            </>
                          )}
                          {href ? (
                            <Link href={href} onClick={() => void markRead(i)}>
                              {text}
                            </Link>
                          ) : (
                            text
                          )}
                        </span>
                        {unread && !compact && (
                          <button
                            type="button"
                            className="btn ghost small"
                            onClick={() => void markRead(i)}
                            aria-label={`Đánh dấu đã xem: ${text}`}
                          >
                            <CheckCheck size={16} aria-hidden="true" />
                            Đã xem
                          </button>
                        )}
                      </div>
                      <div className="hint">
                        {formatDateTime(i.occurredAt)} · {classNames.get(i.classId) ?? 'Lớp học'}
                        {many && ` · ${names.get(i.studentId)}`}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            {!compact && Object.values(cursors).some(Boolean) && (
              <button type="button" className="btn secondary" onClick={() => void more()}>
                Xem thêm
              </button>
            )}
          </>
        );
      }}
    </Loaded>
  );
}

/** Class names of several children at once (one call per child). */
function useClassNamesOf(students: StudentView[]) {
  const ids = students.map((s) => s.id).join(',');
  const list = useLoad(
    () =>
      Promise.all(
        students.map((s) =>
          api.get<{ class: { id: string; name: string } }[]>(`/students/${s.id}/classes`),
        ),
      ),
    [ids],
  );
  return useMemo(
    () => new Map((list.data ?? []).flat().map((c) => [c.class.id, c.class.name])),
    [list.data],
  );
}

/** "Hoạt động" (docs/10 2.6): the timeline with a class filter, unread only, mark all read. */
export function ActivityPage() {
  const { all, current, students, unread, refreshBadge } = useFamily();
  const shown = all ? students : [current];
  const names = useClassNames(current.id);
  const [classId, setClassId] = useState<string>('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const toast = useToast();
  const count = all
    ? shown.reduce((n, s) => n + (unread.get(s.id) ?? 0), 0)
    : (unread.get(current.id) ?? 0);
  const [seen, setSeen] = useState(current.id);
  if (seen !== current.id) {
    setSeen(current.id);
    setClassId('');
  }

  async function readAll() {
    setError('');
    try {
      await Promise.all(
        shown.map((s) =>
          api.post(
            `/academic/students/${s.id}/activity/read-all${classId ? `?classId=${classId}` : ''}`,
          ),
        ),
      );
      toast('Đã đánh dấu đã xem tất cả.');
      refreshBadge();
      setVersion((v) => v + 1);
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <>
      <PageHead
        title={all ? 'Hoạt động của các con' : `Hoạt động của ${current.fullName}`}
        sub={count > 0 ? `${count} mục chưa xem` : 'Đã xem hết các mục mới'}
      >
        <button
          type="button"
          className="btn secondary"
          onClick={() => void readAll()}
          disabled={count === 0 && !classId}
        >
          <CheckCheck size={18} aria-hidden="true" />
          Đánh dấu đã xem tất cả
        </button>
      </PageHead>
      <div className="filter-bar">
        {!all && names.size > 0 && (
          <div className="chips" role="group" aria-label="Lọc theo lớp">
            <button
              type="button"
              className="chip"
              aria-pressed={classId === ''}
              onClick={() => setClassId('')}
            >
              Mọi lớp
            </button>
            {[...names].map(([id, name]) => (
              <button
                key={id}
                type="button"
                className="chip"
                aria-pressed={classId === id}
                onClick={() => setClassId(id)}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <label className="checkbox">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => setUnreadOnly(e.target.checked)}
          />
          Chỉ mục chưa xem
        </label>
      </div>
      <ErrorBox error={error} />
      <ActivityFeed
        students={shown}
        classId={all ? undefined : classId || undefined}
        unreadOnly={unreadOnly}
        version={version}
      />
    </>
  );
}

// ---------------------------------------------------------------- calendar, grades

/** "Lịch tháng" (docs/10 2.8): Sessions and due dates of the chosen child. */
export function FamilyCalendarPage() {
  const { current, base } = useFamily();
  const names = useClassNames(current.id);
  return (
    <>
      <PageHead title={`Lịch tháng của ${current.fullName}`} sub="Buổi học và hạn nộp bài." />
      <MonthCalendar
        studentId={current.id}
        classNames={names}
        hrefOf={(e) =>
          e.kind === 'DUE' ? `${base}/learning/${e.id}` : `${base}/learning/classes/${e.classId}`
        }
      />
    </>
  );
}

/** "Bảng điểm" (docs/10 2.9): every graded assignment by Class, with averages and a chart. */
export function GradesPage() {
  const { current, base } = useFamily();
  const names = useClassNames(current.id);
  const grades = useLoad(
    () => api.get<StudentGrades>(`/academic/students/${current.id}/grades`),
    [current.id],
  );
  // A Class the Student no longer takes (a finished free trial) is not in their class list.
  const classLabel = (c: { classId: string; left: boolean }) =>
    names.get(c.classId) ?? (c.left ? 'Lớp đã kết thúc' : 'Lớp học');
  return (
    <>
      <PageHead
        title={`Bảng điểm của ${current.fullName}`}
        sub="Điểm quy về thang 10 để so sánh giữa các bài."
      />
      <Loaded state={grades}>
        {(g) => {
          const graded = g.classes
            .flatMap((c) => c.items.map((i) => ({ ...i, classId: c.classId })))
            .filter((i) => i.score10 !== null && i.gradedAt)
            .sort((a, b) => a.gradedAt!.localeCompare(b.gradedAt!));
          if (g.classes.length === 0)
            return (
              <EmptyState icon={GraduationCap} title="Chưa có bài nào">
                Điểm các bài tập sẽ hiện ở đây khi gia sư chấm.
              </EmptyState>
            );
          return (
            <>
              <div className="stat-grid">
                <div className="stat accent">
                  <div className="label">Điểm trung bình chung</div>
                  <div className="value">
                    {g.average10 === null ? '—' : g.average10.toFixed(1)}
                    <small>/10</small>
                  </div>
                </div>
                {g.classes
                  .filter((c) => c.items.length > 0)
                  .map((c) => (
                    <div className="stat" key={c.classId}>
                      <div className="label">{classLabel(c)}</div>
                      <div className="value">
                        {c.average10 === null ? '—' : c.average10.toFixed(1)}
                        <small>/10</small>
                      </div>
                      {c.left && <div className="hint">Đã rời lớp</div>}
                    </div>
                  ))}
              </div>
              {graded.length > 1 && (
                <section
                  className="card"
                  aria-label="Điểm theo thời gian"
                  style={{ marginTop: 'var(--s-5)' }}
                >
                  <h2>Điểm theo thời gian</h2>
                  <ScoreChart
                    caption="Điểm thang 10 của từng bài, theo ngày chấm."
                    points={graded.map((i) => ({
                      label: formatDate(i.gradedAt!.slice(0, 10)).slice(0, 5),
                      title: `${i.title} (${formatDate(i.gradedAt!.slice(0, 10))})`,
                      value: i.score10!,
                    }))}
                  />
                </section>
              )}
              {g.classes
                // A finished free trial with no assignment has nothing to show.
                .filter((c) => c.items.length > 0 || !c.left)
                .map((c) => (
                  <section key={c.classId} aria-label={classLabel(c)}>
                    <SectionTitle icon={BookOpen} title={classLabel(c)} />
                    {c.items.length === 0 ? (
                      <p className="empty">Lớp này chưa có bài tập nào.</p>
                    ) : (
                      <div className="table-wrap stack-sm">
                        <table>
                          <thead>
                            <tr>
                              <th>Bài</th>
                              <th>Hạn nộp</th>
                              <th>Trạng thái</th>
                              <th className="num">Điểm</th>
                              <th className="num">Thang 10</th>
                            </tr>
                          </thead>
                          <tbody>
                            {c.items.map((i) => (
                              <tr key={i.assignmentId}>
                                <td className="cell-title">
                                  <Link href={`${base}/learning/${i.assignmentId}`}>{i.title}</Link>
                                  {i.comment && <div className="hint">“{i.comment}”</div>}
                                </td>
                                <td data-label="Hạn nộp">{formatDateTime(i.dueAt)}</td>
                                <td data-label="Trạng thái">
                                  <WorkBadge status={i.status} />
                                </td>
                                <td className="num" data-label="Điểm">
                                  {i.score === null ? '—' : `${i.score}/${i.maxScore}`}
                                </td>
                                <td className="num" data-label="Thang 10">
                                  <b>{i.score10 === null ? '—' : i.score10.toFixed(1)}</b>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                ))}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

// ---------------------------------------------------------------- tuition

/** "Gửi hóa đơn qua email" (docs/10 2.12): to the Payer's address, at most 3 times an hour. */
export function EmailInvoiceButton({ invoiceId, small }: { invoiceId: string; small?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={`btn secondary${small ? ' small' : ''}`}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { data } = await api.post<{ to: string; withQr: boolean; left: number }>(
            `/billing/invoices/${invoiceId}/email`,
          );
          toast(
            `Đã gửi hóa đơn tới ${data.to}${data.withQr ? ' (kèm mã VietQR)' : ''}. Còn gửi được ${data.left} lần trong giờ này.`,
          );
        } catch (err) {
          const code =
            (err instanceof ApiError && (err.body as { code?: string } | null)?.code) || '';
          const retry = Number(
            (err instanceof ApiError && (err.body as { retryAfter?: number } | null)?.retryAfter) ||
              0,
          );
          toast(
            code === 'INVOICE_EMAIL_LIMIT'
              ? `Đã gửi 3 lần trong giờ này. Thử lại sau ${Math.max(1, Math.ceil(retry / 60))} phút.`
              : code === 'PAYER_HAS_NO_EMAIL'
                ? 'Người thanh toán chưa có email. Thêm email ở trang Gia đình rồi gửi lại.'
                : code === 'PAYER_ONLY'
                  ? 'Chỉ người thanh toán gửi được hóa đơn qua email.'
                  : describeError(err, {
                      409: 'Hóa đơn chưa phát hành hoặc đã hủy.',
                      503: 'Trung tâm chưa cấu hình gửi email. Hãy thử lại sau.',
                    }),
            'error',
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <Mail size={16} aria-hidden="true" />
      {busy ? 'Đang gửi…' : 'Gửi hóa đơn qua email'}
    </button>
  );
}

const OWED = new Set(['ISSUED', 'PARTIALLY_PAID', 'OVERDUE']);

/**
 * "Học phí" (docs/10 G9, G10): what is due now with its VietQR, invoices by month, payment
 * history, overdue in red. The Payer may e-mail an invoice; a Student under 18 only reads.
 */
export function TuitionPage() {
  const { all, students, current, seesTuition } = useFamily();
  if (all) return <AllTuition students={students.filter((s) => s.payer === 'PRIMARY_PARENT')} />;
  if (!seesTuition)
    return (
      <EmptyState
        icon={Receipt}
        title="Mục học phí chỉ dành cho người thanh toán của học sinh này."
      >
        Học phí của {current.fullName} do người thanh toán của em nhận và đóng.
      </EmptyState>
    );
  return <OneTuition />;
}

function AllTuition({ students }: { students: StudentView[] }) {
  const { select } = useFamily();
  if (students.length === 0)
    return (
      <EmptyState icon={Receipt} title="Bạn không phải người thanh toán của con nào">
        Học phí do phụ huynh chính nhận và đóng.
      </EmptyState>
    );
  return (
    <>
      <PageHead title="Học phí của các con" sub="Chọn từng con để xem hóa đơn và mã VietQR." />
      <div className="child-grid">
        {students.map((s) => (
          <article key={s.id} className="child-card" aria-label={`Học phí của ${s.fullName}`}>
            <h2>{s.fullName}</h2>
            <dl className="child-facts">
              <ChildDue studentId={s.id} />
            </dl>
            <button type="button" className="btn primary small" onClick={() => select(s.id)}>
              Xem học phí của {firstName(s)}
            </button>
          </article>
        ))}
      </div>
    </>
  );
}

function OneTuition() {
  const { current, base, isPayer } = useFamily();
  const balance = useLoad(
    () => api.get<BalanceView>(`/billing/students/${current.id}/balance`),
    [current.id],
  );
  const invoices = useLoad(
    () => api.get<InvoiceView[]>(`/billing/students/${current.id}/invoices`),
    [current.id],
  );
  const today = todayVn();
  return (
    <>
      <PageHead
        title={`Học phí của ${current.fullName}`}
        sub="Học phí đóng cho trung tâm TimGiaSu."
      />
      {!isPayer && (
        <Notice>
          Em xem được học phí của mình. Phụ huynh chính là người nhận hóa đơn và thanh toán; em
          không cần làm gì thêm.
        </Notice>
      )}
      <Loaded state={balance}>
        {(b) => {
          const open = b.invoices
            .filter((i) => i.outstanding > 0 && OWED.has(i.status))
            .sort((a, c) => (a.dueDate ?? '9999').localeCompare(c.dueDate ?? '9999'));
          const next = open[0];
          if (!next)
            return (
              <section className="pay-card clear" aria-label="Cần đóng">
                <div>
                  <div className="pay-label">Cần đóng</div>
                  <div className="amount">0 đ</div>
                  <p>Không còn khoản nào cần đóng.</p>
                  {b.currentMonthDraft > 0 && (
                    <p className="hint">
                      Tạm tính tháng này: {formatMoney(b.currentMonthDraft)} (chưa phải đóng, hóa
                      đơn phát hành cuối tháng).
                    </p>
                  )}
                </div>
              </section>
            );
          const overdue = b.overdue > 0;
          return (
            <section className="pay-card has-qr" aria-label="Cần đóng">
              <div className="stack">
                <div className="pay-label">Cần đóng</div>
                <div className="amount">{formatMoney(b.outstanding)}</div>
                <p className="due">
                  Hạn {next.dueDate ? formatDate(next.dueDate) : '—'}
                  {open.length > 1 && ` · ${open.length} hóa đơn chưa trả đủ`}
                </p>
                {overdue && (
                  <span className="overdue-flag" role="status">
                    Quá hạn {formatMoney(b.overdue)}
                  </span>
                )}
                <div className="row">
                  <Link className="btn secondary" href={`${base}/invoices/${next.invoiceId}`}>
                    Xem hóa đơn {formatPeriod(next.period)}
                  </Link>
                  {isPayer && <EmailInvoiceButton invoiceId={next.invoiceId} />}
                </div>
              </div>
              {/* Read-only for a Student who is not the Payer: no transfer code to act on. */}
              {isPayer && (
                <div className="qr-box">
                  <p className="hint">
                    Mã cho hóa đơn {INVOICE_KIND_LABEL[next.kind].toLowerCase()}{' '}
                    {formatPeriod(next.period)}: còn {formatMoney(next.outstanding)}
                  </p>
                  <VietQr invoiceId={next.invoiceId} />
                </div>
              )}
            </section>
          );
        }}
      </Loaded>

      <Loaded state={invoices}>
        {(list) => (
          <div className="two-col">
            <section aria-labelledby="by-month">
              <SectionTitle icon={Receipt} id="by-month" title="Hóa đơn theo tháng" />
              {list.length === 0 ? (
                <EmptyState icon={Receipt} title="Chưa có hóa đơn nào" />
              ) : (
                <div className="month-list">
                  {groupByPeriod(list).map(([period, rows]) => (
                    <article
                      key={period}
                      className="month"
                      aria-label={`Tháng ${formatPeriod(period)}`}
                    >
                      <h3>Tháng {formatPeriod(period)}</h3>
                      <ul className="list">
                        {rows.map((i) => {
                          const late =
                            i.status === 'OVERDUE' ||
                            (OWED.has(i.status) && !!i.dueDate && i.dueDate < today);
                          return (
                            <li key={i.id} className={late ? 'overdue' : undefined}>
                              <div>
                                <Link className="title" href={`${base}/invoices/${i.id}`}>
                                  {INVOICE_KIND_LABEL[i.kind]} {formatPeriod(i.period)}
                                </Link>
                                <div className="hint">
                                  Hạn {i.dueDate ? formatDate(i.dueDate) : '—'}
                                  {i.outstanding !== undefined &&
                                    i.outstanding > 0 &&
                                    ` · còn ${formatMoney(i.outstanding)}`}
                                </div>
                              </div>
                              <div className="row">
                                <InvoiceBadge status={i.status} />
                                <b className="money">
                                  <Money value={i.total} />
                                </b>
                                {isPayer && i.status !== 'VOID' && (
                                  <EmailInvoiceButton invoiceId={i.id} small />
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </article>
                  ))}
                </div>
              )}
            </section>
            <section aria-labelledby="history">
              <SectionTitle icon={Wallet} id="history" title="Lịch sử thanh toán" />
              <PaymentHistory invoices={list} />
            </section>
          </div>
        )}
      </Loaded>
    </>
  );
}

function groupByPeriod(list: InvoiceView[]): [string, InvoiceView[]][] {
  const m = new Map<string, InvoiceView[]>();
  for (const i of list) m.set(i.period, [...(m.get(i.period) ?? []), i]);
  return [...m].sort((a, b) => b[0].localeCompare(a[0]));
}

function PaymentHistory({ invoices }: { invoices: InvoiceView[] }) {
  const rows = invoices
    .flatMap((i) => (i.payments ?? []).map((p) => ({ ...p, period: i.period, kind: p.kind })))
    .sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  if (rows.length === 0) return <EmptyState icon={Wallet} title="Chưa có khoản thanh toán nào" />;
  return (
    <ul className="list">
      {rows.map((p) => (
        <li key={p.id}>
          <div>
            <div className="title">
              {p.kind === 'REVERSAL'
                ? 'Điều chỉnh (đảo khoản ghi sai)'
                : PAYMENT_METHOD_LABEL[p.method]}
            </div>
            <div className="hint">
              {formatDateTime(p.paidAt)} · hóa đơn {formatPeriod(p.period)}
            </div>
          </div>
          <b className={`money${p.kind === 'REVERSAL' ? ' danger-text' : ''}`}>
            {p.kind === 'REVERSAL' ? '−' : ''}
            {formatMoney(p.amount)}
          </b>
        </li>
      ))}
    </ul>
  );
}
