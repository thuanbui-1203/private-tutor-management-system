'use client';
/**
 * Staff do not teach (docs/08 C2): a Student or Class they create belongs to a Tutor they pick.
 * Shown to Staff only; a Tutor creates on their own account, an Admin on theirs (BR-AU-01).
 */
import { Field, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import type { UserView } from '@/lib/types';

export function TutorPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (tutorId: string) => void;
}) {
  const tutors = useLoad(() => api.get<UserView[]>('/users', { role: 'TUTOR', status: 'ACTIVE' }));
  return (
    <Field label="Giáo viên phụ trách">
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{tutors.loading ? 'Đang tải…' : 'Chọn giáo viên'}</option>
        {(tutors.data ?? []).map((t) => (
          <option key={t.id} value={t.id}>
            {t.email}
          </option>
        ))}
      </select>
    </Field>
  );
}
