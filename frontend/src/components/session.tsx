'use client';
/** Wiring between the auth module, the API client and routing. */
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, LogOut, Menu, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Logo } from './brand';
import { api, configureApi } from '@/lib/api';
import { initialOf } from '@/lib/format';
import { AuthProvider, useAuth } from '@/lib/auth';
import { HOME_OF, ROLE_LABEL } from '@/lib/labels';
import { MORE_GROUP, staffMayOpen, tutorMayOpen } from '@/lib/nav';
import type { NavItem } from '@/lib/nav';
import type { Role } from '@/lib/types';
import { Loading, ToastProvider } from './ui';

/** Gives the API client the current ID token, and signs out on 401 (revoked or expired). */
function ApiBridge() {
  const auth = useAuth();
  const router = useRouter();
  useEffect(() => {
    configureApi({
      idToken: () => auth.idToken(),
      onUnauthorized: () => {
        void auth.signOut().then(() => router.replace('/login?reason=session'));
      },
    });
  }, [auth, router]);
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <ApiBridge />
      <ToastProvider>{children}</ToastProvider>
    </AuthProvider>
  );
}

/**
 * Lets only `roles` through. Not signed in, or e-mail not verified yet → /login (which asks
 * for the verification); signed in without a role → finish signing up; another role → "no
 * permission". UX only: the gateway and services enforce.
 */
export function RoleGate({ roles, children }: { roles: Role[]; children: React.ReactNode }) {
  const { session, loading, signedOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (loading) return;
    if (!session || !session.emailVerified)
      router.replace(signedOut ? '/login' : `/login?next=${encodeURIComponent(pathname)}`);
    else if (!session.role) router.replace('/register?complete=1');
  }, [loading, session, signedOut, router, pathname]);
  if (loading || !session || !session.emailVerified || !session.role)
    return (
      <main className="centered">
        <Loading />
      </main>
    );
  if (!roles.includes(session.role)) return <Forbidden home={HOME_OF[session.role]} />;
  // Staff share the Admin / Tutor screens, but only those of centre operations (docs/08 C2).
  if (session.role === 'STAFF' && !staffMayOpen(pathname))
    return <Forbidden home={HOME_OF.STAFF} />;
  // Tuition is the centre's (docs/08 C10): a Tutor never opens the invoice screens.
  if (session.role === 'TUTOR' && !tutorMayOpen(pathname))
    return <Forbidden home={HOME_OF.TUTOR} />;
  return <>{children}</>;
}

export function Forbidden({ home }: { home?: string }) {
  return (
    <main className="centered">
      <h1>Bạn không có quyền xem trang này</h1>
      <p>
        Trang này dành cho vai trò khác. Nếu bạn nghĩ đây là nhầm lẫn, hãy liên hệ giáo viên hoặc
        quản trị viên.
      </p>
      <Link className="btn primary" href={home ?? '/'}>
        Về trang của tôi
      </Link>
    </main>
  );
}

export type { NavItem } from '@/lib/nav';

/** A role's home (`/tutor`) is active only on itself; sections also on their sub-pages. */
const isActive = (pathname: string, href: string) =>
  pathname === href || (href.split('/').length > 2 && pathname.startsWith(`${href}/`));
const navActive = (pathname: string, n: NavItem) =>
  isActive(pathname, n.href) || (n.also ?? []).some((h) => isActive(pathname, h));

/** The items of a menu by drawer section, in the order the sections first appear. */
function groupsOf(nav: NavItem[]) {
  const groups: { label: string | null; items: NavItem[] }[] = [];
  for (const n of nav) {
    const label = n.group ?? null;
    let g = groups.find((x) => x.label === label);
    if (!g) groups.push((g = { label, items: [] }));
    g.items.push(n);
  }
  // The folded "Thêm" section always comes last.
  return [
    ...groups.filter((g) => g.label !== MORE_GROUP),
    ...groups.filter((g) => g.label === MORE_GROUP),
  ];
}

/**
 * The signed-in person's name for the top bar: Tutors, Parents and Students have one in their
 * own profile; the centre's accounts (Admin, Staff) have only an e-mail address.
 */
function useDisplayName(role: Role | null | undefined): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const path =
      role === 'TUTOR'
        ? '/tutors/me'
        : role === 'PARENT'
          ? '/parents/me'
          : role === 'STUDENT'
            ? '/students/me'
            : null;
    if (!path) return;
    api
      .get<{ displayName?: string | null; fullName?: string | null }>(path)
      .then((data) => {
        if (live) setName(data?.displayName?.trim() || data?.fullName?.trim() || null);
      })
      // No profile yet (a new account): the e-mail address stays.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [role]);
  return name;
}

