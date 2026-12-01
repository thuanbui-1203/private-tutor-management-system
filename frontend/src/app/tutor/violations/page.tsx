'use client';
/** "Vi phạm của tôi" (docs/11 §5): the list arrives with stage S4; until then, where to read the rules. */
import Link from 'next/link';
import { Empty } from '@/components/ui';

export default function MyViolationsPage() {
  return (
    <>
      <h1>Vi phạm của tôi</h1>
      <Empty>
        Chưa có vi phạm nào được ghi nhận. Trang này sẽ liệt kê từng vi phạm, mức phạt và cho bạn
        gửi giải trình.
      </Empty>
      <p className="hint">
        Xem các loại vi phạm và mức phạt ở <Link href="/tutor/rules">Nội quy &amp; Quy định</Link>.
      </p>
    </>
  );
}
