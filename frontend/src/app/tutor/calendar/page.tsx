'use client';
/** Lịch tháng of a Tutor (docs/10 2.8): every Session and due date of their Classes. */
import { MonthCalendar } from '@/components/calendar';
import { PageHead, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import type { ClassView } from '@/lib/types';

export default function TutorCalendarPage() {
  const classes = useLoad(() => api.get<ClassView[]>('/classes'));
  const names = new Map((classes.data ?? []).map((c) => [c.id, c.name]));
  return (
    <>
      <PageHead title="Lịch tháng" sub="Các buổi dạy và hạn nộp bài của mọi lớp bạn dạy." />
      <MonthCalendar
        classNames={names}
        hrefOf={(e) =>
          e.kind === 'SESSION'
            ? `/tutor/sessions/${e.id}/attendance`
            : `/tutor/classes/${e.classId}/learning/${e.id}`
        }
      />
    </>
  );
}
