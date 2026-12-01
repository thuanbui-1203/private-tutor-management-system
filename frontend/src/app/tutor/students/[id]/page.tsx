'use client';
import {
  formatPhone,
  isVnPhone,
  PHONE_HINT,
  PhoneInput,
  phoneDigits,
  ProvinceSelect,
  useProvinceName,
} from '@/components/contact-fields';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { AttendanceHistoryView } from '@/components/attendance-history';
import { EnrollmentBadge, StudentStatusBadge } from '@/components/badges';
import { BalanceSection } from '@/components/invoice';
import { StudentLearning } from '@/components/tutor-student';
import {
  ActionButton,
  Confirm,
  DateText,
  Empty,
  ErrorBox,
  Field,
  Loaded,
  Notice,
  useLoad,
} from '@/components/ui';
import { api, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ageOn } from '@/lib/format';
import { FEE_TYPE_LABEL, STUDENT_STATUS_LABEL } from '@/lib/labels';
import type { StudentClassView, StudentStatus, StudentView } from '@/lib/types';

/** docs/diagrams/09: which statuses a Student can move to (GRADUATED is final). */
const NEXT_STATUS: Record<StudentStatus, StudentStatus[]> = {
  ACTIVE: ['PAUSED', 'GRADUATED', 'DROPPED'],
  PAUSED: ['ACTIVE', 'DROPPED'],
  DROPPED: ['ACTIVE'],
  GRADUATED: [],
};
const STATUS_EFFECT: Partial<Record<StudentStatus, string>> = {
  PAUSED: 'Các ghi danh sẽ tạm dừng; sau 60 ngày tạm nghỉ, học sinh tự chuyển sang nghỉ học.',
  DROPPED: 'Học sinh sẽ được rút khỏi mọi lớp. Các buổi đã học vẫn được tính phí.',
  GRADUATED: 'Học sinh sẽ được rút khỏi mọi lớp và không thể học lại.',
};
/** 403 from student-service: the Student is shared with another Tutor, or no longer taught (docs/08 P1). */
const NOT_YOURS_TO_CHANGE = {
  403: 'Học sinh này đang học cả lớp của gia sư khác, hoặc bạn không còn dạy em: chỉ Giáo vụ hoặc quản trị viên mới thay đổi được.',
};

