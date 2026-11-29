'use client';
import { useParams } from 'next/navigation';
import { TutorClassroom } from '@/components/classroom';
import { useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import type { ClassView } from '@/lib/types';

/** The Class's online classroom (docs/08 §5.1): its Tutor teaches, Staff and Admins look on. */
export default function Page() {
  const { id } = useParams<{ id: string }>();
  const cls = useLoad(() => api.get<ClassView>(`/classes/${id}`), [id]);
  return <TutorClassroom classId={id} className={cls.data?.name} />;
}
