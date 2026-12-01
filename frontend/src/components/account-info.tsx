'use client';
/**
 * "Xem thông tin" of an account on the Users page (docs/11 §8), read-only, by role: a Student's
 * record (code, birth date, school, linked Parents, Classes, note), a Parent with their linked
 * children, or a Staff / Admin account. Staff see it too; no pay or bank data is shown here.
 * Tutors have their own page, /admin/tutors/[id].
 */
import { Badge, DateText, Empty, Loaded, useLoad } from '@/components/ui';
import { formatPhone, useProvinceName } from '@/components/contact-fields';
import { ApiError, api } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/labels';
import type { StudentClassView, UserView } from '@/lib/types';

interface StudentRecord {
  id: string;
  code: string | null;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  provinceCode?: number | null;
  dob: string;
  school: string | null;
  grade: number | null;
  status: string;
  note?: string | null;
  parents: { id: string; fullName: string; isPrimary: boolean; phone?: string | null }[];
}
type AccountRecord =
  | { role: 'STUDENT'; student: StudentRecord }
  | {
      role: 'PARENT';
      parent: {
        id: string;
        fullName: string;
        phone: string | null;
        email: string | null;
        provinceCode: number | null;
        verification?: 'PENDING' | 'VERIFIED' | 'REJECTED';
        rejectionReason?: string | null;
      };
      children: {
        id: string;
        code: string | null;
        fullName: string;
        isPrimary: boolean;
        status: string;
      }[];
    };

const STATUS: Record<UserView['status'], [string, string]> = {
  ACTIVE: ['Đang hoạt động', 'green'],
  PENDING: ['Chờ kích hoạt', 'amber'],
  DISABLED: ['Đã vô hiệu hóa', 'red'],
};

/** Has the centre verified this Parent (docs/hoc-sinh-phu-huynh.md Q1a)? */
const VERIFICATION: Record<'PENDING' | 'VERIFIED' | 'REJECTED', [string, string]> = {
  PENDING: ['Chờ duyệt', 'amber'],
  VERIFIED: ['Đã duyệt', 'green'],
  REJECTED: ['Không được duyệt', 'red'],
};

/** One "label: value" line; a dash when there is no value. */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="row">
      <span className="hint" style={{ minWidth: '10rem' }}>
        {label}
      </span>
      <span>{children ?? '—'}</span>
    </div>
  );
}

export function AccountInfo({ user, onClose }: { user: UserView; onClose: () => void }) {
  const provinceName = useProvinceName();
  const family = user.role === 'STUDENT' || user.role === 'PARENT';
  const record = useLoad(
    () =>
      family
        ? api.get<AccountRecord>(`/students/accounts/${user.id}`).catch((err) => {
            // An account not linked to any record yet.
            if (err instanceof ApiError && err.status === 404) return null;
            throw err;
          })
        : Promise.resolve(null),
    [user.id],
  );
  const studentId = record.data?.role === 'STUDENT' ? record.data.student.id : null;
  const classes = useLoad(
    () =>
      studentId
        ? api.get<StudentClassView[]>(`/students/${studentId}/classes`)
        : Promise.resolve([]),
    [studentId],
  );
  return (
    <section className="card stack" aria-label="Thông tin tài khoản" style={{ marginTop: '1rem' }}>
      <div className="row between">
        <h2 style={{ margin: 0 }}>{user.fullName ?? user.email}</h2>
        <button className="btn secondary small" onClick={onClose}>
          Đóng
        </button>
      </div>
      {!family && (
        <>
          <Row label="Tài khoản">{user.email}</Row>
          <Row label="Số điện thoại">{formatPhone(user.phone)}</Row>
          <Row label="Email">{user.email}</Row>
          <Row label="Tỉnh/thành">{provinceName(user.provinceCode)}</Row>
          <Row label="Vai trò">{user.role ? ROLE_LABEL[user.role] : '—'}</Row>
          <Row label="Trạng thái">
            <Badge tone={STATUS[user.status][1]}>{STATUS[user.status][0]}</Badge>
          </Row>
        </>
      )}
      {family && (
        <Loaded state={record}>
          {(r) =>
            !r ? (
              <Empty>Tài khoản này chưa gắn với hồ sơ học sinh hay phụ huynh nào.</Empty>
            ) : r.role === 'STUDENT' ? (
              <>
                <Row label="Mã định danh">{r.student.code}</Row>
                <Row label="Họ và tên">{r.student.fullName}</Row>
                <Row label="Ngày sinh">
                  <DateText value={r.student.dob} />
                </Row>
                <Row label="Số điện thoại">{formatPhone(r.student.phone)}</Row>
                <Row label="Email">{r.student.email ?? user.email}</Row>
                <Row label="Tỉnh/thành">{provinceName(r.student.provinceCode)}</Row>
                <Row label="Trường">{r.student.school}</Row>
                <Row label="Khối">{r.student.grade}</Row>
                <Row label="Phụ huynh liên kết">
                  {r.student.parents.length
                    ? r.student.parents
                        .map(
                          (p) =>
                            `${p.fullName}${p.isPrimary ? ' (chính)' : ''}${p.phone ? ` · ${formatPhone(p.phone)}` : ''}`,
                        )
                        .join('; ')
                    : '—'}
                </Row>
                <Row label="Lớp">
                  <Loaded state={classes}>
                    {(list) =>
                      list.length ? list.map((c) => c.class.name).join('; ') : 'Chưa học lớp nào'
                    }
                  </Loaded>
                </Row>
                <Row label="Ghi chú">{r.student.note}</Row>
              </>
            ) : (
              <>
                <Row label="Họ và tên">{r.parent.fullName}</Row>
                <Row label="Số điện thoại">{formatPhone(r.parent.phone)}</Row>
                <Row label="Email">{r.parent.email ?? user.email}</Row>
                <Row label="Tỉnh/thành">{provinceName(r.parent.provinceCode)}</Row>
                <Row label="Con liên kết">
                  {r.children.length
                    ? r.children
                        .map((c) => `${c.fullName}${c.code ? ` (${c.code})` : ''}`)
                        .join('; ')
                    : '—'}
                </Row>
                <Row label="Duyệt phụ huynh">
                  {r.parent.verification && (
                    <Badge tone={VERIFICATION[r.parent.verification][1]}>
                      {VERIFICATION[r.parent.verification][0]}
                    </Badge>
                  )}
                  {r.parent.rejectionReason && ` ${r.parent.rejectionReason}`}
                </Row>
                <Row label="Trạng thái tài khoản">
                  <Badge tone={STATUS[user.status][1]}>{STATUS[user.status][0]}</Badge>
                </Row>
              </>
            )
          }
        </Loaded>
      )}
    </section>
  );
}
