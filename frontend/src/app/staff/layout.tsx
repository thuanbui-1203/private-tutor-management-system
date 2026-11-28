'use client';
import { AppShell, RoleGate } from '@/components/session';
import { STAFF_NAV } from '@/lib/nav';

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate roles={['STAFF']}>
      <AppShell nav={STAFF_NAV}>{children}</AppShell>
    </RoleGate>
  );
}
