'use client';
/** A Tutor's public profile for guests (docs/10 2.5); families have their own under /parent, /student. */
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { PublicPage } from '@/components/public';
import { TutorProfileView } from '@/components/tutor-public';
import { Loading } from '@/components/ui';

function Profile() {
  const { id } = useParams<{ id: string }>();
  const slots = useSearchParams().get('slots') ?? undefined;
  return <TutorProfileView tutorId={id} audience={{ kind: 'guest' }} slots={slots} />;
}

export default function Page() {
  return (
    <PublicPage>
      <Suspense fallback={<Loading />}>
        <Profile />
      </Suspense>
    </PublicPage>
  );
}
