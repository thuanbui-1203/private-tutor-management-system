'use client';
/** Admin: the Tutors and their status; disable / re-enable (BR-CL-08). */
import Link from 'next/link';
import { useState } from 'react';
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
import { ApiError, api, describeError } from '@/lib/api';
import type { UserView } from '@/lib/types';

const STATUS: Record<UserView['status'], [string, string]> = {
  ACTIVE: ['Đang hoạt động', 'green'],
  PENDING: ['Chờ kích hoạt', 'amber'],
  DISABLED: ['Đã vô hiệu hóa', 'red'],
};

export default function AdminHome() {
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const provinceName = useProvinceName();
  const tutors = useLoad(
    () => api.get<UserView[]>('/users', { role: 'TUTOR', status, q: q || undefined }),
    [status, q],
  );
  const [target, setTarget] = useState<{ user: UserView; to: 'ACTIVE' | 'DISABLED' } | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  return (
    <>
      <h1>Gia sư</h1>
      {message && <Notice tone="success">{message}</Notice>}
      <ErrorBox error={error} />
      <ListToolbar
        filters={
          <Field label="Trạng thái">
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Tất cả</option>
              <option value="ACTIVE">Đang hoạt động</option>
              <option value="DISABLED">Đã vô hiệu hóa</option>
            </select>
          </Field>
        }
        search={
          <SearchBox
            value={search}
            onChange={setSearch}
            label="Tìm gia sư"
            placeholder="Mã GS, tên, số điện thoại, tỉnh, email"
          />
        }
      />
      <Loaded state={tutors}>
        {(list) =>
          list.length === 0 ? (
            <Empty>{q ? `Không tìm thấy gia sư nào khớp “${q}”.` : 'Không có gia sư nào.'}</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th className="nowrap">Mã GS</th>
                    <th>Họ và tên</th>
                    <th>Số điện thoại</th>
                    <th>Tỉnh/thành</th>
                    <th>Email</th>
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
                      <td>
                        <DateTime value={u.createdAt} />
                      </td>
                      <td>
                        <Badge tone={STATUS[u.status][1]}>{STATUS[u.status][0]}</Badge>
                      </td>
                      <td>
                        {u.status === 'ACTIVE' && (
                          <button
                            className="btn secondary small"
                            onClick={() => setTarget({ user: u, to: 'DISABLED' })}
                          >
                            Vô hiệu hóa
                          </button>
                        )}
                        {u.status === 'DISABLED' && (
                          <button
                            className="btn secondary small"
                            onClick={() => setTarget({ user: u, to: 'ACTIVE' })}
                          >
                            Kích hoạt lại
                          </button>
                        )}{' '}
                        <Link className="btn secondary small" href={`/admin/tutors/${u.id}`}>
                          Xem thông tin
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loaded>
      <Confirm
        open={target !== null}
        title={
          target?.to === 'DISABLED'
            ? `Vô hiệu hóa ${target?.user.email}?`
            : `Kích hoạt lại ${target?.user.email}?`
        }
        confirmLabel={target?.to === 'DISABLED' ? 'Vô hiệu hóa' : 'Kích hoạt lại'}
        onCancel={() => setTarget(null)}
        onConfirm={async () => {
          const t = target!;
          setTarget(null);
          setError('');
          setMessage('');
          try {
            await api.patch(`/users/${t.user.id}`, { status: t.to });
            setMessage(
              t.to === 'DISABLED'
                ? `Đã vô hiệu hóa ${t.user.email}.`
                : `Đã kích hoạt lại ${t.user.email}.`,
            );
            tutors.reload();
          } catch (err) {
            const open =
              err instanceof ApiError
                ? (err.body as { openClassIds?: string[] })?.openClassIds
                : undefined;
            setError(
              open?.length
                ? `Không vô hiệu hóa được: gia sư còn ${open.length} lớp đang mở. Hãy chuyển hoặc đóng các lớp đó trước.`
                : describeError(err),
            );
          }
        }}
      >
        <p>
          {target?.to === 'DISABLED'
            ? 'Gia sư sẽ bị đăng xuất ngay và không đăng nhập được nữa. Không vô hiệu hóa được khi còn lớp đang mở.'
            : 'Gia sư đăng nhập lại được bình thường.'}
        </p>
      </Confirm>
    </>
  );
}
