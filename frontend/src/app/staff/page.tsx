'use client';
/**
 * Staff (Giáo vụ) home, docs/08 C2: what is waiting for the centre today. Payroll, bank account
 * numbers, the audit trail and role changes stay with the Admin.
 */
import Link from 'next/link';
import { Loaded, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import type { LearningRequestView } from '@/lib/discovery';
import { ROLE_LABEL } from '@/lib/labels';
import type { TutorSummary } from '@/lib/tutors';
import type { InvoiceView, UserView } from '@/lib/types';

export default function StaffHome() {
  const me = useLoad(() => api.get<UserView>('/users/me'));
  const waiting = useLoad(() => api.get<TutorSummary[]>('/tutors', { waiting: 'true' }));
  const overdue = useLoad(() => api.get<InvoiceView[]>('/billing/invoices', { status: 'OVERDUE' }));
  const requests = useLoad(() =>
    api.get<LearningRequestView[]>('/learning-requests', { status: 'SUBMITTED' }),
  );
  return (
    <>
      <h1>Tổng quan giáo vụ</h1>
      <Loaded state={me}>
        {(u) => (
          <p className="muted">
            Xin chào {u.email}
            {u.role && ` · ${ROLE_LABEL[u.role]}`}.
          </p>
        )}
      </Loaded>
      <div className="grid" style={{ marginTop: '1rem' }}>
        <section className="card" aria-label="Yêu cầu học mới">
          <h2>Yêu cầu học mới</h2>
          <Loaded state={requests}>{(list) => <p className="big">{list.length}</p>}</Loaded>
          <Link href="/admin/requests">Ghép gia sư</Link>
        </section>
        <section className="card" aria-label="Hồ sơ gia sư chờ duyệt">
          <h2>Hồ sơ gia sư chờ duyệt</h2>
          <Loaded state={waiting}>{(list) => <p className="big">{list.length}</p>}</Loaded>
          <Link href="/admin/tutors">Duyệt hồ sơ</Link>
        </section>
        <section className="card" aria-label="Hóa đơn quá hạn">
          <h2>Hóa đơn quá hạn</h2>
          <Loaded state={overdue}>{(list) => <p className="big">{list.length}</p>}</Loaded>
          <Link href="/tutor/invoices">Xem hóa đơn</Link>
        </section>
      </div>
      <p className="hint" style={{ marginTop: '1rem' }}>
        Giáo vụ quản lý học sinh, lớp, lịch học, điểm danh, hóa đơn và ghi nhận thanh toán. Chi trả
        công giáo viên, số tài khoản ngân hàng, nhật ký hệ thống và phân quyền do quản trị viên phụ
        trách.
      </p>
    </>
  );
}
