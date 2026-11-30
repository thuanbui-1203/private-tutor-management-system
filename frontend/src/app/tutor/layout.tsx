'use client';
import { AppShell, RoleGate } from '@/components/session';
import { useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { navOf } from '@/lib/nav';
import type { TutorBadge } from '@/lib/timgiasu';

/** Tutor screens; the Admin has them all, Staff those of centre operations (docs/08 C2). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate roles={['TUTOR', 'ADMIN', 'STAFF']}>
      <TutorShell>{children}</TutorShell>
    </RoleGate>
  );
}

function TutorShell({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  const isTutor = session?.role === 'TUTOR';
  // The bell (docs/10 2.7): work to grade, new leave requests, open disputes.
  const badge = useLoad(
    () =>
      isTutor ? api.get<TutorBadge>('/academic/notifications/badge') : Promise.resolve(null),
    [isTutor],
  );
  const count = badge.data?.total ?? 0;
  return (
    <AppShell
      nav={navOf(session?.role)}
      bell={isTutor ? { href: '/tutor', count, label: 'Việc cần làm' } : undefined}
      counts={isTutor ? { '/tutor': count } : undefined}
    >
      {children}
    </AppShell>
  );
}
