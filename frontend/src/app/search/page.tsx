'use client';
import { Suspense } from 'react';
import { PublicSearch } from '@/components/public';
import { Loading } from '@/components/ui';

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <PublicSearch />
    </Suspense>
  );
}
