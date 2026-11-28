'use client';
import { useParams } from 'next/navigation';
import { TutorProfilePage } from '@/components/discovery';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <TutorProfilePage tutorId={id} />;
}
