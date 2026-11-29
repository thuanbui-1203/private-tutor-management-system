'use client';
import { useParams } from 'next/navigation';
import { MatchingRequestPage } from '@/components/matching';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <MatchingRequestPage id={id} />;
}
