'use client';
/**
 * Parent and Student screens share this: which Student is being looked at (a Parent may have
 * several children, a Student only themselves) and whether the viewer is that Student's
 * Payer. Billing is shown only when the API says so (student-service sends `payer` only to
 * whoever may see fees), never guessed from the Student's age (BR-ST-05, BR-ST-06).
 */
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import type { Audience } from '@/components/search';
import { FAMILY_ICONS, MORE_GROUP } from '@/lib/nav';
import type { FamilyBadge } from '@/lib/timgiasu';
import { createContext, useContext, useMemo, useState } from 'react';
import { SessionBadge } from '@/components/badges';
import { StudentSetup } from '@/components/family-link';
import { AppShell, type NavItem } from '@/components/session';
import { AttendanceHistoryView } from '@/components/attendance-history';
import { InvoiceDetail } from '@/components/invoice';
import { Empty, EmptyState, ErrorBox, Loaded, Loading, Notice, useLoad } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { addDays, ageOn, formatDate, initialOf, todayVn, weekdayOf } from '@/lib/format';
import type { InvoiceView, SessionView, StudentClassView, StudentView } from '@/lib/types';

interface Family {
  /** Everyone the viewer may look at (one entry for a Student). */
  students: StudentView[];
  /** The child being looked at; with "Tất cả", the first one (pages that need one child ask). */
  current: StudentView;
  /** A Parent chose "Tất cả" in the child switcher. */
  all: boolean;
  /** A child's id, or 'ALL'. */
  select(id: string): void;
  /** Whether the viewer receives and settles `current`'s Invoices. */
  isPayer: boolean;
  /**
   * Whether the viewer sees `current`'s tuition: the Payer, or a Student under 18 reading their
   * own (docs/10 2.11, read-only). The API decides; this only hides what it would refuse.
   */
  seesTuition: boolean;
  /** `current` is under 18. */
  minor: boolean;
  /** `/parent` or `/student`. */
  base: string;
  /** A Parent acting in their child's learner screens ("Xem như con", docs/08 §3.1). */
  actingAsChild: boolean;
  /** Unread activity per Student (docs/10 2.7), and a way to refresh it after marking read. */
  unread: Map<string, number>;
  refreshBadge(): void;
}

const FamilyContext = createContext<Family | null>(null);
const SELECTED_KEY = 'tms.selectedChild';
const ACT_AS_KEY = 'tms.actAsChild';
const ALL = 'ALL';

export function useFamily(): Family {
  const ctx = useContext(FamilyContext);
  if (!ctx) throw new Error('useFamily outside <FamilyShell>');
  return ctx;
}

