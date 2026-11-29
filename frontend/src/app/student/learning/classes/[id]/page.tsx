'use client';
import { useParams } from 'next/navigation';
import { FamilyClass } from '@/components/classroom';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <FamilyClass classId={id} />;
}
