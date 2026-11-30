'use client';
import { useParams } from 'next/navigation';
import { useAudience } from '@/components/family';
import { TutorProfileView } from '@/components/tutor-public';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <TutorProfileView tutorId={id} audience={useAudience()} />;
}
