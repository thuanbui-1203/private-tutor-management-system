'use client';
import { useParams } from 'next/navigation';
import { AssignmentGrading } from '@/components/classroom';

export default function Page() {
  const { id, assignmentId } = useParams<{ id: string; assignmentId: string }>();
  return <AssignmentGrading classId={id} assignmentId={assignmentId} />;
}
