'use client';
/**
 * Every user and their role. Staff read the list; only the Admin changes a role, which is how
 * the Staff role (Giáo vụ) is granted and revoked (docs/08 C2). ADMIN itself is never offered:
 * it comes from ADMIN_EMAILS.
 */
import Link from 'next/link';
import { useState } from 'react';
import { AccountInfo } from '@/components/account-info';
import {
  Badge,
  Confirm,
  DateTime,
  Empty,
  ErrorBox,
  Field,
  Loaded,
  Notice,
  useLoad,
} from '@/components/ui';
import { formatPhone, useProvinceName } from '@/components/contact-fields';
import { ListToolbar, SearchBox, useDebounced } from '@/components/search-box';
import { api, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ROLE_LABEL } from '@/lib/labels';
import type { Role, UserView } from '@/lib/types';

const STATUS: Record<UserView['status'], [string, string]> = {
  ACTIVE: ['Đang hoạt động', 'green'],
  PENDING: ['Chờ kích hoạt', 'amber'],
  DISABLED: ['Đã vô hiệu hóa', 'red'],
};
/** Roles an Admin may give from this screen. */
const GRANTABLE: Role[] = ['STAFF', 'TUTOR', 'PARENT', 'STUDENT'];
const ROLES: Role[] = ['ADMIN', ...GRANTABLE];

export default function UsersPage() {
  const { session } = useAuth();
  const isAdmin = session?.role === 'ADMIN';
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const provinceName = useProvinceName();
  const users = useLoad(
    () => api.get<UserView[]>('/users', { role, status, q: q || undefined }),
    [role, status, q],
  );
  const [target, setTarget] = useState<UserView | null>(null);
  const [viewing, setViewing] = useState<UserView | null>(null);
  const [to, setTo] = useState<Role>('STAFF');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  return (
    <>
      <h1>Người dùng</h1>
      {!isAdmin && (
        <p className="hint">Chỉ quản trị viên mới đổi được vai trò hoặc vô hiệu hóa tài khoản.</p>
      )}
      {message && <Notice tone="success">{message}</Notice>}
      <ErrorBox error={error} />
      <ListToolbar
        filters={
          <>
            <Field label="Vai trò">
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">Tất cả</option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Trạng thái">
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Tất cả</option>
                <option value="ACTIVE">Đang hoạt động</option>
                <option value="PENDING">Chờ kích hoạt</option>
                <option value="DISABLED">Đã vô hiệu hóa</option>
              </select>
            </Field>
          </>
        }
        search={
          <SearchBox
            value={search}
            onChange={setSearch}
            label="Tìm người dùng"
            placeholder="Mã định danh, tên, số điện thoại, tỉnh, email"
          />
        }
      />
      <Loaded state={users}>
        {(list) =>
          list.length === 0 ? (
            <Empty>
              {q ? `Không tìm thấy người dùng nào khớp “${q}”.` : 'Không có người dùng nào.'}
            </Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th className="nowrap">Mã định danh</th>
                    <th>Họ và tên</th>
                    <th>Số điện thoại</th>
                    <th>Tỉnh/thành</th>
                    <th>Email</th>
                    <th>Vai trò</th>
                    <th>Tham gia</th>
                    <th>Trạng thái</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((u) => (
                    <tr key={u.id}>
                      <td className="nowrap">{u.code ?? '—'}</td>
                      <td>{u.fullName ?? '—'}</td>
                      <td>{formatPhone(u.phone)}</td>
                      <td>{provinceName(u.provinceCode)}</td>
                      <td>{u.email}</td>
                      <td>{u.role ? ROLE_LABEL[u.role] : '—'}</td>
                      <td>
                        <DateTime value={u.createdAt} />
                      </td>
                      <td>
                        <Badge tone={STATUS[u.status][1]}>{STATUS[u.status][0]}</Badge>
                      </td>
                      <td className="row">
                        {isAdmin && u.role !== 'ADMIN' && u.id !== session?.userId && (
                          <button
                            className="btn secondary small"
                            onClick={() => {
                              setTo(u.role === 'STAFF' ? 'TUTOR' : 'STAFF');
                              setTarget(u);
                            }}
                          >
                            Đổi vai trò
                          </button>
                        )}
                        {u.role === 'TUTOR' ? (
                          <Link className="btn secondary small" href={`/admin/tutors/${u.id}`}>
                            Xem thông tin
                          </Link>
                        ) : (
                          <button
                            className="btn secondary small"
                            aria-expanded={viewing?.id === u.id}
                            onClick={() => setViewing(viewing?.id === u.id ? null : u)}
                          >
                            Xem thông tin
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loaded>
      {viewing && <AccountInfo key={viewing.id} user={viewing} onClose={() => setViewing(null)} />}
      <Confirm
        open={target !== null}
        title={`Đổi vai trò của ${target?.email}?`}
        confirmLabel="Đổi vai trò"
        onCancel={() => setTarget(null)}
        onConfirm={async () => {
          const t = target!;
          setTarget(null);
          setError('');
          setMessage('');
          try {
            await api.patch(`/users/${t.id}`, { role: to });
            setMessage(`Đã đổi vai trò của ${t.email} thành ${ROLE_LABEL[to]}.`);
            users.reload();
          } catch (err) {
            setError(describeError(err));
          }
        }}
      >
        <Field label="Vai trò mới">
          <select value={to} onChange={(e) => setTo(e.target.value as Role)}>
            {GRANTABLE.filter((r) => r !== target?.role).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </Field>
        <p>
          Người dùng sẽ bị đăng xuất ngay và đăng nhập lại với vai trò mới. Giáo vụ quản lý học
          sinh, lớp, lịch, điểm danh và hóa đơn, nhưng không chi lương, không xem số tài khoản ngân
          hàng, nhật ký hay phân quyền.
        </p>
      </Confirm>
    </>
  );
}