export default function StudentDetailPage() {
  const { id } = useParams<{ id: string }>();
  // Tuition is the centre's (docs/08 C10): a Tutor does not see what the family owes.
  const centre = useAuth().session?.role !== 'TUTOR';
  const provinceName = useProvinceName();
  const student = useLoad(() => api.get<StudentView>(`/students/${id}`), [id]);
  const classes = useLoad(() => api.get<StudentClassView[]>(`/students/${id}/classes`), [id]);
  const [editing, setEditing] = useState(false);
  const [nextStatus, setNextStatus] = useState<StudentStatus | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string>('');

  return (
    <Loaded state={student}>
      {(s) => {
        const primary = s.parents.find((p) => p.isPrimary);
        const inviteTarget = s.email
          ? { email: s.email, fullName: s.fullName, role: 'STUDENT' as const, who: 'học sinh' }
          : primary?.email
            ? {
                email: primary.email,
                fullName: primary.fullName,
                role: 'PARENT' as const,
                who: 'phụ huynh chính',
              }
            : null;
        return (
          <>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h1>
                {s.fullName} <StudentStatusBadge status={s.status} />
              </h1>
              <Link href="/tutor/students">← Danh sách học sinh</Link>
            </div>
            {message && <Notice tone="success">{message}</Notice>}
            <ErrorBox error={error} />

            {editing && centre ? (
              <EditStudent
                student={s}
                onDone={(updated) => {
                  setEditing(false);
                  if (updated) {
                    student.setData({ ...s, ...updated });
                    setMessage('Đã lưu thay đổi.');
                  }
                }}
              />
            ) : (
              <section className="card">
                <div className="grid">
                  <div>
                    <div className="hint">Ngày sinh</div>
                    <DateText value={s.dob} /> ({ageOn(s.dob)} tuổi)
                  </div>
                  {/* No direct Tutor–family contact (docs/08 G11): only the centre sees it. */}
                  {centre && (
                    <div>
                      <div className="hint">Email</div>
                      {s.email ?? '—'}
                    </div>
                  )}
                  {centre && (
                    <div>
                      <div className="hint">Số điện thoại · Tỉnh/thành</div>
                      {formatPhone(s.phone)} · {provinceName(s.provinceCode)}
                    </div>
                  )}
                  <div>
                    <div className="hint">Trường / lớp</div>
                    {[s.school, s.grade && `Lớp ${s.grade}`].filter(Boolean).join(' · ') || '—'}
                  </div>
                  {centre && (
                    <div>
                      <div className="hint">Người thanh toán</div>
                      {s.payer === 'SELF'
                        ? 'Học sinh tự thanh toán'
                        : `Phụ huynh chính${primary ? `: ${primary.fullName}` : ''}`}
                      {s.payerContact && (
                        <div className="hint">
                          {[s.payerContact.email, s.payerContact.phone].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {s.note !== undefined && (
                  <div style={{ marginTop: '0.75rem' }}>
                    <div className="hint">Ghi chú riêng (phụ huynh không thấy)</div>
                    <p style={{ whiteSpace: 'pre-wrap' }}>{s.note || '—'}</p>
                  </div>
                )}
                <div className="row" style={{ marginTop: '0.75rem' }}>
                  {/* A Student's details and Parents are the centre's to change (docs/hoc-sinh-phu-huynh.md A1). */}
                  {centre && (
                    <button className="btn secondary" onClick={() => setEditing(true)}>
                      Sửa thông tin
                    </button>
                  )}
                  {inviteTarget && (
                    <ActionButton
                      variant="secondary"
                      busyLabel="Đang gửi…"
                      onClick={async () => {
                        setError('');
                        setMessage('');
                        try {
                          await api.post('/auth/invitations', {
                            email: inviteTarget.email,
                            fullName: inviteTarget.fullName,
                            role: inviteTarget.role,
                          });
                          setMessage(
                            centre
                              ? `Đã gửi lời mời tới ${inviteTarget.who} (${inviteTarget.email}). Lời mời cũ (nếu có) hết hiệu lực.`
                              : `Đã gửi lại lời mời tới ${inviteTarget.who}. Lời mời cũ (nếu có) hết hiệu lực.`,
                          );
                        } catch (err) {
                          setError(
                            describeError(err, {
                              409: 'Tài khoản này đã được kích hoạt, không cần mời lại.',
                            }),
                          );
                        }
                      }}
                    >
                      Gửi lại lời mời
                    </ActionButton>
                  )}
                </div>
              </section>
            )}

            <StudentLearning
              studentId={s.id}
              classNames={new Map((classes.data ?? []).map((c) => [c.class.id, c.class.name]))}
            />

            <h2>Trạng thái</h2>
            <div className="row">
              {NEXT_STATUS[s.status].length === 0 && (
                <span className="muted">Học sinh đã hoàn thành, không đổi được nữa.</span>
              )}
              {NEXT_STATUS[s.status].map((to) => (
                <button key={to} className="btn secondary" onClick={() => setNextStatus(to)}>
                  Chuyển sang “{STUDENT_STATUS_LABEL[to]}”
                </button>
              ))}
            </div>
            <Confirm
              open={nextStatus !== null}
              title={`Chuyển sang “${nextStatus ? STUDENT_STATUS_LABEL[nextStatus] : ''}”?`}
              confirmLabel="Xác nhận"
              onCancel={() => setNextStatus(null)}
              onConfirm={async () => {
                setError('');
                try {
                  await api.post(`/students/${id}/status`, { status: nextStatus });
                  setMessage(`Đã chuyển sang “${STUDENT_STATUS_LABEL[nextStatus!]}”.`);
                  setNextStatus(null);
                  student.reload();
                  classes.reload();
                } catch (err) {
                  setNextStatus(null);
                  setError(describeError(err, NOT_YOURS_TO_CHANGE));
                }
              }}
            >
              <p>{nextStatus && STATUS_EFFECT[nextStatus]}</p>
            </Confirm>

            <h2>Phụ huynh</h2>
            {s.parents.length === 0 ? (
              <Empty>Chưa có phụ huynh.</Empty>
            ) : !centre ? (
              // No direct contact between a Tutor and a family (docs/10 G11, docs/08 C10): the
              // Tutor sees who the parents are, never their phone, e-mail or who pays.
              <div className="card stack">
                <ul className="plain-list">
                  {s.parents.map((p) => (
                    <li key={p.id}>
                      {p.fullName}{' '}
                      {p.isPrimary && <span className="badge blue">Phụ huynh chính</span>}
                    </li>
                  ))}
                </ul>
                <p className="hint">
                  Cần trao đổi với gia đình? Nhắn Giáo vụ của trung tâm: trung tâm liên hệ phụ huynh
                  thay bạn.
                </p>
              </div>
            ) : (
              <div className="table-wrap stack-sm">
                <table>
                  <thead>
                    <tr>
                      <th>Họ tên</th>
                      <th>Điện thoại</th>
                      <th>Email</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.parents.map((p) => (
                      <tr key={p.id}>
                        <td className="cell-title">{p.fullName}</td>
                        <td data-label="Điện thoại">{p.phone ?? '—'}</td>
                        <td data-label="Email">{p.email ?? '—'}</td>
                        <td>
                          {p.isPrimary && <span className="badge blue">Phụ huynh chính</span>}{' '}
                          {p.verification === 'PENDING' && (
                            <span className="badge amber">Chờ duyệt</span>
                          )}
                          {p.verification === 'REJECTED' && (
                            <span className="badge red">Không được duyệt</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {centre && (
              <>
                <h2>Công nợ</h2>
                <BalanceSection studentId={s.id} invoiceHref={(i) => `/tutor/invoices/${i}`} />
              </>
            )}

            <h2>Chuyên cần</h2>
            <AttendanceHistoryView
              studentId={s.id}
              classNames={new Map((classes.data ?? []).map((c) => [c.class.id, c.class.name]))}
            />

            <h2>Lớp đang học</h2>
            <Loaded state={classes}>
              {(list) =>
                list.length === 0 ? (
                  <Empty>Chưa ghi danh lớp nào.</Empty>
                ) : (
                  <div className="table-wrap stack-sm">
                    <table>
                      <thead>
                        <tr>
                          <th>Lớp</th>
                          {centre && <th>Học phí</th>}
                          <th>Vào lớp</th>
                          <th>Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((c) => (
                          <tr key={c.enrollmentId}>
                            <td className="cell-title">
                              <Link href={`/tutor/classes/${c.class.id}`}>{c.class.name}</Link>
                              <div className="hint">{c.class.subject}</div>
                            </td>
                            {centre && (
                              <td data-label="Học phí">{FEE_TYPE_LABEL[c.class.feeType]}</td>
                            )}
                            <td data-label="Vào lớp">
                              <DateText value={c.joinedAt} />
                            </td>
                            <td data-label="Trạng thái">
                              <EnrollmentBadge status={c.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              }
            </Loaded>
          </>
        );
      }}
    </Loaded>
  );
}

function EditStudent({
  student,
  onDone,
}: {
  student: StudentView;
  onDone: (updated?: StudentView) => void;
}) {
  const [fullName, setFullName] = useState(student.fullName);
  const [email, setEmail] = useState(student.email ?? '');
  const [school, setSchool] = useState(student.school ?? '');
  const [grade, setGrade] = useState(student.grade ? String(student.grade) : '');
  const [note, setNote] = useState(student.note ?? '');
  const [phone, setPhone] = useState(student.phone ?? '');
  const [provinceCode, setProvinceCode] = useState<number | null>(student.provinceCode ?? null);
  // The family's contact and the note are the centre's (docs/11 S1): a Tutor never sends them.
  const centre = useAuth().session?.role !== 'TUTOR';
  const [error, setError] = useState('');
  return (
    <form className="card stack" onSubmit={(e) => e.preventDefault()}>
      <div className="grid">
        <Field label="Họ tên học sinh">
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </Field>
        {centre && (
          <>
            <Field label="Email học sinh">
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Số điện thoại học sinh" hint="Không bắt buộc">
              <PhoneInput value={phone} onChange={setPhone} />
            </Field>
            <Field label="Tỉnh/thành" hint="Không bắt buộc">
              <ProvinceSelect value={provinceCode} onChange={setProvinceCode} />
            </Field>
          </>
        )}
        <Field label="Trường">
          <input value={school} onChange={(e) => setSchool(e.target.value)} />
        </Field>
        <Field label="Khối lớp">
          <select value={grade} onChange={(e) => setGrade(e.target.value)}>
            <option value="">—</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
              <option key={g} value={g}>
                Lớp {g}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {centre && (
        <Field label="Ghi chú riêng" hint="Chỉ Giáo vụ và quản trị viên thấy">
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      )}
      <ErrorBox error={error} />
      <div className="row">
        <ActionButton
          type="submit"
          busyLabel="Đang lưu…"
          onClick={async () => {
            setError('');
            if (centre && phone.trim() && !isVnPhone(phone))
              return setError(`Số điện thoại chưa đúng. ${PHONE_HINT}.`);
            try {
              const res = await api.patch<StudentView>(`/students/${student.id}`, {
                fullName: fullName.trim(),
                school: school.trim() || null,
                grade: grade ? Number(grade) : null,
                ...(centre && {
                  email: email.trim() || null,
                  phone: phone.trim() ? phoneDigits(phone) : null,
                  provinceCode,
                  note: note.trim() || null,
                }),
              });
              onDone(res.data);
            } catch (err) {
              setError(describeError(err, NOT_YOURS_TO_CHANGE));
            }
          }}
        >
          Lưu
        </ActionButton>
        <button type="button" className="btn secondary" onClick={() => onDone()}>
          Hủy
        </button>
      </div>
    </form>
  );
}
