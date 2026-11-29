'use client';
import { Suspense } from 'react';
import { FamilyRequestsPage } from '@/components/matching';
import { Loading } from '@/components/ui';

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <FamilyRequestsPage />
    </Suspense>
  );
}
