'use client';
import { AppShell, RoleGate } from '@/components/session';
import { useAuth } from '@/lib/auth';
import { navOf } from '@/lib/nav';

/** Admin screens. Staff open only the ones of centre operations (RoleGate, docs/08 C2). */
export default function Layout({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  return (
    <RoleGate roles={['ADMIN', 'STAFF']}>
      <AppShell nav={navOf(session?.role)}>{children}</AppShell>
    </RoleGate>
  );
}
