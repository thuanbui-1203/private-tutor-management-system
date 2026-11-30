'use client';
import { Suspense } from 'react';
import { FindPage } from '@/components/family-pages';
import { Loading } from '@/components/ui';

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <FindPage />
    </Suspense>
  );
}
