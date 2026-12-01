/**
 * The conditions of an up rank (docs/11 §6), one line each with its numbers and whether it holds:
 * "Duyệt Up Rank" and the Tutor's "Xem thông tin" show the same list.
 */
import { Badge } from '@/components/ui';
import { formatDate } from '@/lib/format';
import { RANK_LABEL } from '@/lib/tutors';
import type { UpRankCheck } from '@/lib/uprank';

function Condition({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="row" style={{ gap: '0.5rem', alignItems: 'baseline' }}>
      <Badge tone={ok ? 'green' : 'amber'}>{ok ? 'Đạt' : 'Chưa đạt'}</Badge>
      <span>{children}</span>
    </li>
  );
}

export function UpRankConditions({ check, since }: { check: UpRankCheck; since: string }) {
  const r = check.responsibility;
  const missing = [
    r.noAttendance && `${r.noAttendance} buổi chưa điểm danh`,
    r.noNotes && `${r.noNotes} buổi chưa ghi nội dung`,
    r.ungradedHomework && `${r.ungradedHomework} bài tập chấm trễ`,
  ].filter(Boolean);
  return (
    <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
      <Condition ok={check.seniority.ok}>
        Số tháng dạy {check.seniority.months}/{check.seniority.required} (từ{' '}
        {formatDate(new Date(new Date(since).getTime() + 7 * 3_600_000).toISOString())})
      </Condition>
      <Condition ok={check.rating.ok}>
        Đánh giá trung bình{' '}
        {check.rating.average === null
          ? 'chưa có'
          : `${check.rating.average.toLocaleString('vi-VN')} ★`}{' '}
        trên {check.rating.count} đánh giá đã duyệt (cần ≥ 4,5 và ít nhất 5)
      </Condition>
      <Condition ok={check.violations.ok}>Vi phạm {check.violations.count}</Condition>
      <Condition ok={r.ok}>
        Trách nhiệm: {r.sessions} buổi đã dạy
        {missing.length ? `, còn ${missing.join(', ')}` : ', đủ điểm danh, nội dung buổi, chấm bài'}
      </Condition>
    </ul>
  );
}

/** "Cơ bản → Tiêu chuẩn". */
export const rankStep = (check: UpRankCheck) =>
  `${RANK_LABEL[check.from]} → ${check.to ? RANK_LABEL[check.to] : '—'}`;