function readSelected(): string | null {
  try {
    return window.localStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

/** The family, or null on the Family page before any child is linked (docs/08 §3.1). */
export function useOptionalFamily(): Family | null {
  return useContext(FamilyContext);
}

function readActAs(): boolean {
  try {
    return window.localStorage.getItem(ACT_AS_KEY) === '1';
  } catch {
    return false;
  }
}

/** Pages that show every child at once when a Parent picks "Tất cả". */
const ALL_CHILDREN_PAGES = ['', '/activity', '/billing', '/family'];

/** The search audience of the current child (docs/10 G3): who sends a request, whose slots. */
export function useAudience(): Extract<Audience, { kind: 'family' }> {
  const { current, base, minor } = useFamily();
  const { session } = useAuth();
  const isParent = session?.role === 'PARENT';
  return {
    kind: 'family',
    base,
    studentId: current.id,
    studentName: current.fullName,
    slotsOf: isParent ? current.id : 'mine',
    sender: isParent ? 'PARENT' : minor ? 'MINOR_STUDENT' : 'ADULT_STUDENT',
    grade: current.grade,
  };
}

/** Loads the viewer's Student(s), then renders the menu (billing only for the Payer). */
export function FamilyShell({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  const pathname = usePathname();
  const isParent = session?.role === 'PARENT';
  const base = isParent ? '/parent' : '/student';
  const list = useLoad(
    () =>
      isParent
        ? api.get<StudentView[]>('/parents/me/children')
        : api.get<StudentView>('/students/me').then((s) => [s]),
    [isParent],
  );
  // Screens render only after the list loads in the browser, so reading storage here is safe.
  const [selected, setSelected] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : readSelected(),
  );
  const [actAsSetting, setActAsSetting] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : readActAs(),
  );
  const ids = (list.data ?? []).map((s) => s.id).join(',');
  // The bell (docs/10 2.7): unread activity of each child, at most 10 per call.
  const badge = useLoad(
    () =>
      ids
        ? api.get<FamilyBadge>('/academic/notifications/badge', {
            studentIds: ids.split(',').slice(0, 10).join(','),
          })
        : Promise.resolve<FamilyBadge>({ total: 0, students: [] }),
    [ids],
  );
  const unread = useMemo(
    () => new Map((badge.data?.students ?? []).map((s) => [s.studentId, s.unread])),
    [badge.data],
  );
  const refreshBadge = badge.reload;

  const family = useMemo<Family | null>(() => {
    const students = list.data ?? [];
    if (students.length === 0) return null;
    const all = isParent && students.length > 1 && selected === ALL;
    const current = students.find((s) => s.id === selected) ?? students[0];
    // "Xem như con" (docs/08 §3.1): only for a child without an account of their own.
    const actingAsChild = isParent && !all && actAsSetting && current.hasAccount === false;
    const minor = ageOn(current.dob) < 18;
    const isPayer =
      !actingAsChild && (isParent ? current.payer === 'PRIMARY_PARENT' : current.payer === 'SELF');
    return {
      students,
      current,
      all,
      base,
      actingAsChild,
      isPayer,
      minor,
      seesTuition: isPayer || (!isParent && minor),
      unread,
      refreshBadge,
      select(id) {
        setSelected(id);
        try {
          window.localStorage.setItem(SELECTED_KEY, id);
        } catch {
          // private mode: the choice just is not remembered
        }
      },
    };
  }, [list.data, selected, base, isParent, actAsSetting, unread, refreshBadge]);

  function setActAs(on: boolean) {
    setActAsSetting(on);
    try {
      window.localStorage.setItem(ACT_AS_KEY, on ? '1' : '0');
    } catch {
      // private mode
    }
  }

  const I = FAMILY_ICONS;
  const LEARN = 'Học tập';
  const FIND = 'Tìm và đăng ký';
  const MONEY = 'Học phí';
  // Less frequent screens, folded under "Thêm" (docs/10 2.13): the drawer leads with finding a
  // tutor and the week's learning, not with every page there is.
  const MORE = MORE_GROUP;
  const home: NavItem = { href: base, label: 'Trang chủ', icon: I.Home };
  const activity: NavItem = {
    href: `${base}/activity`,
    label: 'Hoạt động',
    icon: I.Activity,
    group: LEARN,
  };
  const calendar: NavItem = {
    href: `${base}/calendar`,
    label: 'Lịch tháng',
    icon: I.CalendarDays,
    group: LEARN,
  };
  const learning: NavItem = {
    href: `${base}/learning`,
    label: 'Bài tập',
    icon: I.ListChecks,
    group: LEARN,
  };
  // One search for classes and tutors (docs/10 2.4); the older catalog and directory pages stay
  // reachable from it and from links, but are not listed twice.
  const find: NavItem = {
    href: `${base}/find`,
    label: 'Tìm gia sư',
    icon: I.Search,
    group: FIND,
    also: [`${base}/catalog`, `${base}/tutors`],
    primary: true,
  };
  const learnerNav: NavItem[] = [
    home,
    activity,
    { href: `${base}/schedule`, label: 'Lịch học', icon: I.CalendarRange, group: LEARN },
    calendar,
    // The online classroom: assignments, notes and materials, progress (docs/08 §5.1).
    learning,
    { href: `${base}/grades`, label: 'Bảng điểm', icon: I.GraduationCap, group: LEARN },
    // Before and after a Session: leave requests, confirmation or dispute (docs/08 §5.2).
    { href: `${base}/leave`, label: 'Xin nghỉ', icon: I.CalendarX, group: LEARN },
    {
      href: `${base}/confirmations`,
      label: 'Xác nhận buổi học',
      icon: I.MessageSquareWarning,
      group: LEARN,
    },
    { href: `${base}/progress`, label: 'Tiến trình', icon: I.LineChart, group: MORE },
    { href: `${base}/attendance`, label: 'Chuyên cần', icon: I.BadgeCheck, group: MORE },
    { href: `${base}/profile`, label: 'Hồ sơ học tập', icon: I.UserRound, group: MORE },
    { href: `${base}/survey`, label: 'Khảo sát đầu vào', icon: I.ClipboardList, group: MORE },
  ];
  // Finding Classes and Tutors, and proposals to Parents (docs/08 §4.1, docs/10 G3).
  const discoveryNav: NavItem[] = [
    find,
    // Learning requests to the centre: matching, free trial (docs/08 §4.2).
    { href: `${base}/requests`, label: 'Yêu cầu học', icon: I.FileText, group: FIND },
    {
      href: `${base}/proposals`,
      label: isParent ? 'Đề xuất của con' : 'Đề xuất',
      icon: I.Send,
      group: FIND,
    },
    { href: `${base}/favourites`, label: 'Yêu thích', icon: I.Heart, group: FIND },
  ];
  const tuition: NavItem = {
    href: `${base}/billing`,
    label: 'Học phí',
    icon: I.Receipt,
    group: MONEY,
  };
  const nav: NavItem[] = family?.actingAsChild
    ? learnerNav
    : [
        ...learnerNav.slice(0, 1),
        ...discoveryNav,
        ...learnerNav.slice(1),
        ...(family?.seesTuition || family?.all ? [tuition] : []),
        ...(family?.isPayer && !family.all
          ? [
              {
                href: `${base}/bank-account`,
                label: 'Tài khoản ngân hàng',
                icon: I.Landmark,
                group: MORE,
              },
            ]
          : []),
        { href: `${base}/family`, label: 'Gia đình', icon: I.ShieldCheck, group: MORE },
      ];
  // Phones (docs/10 G1): the main destinations at the bottom; tuition for whoever sees it.
  const bottom: NavItem[] = family?.actingAsChild
    ? [home, activity, learning, calendar]
    : [
        home,
        find,
        activity,
        family?.seesTuition || family?.all ? tuition : learning,
        { ...calendar, label: 'Lịch' },
      ];
  const onFamilyPage = pathname === `${base}/family` || pathname.startsWith(`${base}/family/`);
  const studentWithoutProfile =
    !isParent && list.error instanceof ApiError && list.error.kind === 'not-found';
  const sub = pathname.slice(base.length);
  const needsOneChild = family?.all && !ALL_CHILDREN_PAGES.includes(sub);
  const unreadNow = family
    ? family.all
      ? (badge.data?.total ?? 0)
      : (unread.get(family.current.id) ?? 0)
    : 0;

  return (
    <AppShell
      nav={studentWithoutProfile ? [] : nav}
      bottom={studentWithoutProfile || !family ? undefined : bottom}
      bell={
        family
          ? { href: `${base}/activity`, count: badge.data?.total ?? 0, label: 'Hoạt động mới' }
          : undefined
      }
      counts={{ [`${base}/activity`]: unreadNow }}
    >
      {list.loading && !list.data ? (
        <Loading />
      ) : studentWithoutProfile ? (
        <StudentSetup onDone={list.reload} />
      ) : list.error ? (
        <ErrorBox error={list.error} onRetry={list.reload} />
      ) : !family && !onFamilyPage ? (
        <EmptyState icon={FAMILY_ICONS.Users} title="Tài khoản chưa liên kết với học sinh nào">
          <Link href={`${base}/family`}>Vào trang Gia đình</Link> để thêm hồ sơ con hoặc nhập mã
          liên kết do con gửi.
        </EmptyState>
      ) : (
        // One tree with or without a family, so the Family page keeps its state when the first
        // child appears. Only the Family page renders without one (useOptionalFamily).
        <FamilyReload.Provider value={list.reload}>
          <FamilyContext.Provider value={family}>
            {family && isParent && <ChildSwitcher />}
            {family && isParent && !family.all && family.current.hasAccount === false && (
              <ActAsBar on={family.actingAsChild} name={family.current.fullName} set={setActAs} />
            )}
            {needsOneChild ? <PickOneChild /> : children}
          </FamilyContext.Provider>
        </FamilyReload.Provider>
      )}
    </AppShell>
  );
}

/** Reloads the family list (after a child is added or a code accepted). */
const FamilyReload = createContext<() => void>(() => undefined);
export const useFamilyReload = () => useContext(FamilyReload);

/**
 * "Xem như con" (docs/08 §3.1): a Parent of a child without an account sees the child's learner
 * screens; everything they do there is recorded as done by them (`actedBy`).
 */
function ActAsBar({ on, name, set }: { on: boolean; name: string; set(on: boolean): void }) {
  return on ? (
    <Notice tone="warning">
      <span className="row between">
        <span>
          Đang <b>xem như con</b>: {name}. Mọi thao tác được ghi là do bạn thực hiện.
        </span>
        <button type="button" className="btn secondary small" onClick={() => set(false)}>
          Thoát chế độ xem như con
        </button>
      </span>
    </Notice>
  ) : (
    <p className="row act-as">
      <button type="button" className="btn secondary small" onClick={() => set(true)}>
        Xem như con
      </button>
      <span className="hint">{name} chưa có tài khoản riêng: bạn có thể làm thay cho con.</span>
    </p>
  );
}

/**
 * The Parent's child switcher (docs/10 G3): every child, or "Tất cả" with two or more. Shown with
 * one child too, so a Parent always sees whose screens these are and where to add another.
 */
function ChildSwitcher() {
  const { students, current, all, select, unread, base } = useFamily();
  return (
    <div className="switcher" role="group" aria-label="Đang xem">
      <span className="switcher-label" aria-hidden="true">
        Đang xem
      </span>
      <div className="chips">
        {students.length > 1 && (
          <button type="button" className="chip" aria-pressed={all} onClick={() => select(ALL)}>
            Tất cả
          </button>
        )}
        {students.map((s) => {
          const n = unread.get(s.id) ?? 0;
          return (
            <button
              key={s.id}
              type="button"
              className="chip"
              aria-pressed={!all && current.id === s.id}
              onClick={() => select(s.id)}
            >
              <span className="chip-avatar" aria-hidden="true">
                {initialOf(s.fullName)}
              </span>
              {s.fullName}
              {n > 0 && (
                <span className="count-dot" aria-label={`${n} chưa xem`}>
                  {n}
                </span>
              )}
            </button>
          );
        })}
        {students.length === 1 && (
          <Link className="chip ghost" href={`${base}/family`}>
            + Thêm con
          </Link>
        )}
      </div>
    </div>
  );
}

/** A page about one child, opened with "Tất cả": ask which. */
function PickOneChild() {
  const { students, select } = useFamily();
  return (
    <EmptyState icon={FAMILY_ICONS.Users} title="Trang này xem cho từng con">
      <p>Chọn con để tiếp tục:</p>
      <div className="chips" style={{ justifyContent: 'center' }}>
        {students.map((s) => (
          <button key={s.id} type="button" className="chip" onClick={() => select(s.id)}>
            {s.fullName}
          </button>
        ))}
      </div>
    </EmptyState>
  );
}

/** The current Student's Classes, as a classId → name map. */
export function useClassNames(studentId: string) {
  const classes = useLoad(
    () => api.get<StudentClassView[]>(`/students/${studentId}/classes`),
    [studentId],
  );
  return useMemo(
    () => new Map((classes.data ?? []).map((c) => [c.class.id, c.class.name])),
    [classes.data],
  );
}

/** Upcoming Sessions for 4 weeks, with cancelled and moved ones clearly marked. */
export function UpcomingSessions() {
  const { current } = useFamily();
  const names = useClassNames(current.id);
  const from = todayVn();
  const sessions = useLoad(
    () =>
      api.get<SessionView[]>('/sessions', { studentId: current.id, from, to: addDays(from, 28) }),
    [current.id],
  );
  return (
    <section aria-label="Lịch học sắp tới">
      <h1>Lịch học của {current.fullName}</h1>
      <Loaded state={sessions}>
        {(list) =>
          list.length === 0 ? (
            <Empty>Không có buổi học nào trong 4 tuần tới.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th>Giờ</th>
                    <th>Lớp</th>
                    <th>Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((s) => (
                    <tr key={s.id}>
                      <td>
                        {weekdayOf(s.date)}, {formatDate(s.date)}
                      </td>
                      <td>
                        {s.startTime}–{s.endTime}
                      </td>
                      <td>{names.get(s.classId) ?? '—'}</td>
                      <td>
                        <SessionBadge status={s.status} />
                        {s.status === 'CANCELLED' && s.cancelReason && (
                          <div className="hint">Lý do: {s.cancelReason}</div>
                        )}
                        {s.status === 'RESCHEDULED' && (
                          <div className="hint">Buổi này đã được dời sang giờ khác</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loaded>
    </section>
  );
}

/** The current Student's monthly Attendance: only their own records (BR-SC-10). */
export function FamilyAttendance() {
  const { current } = useFamily();
  const names = useClassNames(current.id);
  return (
    <>
      <h1>Chuyên cần của {current.fullName}</h1>
      <AttendanceHistoryView studentId={current.id} classNames={names} />
    </>
  );
}

/** One Invoice, read-only, with VietQR while something is owed. */
export function FamilyInvoice() {
  const { id } = useParams<{ id: string }>();
  const { base } = useFamily();
  const invoice = useLoad(() => api.get<InvoiceView>(`/billing/invoices/${id}`), [id]);
  return (
    <>
      <p>
        <Link href={`${base}/billing`}>← Học phí</Link>
      </p>
      <Loaded state={invoice}>
        {(inv) => (
          <InvoiceDetail invoice={inv} canManage={false} onChanged={() => invoice.reload()} />
        )}
      </Loaded>
    </>
  );
}
