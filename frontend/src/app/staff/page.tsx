'use client';
/**
 * Staff (Giáo vụ) home, docs/08 C2 and P7: what is waiting for the centre today. Payroll, bank
 * account numbers, the audit trail and role changes stay with the Admin.
 */
import { CentreDashboard } from '@/components/dashboard';
import { Loaded, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/labels';
import type { UserView } from '@/lib/types';

export default function StaffHome() {
  const me = useLoad(() => api.get<UserView>('/users/me'));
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
      <CentreDashboard />
      <p className="hint" style={{ marginTop: '1rem' }}>
        Giáo vụ quản lý học sinh, lớp, lịch học, điểm danh, hóa đơn và ghi nhận thanh toán. Chi trả
        công giáo viên, số tài khoản ngân hàng, nhật ký hệ thống và phân quyền do quản trị viên phụ
        trách.
      </p>
    </>
  );
}
