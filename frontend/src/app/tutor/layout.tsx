'use client';
import { AppShell, RoleGate } from '@/components/session';
import { useAuth } from '@/lib/auth';
import { navOf } from '@/lib/nav';

/** Tutor screens; the Admin has them all, Staff those of centre operations (docs/08 C2). */
export default function Layout({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  return (
    <RoleGate roles={['TUTOR', 'ADMIN', 'STAFF']}>
      <AppShell nav={navOf(session?.role)}>{children}</AppShell>
    </RoleGate>
  );
}
