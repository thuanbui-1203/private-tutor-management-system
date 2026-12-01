'use client';
import { AppShell, RoleGate } from '@/components/session';
import { useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { navOf, tutorNav } from '@/lib/nav';
import { isHiredTutor, type TutorProfileView } from '@/lib/tutors';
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
    () => (isTutor ? api.get<TutorBadge>('/academic/notifications/badge') : Promise.resolve(null)),
    [isTutor],
  );
  const count = badge.data?.total ?? 0;
  // Hired Tutors also get "Nội quy & Quy định" and "Vi phạm của tôi" (docs/11 §4).
  const profile = useLoad(
    () => (isTutor ? api.get<TutorProfileView>('/tutors/me') : Promise.resolve(null)),
    [isTutor],
  );
  const hired = !!profile.data && isHiredTutor(profile.data);
  return (
    <AppShell
      nav={isTutor ? tutorNav(hired) : navOf(session?.role)}
      bell={isTutor ? { href: '/tutor', count, label: 'Việc cần làm' } : undefined}
      counts={isTutor ? { '/tutor': count } : undefined}
    >
      {children}
    </AppShell>
  );
}
