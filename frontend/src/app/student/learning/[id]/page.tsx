'use client';
import { useParams } from 'next/navigation';
import { FamilyAssignment } from '@/components/classroom';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <FamilyAssignment assignmentId={id} />;
}
