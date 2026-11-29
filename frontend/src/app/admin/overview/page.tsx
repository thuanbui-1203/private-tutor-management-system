'use client';
/** Admin home (docs/08 P7): the same console as Staff, plus the Admin's own screens in the menu. */
import { CentreDashboard } from '@/components/dashboard';

export default function AdminOverview() {
  return (
    <>
      <h1>Tổng quan trung tâm</h1>
      <p className="muted">
        Việc đang chờ trung tâm xử lý. Chi trả công, nhật ký hệ thống và phân quyền ở menu trên.
      </p>
      <CentreDashboard />
    </>
  );
}