/**
 * The signed-in layout (docs/10 §3): a night-sky top bar with the logo, the notification bell
 * and the user; a left drawer with the role's menu by section (a slide-over on phones); and,
 * for Parents and Students on phones, a bottom navigation bar with the main destinations.
 */
export function AppShell({
  nav,
  children,
  bottom,
  bell,
  counts,
}: {
  nav: NavItem[];
  children: React.ReactNode;
  /** Phone bottom navigation (Parent, Student), at most five items. */
  bottom?: NavItem[];
  /** The bell in the top bar: where it leads and how many unread items. */
  bell?: { href: string; count: number; label: string };
  /** Unread counts shown next to menu items, by href. */
  counts?: Record<string, number>;
}) {
  const { session, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // A new page closes the phone drawer.
  const [seen, setSeen] = useState(pathname);
  if (seen !== pathname) {
    setSeen(pathname);
    setOpen(false);
  }
  const home = session?.role ? HOME_OF[session.role] : '/';
  const name = useDisplayName(session?.role);
  return (
    <div className={`app${bottom?.length ? ' has-bottom' : ''}`}>
      <header className="app-top">
        {nav.length > 0 && (
          <button
            type="button"
            className="icon-btn menu-toggle"
            aria-expanded={open}
            aria-controls="drawer"
            aria-label={open ? 'Đóng menu' : 'Mở menu'}
            onClick={() => setOpen(!open)}
          >
            {open ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
          </button>
        )}
        <Logo href={home} />
        <span className="spacer" />
        {bell && (
          <Link
            href={bell.href}
            className="icon-btn"
            aria-label={bell.count > 0 ? `${bell.label}: ${bell.count} mục mới` : bell.label}
          >
            <Bell size={21} aria-hidden="true" />
            {bell.count > 0 && (
              <span
                className="count-dot"
                style={{ position: 'absolute', top: 2, right: 0 }}
                aria-hidden="true"
              >
                {bell.count > 99 ? '99+' : bell.count}
              </span>
            )}
          </Link>
        )}
        <div className="who">
          <span className="who-name" title={session?.email}>
            <span>{name ?? session?.email}</span>
            {session?.role && <small>{ROLE_LABEL[session.role]}</small>}
          </span>
          <span className="avatar" aria-hidden="true">
            {name ? initialOf(name) : (session?.email ?? '?').slice(0, 1).toUpperCase()}
          </span>
          <button
            type="button"
            className="btn secondary small"
            onClick={async () => {
              await signOut();
              router.replace('/login');
            }}
          >
            <LogOut size={16} aria-hidden="true" />
            Đăng xuất
          </button>
        </div>
      </header>
      <div className="app-body">
        {nav.length > 0 && (
          <nav id="drawer" className={`drawer${open ? ' open' : ''}`} aria-label="Menu chính">
            {groupsOf(nav).map((g) => {
              const items = (
                <ul>
                  {g.items.map((n) => {
                    const active = navActive(pathname, n);
                    const count = counts?.[n.href] ?? 0;
                    return (
                      <li key={n.href}>
                        <Link
                          href={n.href}
                          className={`${active ? 'active' : ''}${n.primary ? ' primary' : ''}`}
                          aria-current={active ? 'page' : undefined}
                        >
                          {n.icon && <n.icon size={18} aria-hidden="true" />}
                          {n.label}
                          {count > 0 && (
                            <span className="count-dot" aria-label={`${count} chưa xem`}>
                              {count}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              );
              if (g.label === MORE_GROUP)
                return (
                  <details
                    className="drawer-group drawer-more"
                    key={g.label}
                    open={g.items.some((n) => navActive(pathname, n)) || undefined}
                  >
                    <summary className="drawer-group-label">{g.label}</summary>
                    {items}
                  </details>
                );
              return (
                <div className="drawer-group" key={g.label ?? 'home'}>
                  {g.label && <span className="drawer-group-label">{g.label}</span>}
                  {items}
                </div>
              );
            })}
          </nav>
        )}
        {open && <div className="drawer-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
        <div className="app-main">
          <main id="main" className="content">
            {children}
          </main>
        </div>
      </div>
      {bottom && bottom.length > 0 && (
        <nav className="bottom-nav" aria-label="Điều hướng nhanh">
          {bottom.map((n) => {
            const active = navActive(pathname, n);
            const count = counts?.[n.href] ?? 0;
            return (
              <Link
                key={n.href}
                href={n.href}
                className={active ? 'active' : ''}
                aria-current={active ? 'page' : undefined}
              >
                {n.icon && <n.icon size={22} aria-hidden="true" />}
                {n.label}
                {count > 0 && (
                  <span className="count-dot" aria-label={`${count} chưa xem`}>
                    {count}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
