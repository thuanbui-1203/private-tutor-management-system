'use client';
/**
 * Family accounts (docs/08 §3.1): a Student finishing their sign-up, family link codes in both
 * directions (make one, or enter one and confirm), a Parent's own contact and the children they
 * add. The code is the only way an account joins a family on its own: never an e-mail match.
 */
import {
  isVnPhone,
  PHONE_HINT,
  PhoneInput,
  phoneDigits,
  ProvinceSelect,
} from '@/components/contact-fields';
import { useState, useSyncExternalStore } from 'react';
import { useFamilyReload, useOptionalFamily } from '@/components/family';
import {
  ActionButton,
  Confirm,
  DateTime,
  Empty,
  ErrorBox,
  Field,
  Loaded,
  Notice,
  useLoad,
} from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  familyErrorText,
  PAID_BLOCK_TEXT,
  type FamilyCode,
  type FamilyCodeInfo,
  type FamilyDirection,
  type ParentProfileView,
} from '@/lib/family';
import { ageOn, formatDate } from '@/lib/format';
import type { StudentView } from '@/lib/types';

const noSubscription = () => () => undefined;

/** A query parameter that is a UUID, read in the browser only (no Suspense boundary needed). */
export function useIdParam(name: string): string | undefined {
  const value = useSyncExternalStore(
    noSubscription,
    () => new URLSearchParams(window.location.search).get(name),
    () => null,
  );
  return value && /^[0-9a-f-]{36}$/i.test(value) ? value : undefined;
}

/** `?link=<id>` from the e-mailed family link. */
export const useLinkParam = () => useIdParam('link');

/** Name, date of birth, school and grade: a Student's own, or a child a Parent adds. */
function ProfileFields({
  onSubmit,
  submitLabel,
}: {
  onSubmit(body: { fullName: string; dob: string; grade?: number; school?: string }): Promise<void>;
  submitLabel: string;
}) {
  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');
  const [grade, setGrade] = useState('');
  const [school, setSchool] = useState('');
  const [error, setError] = useState('');
  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()}>
      <ErrorBox error={error} />
      <Field label="Họ và tên">
        <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={100} />
      </Field>
      <Field label="Ngày sinh" hint={dob ? `${ageOn(dob)} tuổi` : undefined}>
        <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
      </Field>
      <div className="grid">
        <Field label="Trường (không bắt buộc)">
          <input value={school} onChange={(e) => setSchool(e.target.value)} maxLength={150} />
        </Field>
        <Field label="Lớp (không bắt buộc)">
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
      <ActionButton
        type="submit"
        disabled={!fullName.trim() || !dob}
        onClick={async () => {
          setError('');
          try {
            await onSubmit({
              fullName: fullName.trim(),
              dob,
              ...(grade && { grade: Number(grade) }),
              ...(school.trim() && { school: school.trim() }),
            });
          } catch (err) {
            setError(familyErrorText(err));
          }
        }}
      >
        {submitLabel}
      </ActionButton>
    </form>
  );
}

/** A Student account without a centre profile yet: finish it, or take the one a Parent made. */
export function StudentSetup({ onDone }: { onDone(): void }) {
  const linkId = useLinkParam();
  return (
    <section aria-label="Hoàn tất hồ sơ học sinh">
      <h1>Hoàn tất hồ sơ học sinh</h1>
      <div className="grid">
        <div className="card">
          <h2>Tôi tự tạo hồ sơ</h2>
          <p className="muted">
            Dưới 18 tuổi: bạn cần liên kết phụ huynh trước khi ghi danh lớp có thu phí.
          </p>
          <ProfileFields
            submitLabel="Tạo hồ sơ"
            onSubmit={async (body) => {
              await api.post('/students/me', body);
              onDone();
            }}
          />
        </div>
        <div className="card">
          <h2>Phụ huynh đã tạo hồ sơ cho tôi</h2>
          <p className="muted">Nhập mã 6 số phụ huynh gửi cho bạn.</p>
          <EnterCode linkId={linkId} onAccepted={onDone} />
        </div>
      </div>
    </section>
  );
}

/** Enter a family link code, see whose it is, then confirm. */
export function EnterCode({
  linkId,
  onAccepted,
}: {
  linkId?: string;
  onAccepted(student: StudentView): void;
}) {
  const [code, setCode] = useState('');
  const [info, setInfo] = useState<FamilyCodeInfo | null>(null);
  const [error, setError] = useState('');
  const body = { code, ...(linkId && { linkId }) };
  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()}>
      <ErrorBox error={error} />
      <Field label="Mã liên kết gia đình" hint="6 chữ số, hiệu lực 72 giờ, dùng một lần">
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/\D/g, ''));
            setInfo(null);
          }}
        />
      </Field>
      {!info ? (
        <ActionButton
          type="submit"
          disabled={code.length !== 6}
          onClick={async () => {
            setError('');
            try {
              setInfo((await api.post<FamilyCodeInfo>('/family/codes/inspect', body)).data);
            } catch (err) {
              setError(familyErrorText(err));
            }
          }}
        >
          Kiểm tra mã
        </ActionButton>
      ) : (
        <>
          <Notice tone="info">
            {info.direction === 'STUDENT_INVITES_GUARDIAN' && info.asSecondary ? (
              <>
                Phụ huynh <b>{info.inviterName}</b> mời bạn cùng làm phụ huynh (phụ huynh phụ) của
                học sinh <b>{info.studentName}</b>.
              </>
            ) : info.direction === 'STUDENT_INVITES_GUARDIAN' ? (
              <>
                Học sinh <b>{info.studentName}</b> mời bạn làm phụ huynh.
              </>
            ) : (
              <>
                Phụ huynh <b>{info.inviterName}</b> đã tạo hồ sơ <b>{info.studentName}</b> cho bạn.
              </>
            )}
          </Notice>
          <ActionButton
            onClick={async () => {
              setError('');
              try {
                const res = await api.post<StudentView>('/family/codes/accept', body);
                setCode('');
                setInfo(null);
                onAccepted(res.data);
              } catch (err) {
                setError(familyErrorText(err));
              }
            }}
          >
            Xác nhận liên kết
          </ActionButton>
        </>
      )}
    </form>
  );
}

/** Makes a code for one Student (and optionally e-mails it), then shows it once. */
function MakeCode({
  student,
  label,
  emailLabel,
  direction,
}: {
  student: StudentView;
  label: string;
  emailLabel: string;
  /** Only to ask for a code other than the role's default (a second Parent, Q4). */
  direction?: FamilyDirection;
}) {
  const [email, setEmail] = useState('');
  const [made, setMade] = useState<FamilyCode | null>(null);
  const [error, setError] = useState('');
  return (
    <div className="stack">
      <ErrorBox error={error} />
      <div className="row">
        <Field label={emailLabel} hint="Không bắt buộc: để trống thì chỉ hiện mã trên màn hình">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <ActionButton
          variant="secondary"
          onClick={async () => {
            setError('');
            try {
              const res = await api.post<FamilyCode>('/family/codes', {
                studentId: student.id,
                ...(direction && { direction }),
                ...(email.trim() && { email: email.trim() }),
              });
              setMade(res.data);
            } catch (err) {
              setError(familyErrorText(err));
            }
          }}
        >
          {label}
        </ActionButton>
      </div>
      {made && (
        <Notice tone="success">
          Mã liên kết: <b className="family-code">{made.code}</b> (hết hạn{' '}
          <DateTime value={made.expiresAt} />, dùng một lần; tạo mã mới thì mã này mất hiệu lực).
          {made.emailSent === true && ' Đã gửi mã qua email.'}
          {made.emailSent === false && ' Chưa gửi được email: hãy đưa mã trực tiếp.'}
        </Notice>
      )}
    </div>
  );
}

function ParentsList({ student }: { student: StudentView }) {
  return student.parents.length === 0 ? (
    <Empty>Chưa có phụ huynh nào được liên kết.</Empty>
  ) : (
    <ul>
      {student.parents.map((p) => (
        <li key={p.id}>
          {p.fullName}
          {p.isPrimary && ' (phụ huynh chính)'}
        </li>
      ))}
    </ul>
  );
}

/** /student/family and /parent/family. */
export function FamilyPage() {
  const { session } = useAuth();
  return session?.role === 'PARENT' ? <ParentFamily /> : <StudentFamily />;
}

function StudentFamily() {
  const family = useOptionalFamily();
  const reload = useFamilyReload();
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  if (!family) return null;
  const me = family.current;
  return (
    <>
      <h1>Gia đình của {me.fullName}</h1>
      {notice && <Notice tone="success">{notice}</Notice>}
      <ErrorBox error={error} />
      {me.guardianRequired && (
        <Notice tone="warning">
          Bạn dưới 18 tuổi và chưa có phụ huynh chính: cần liên kết phụ huynh trước khi ghi danh lớp
          có thu phí.
        </Notice>
      )}
      {me.paidEnrollmentBlock === 'PARENT_NOT_VERIFIED' && (
        <Notice tone="info">{PAID_BLOCK_TEXT.PARENT_NOT_VERIFIED}</Notice>
      )}
      {me.paidEnrollmentBlock === 'PAYER_REQUIRED' && (
        // docs/hoc-sinh-phu-huynh.md G2, Q2b: 18 or over with no Parent linked. Never switched
        // silently: the Student chooses.
        <div className="card stack" aria-label="Người thanh toán">
          <h2>Người thanh toán học phí</h2>
          <p>
            Bạn đã đủ 18 tuổi nhưng chưa có phụ huynh liên kết, nên chưa có ai nhận và thanh toán
            hóa đơn. Hãy mời phụ huynh bên dưới, hoặc tự thanh toán học phí của mình.
          </p>
          <div>
            <button className="btn" onClick={() => setConfirming(true)}>
              Tôi tự thanh toán
            </button>
          </div>
        </div>
      )}
      <Confirm
        open={confirming}
        title="Bạn tự thanh toán học phí?"
        confirmLabel="Tôi tự thanh toán"
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          setConfirming(false);
          setError('');
          try {
            await api.post('/students/me/self-pay', {});
            setNotice('Từ nay hóa đơn gửi cho bạn và bạn thanh toán trong mục Học phí.');
            reload();
          } catch (err) {
            setError(familyErrorText(err));
          }
        }}
      >
        <p>
          Hóa đơn của các lớp có thu phí sẽ gửi tới email của bạn. Muốn đổi lại người thanh toán sau
          này, hãy nhờ Giáo vụ của trung tâm.
        </p>
      </Confirm>
      <div className="card">
        <h2>Phụ huynh</h2>
        <ParentsList student={me} />
      </div>
      <div className="card">
        <h2>Mời phụ huynh</h2>
        <p className="muted">
          Tạo mã rồi đưa cho phụ huynh. Phụ huynh đăng nhập, vào trang Gia đình và nhập mã để xác
          nhận. Phụ huynh đầu tiên liên kết sẽ là phụ huynh chính.
        </p>
        <MakeCode student={me} label="Tạo mã mời phụ huynh" emailLabel="Email phụ huynh" />
      </div>
    </>
  );
}

function ParentFamily() {
  const family = useOptionalFamily();
  const reload = useFamilyReload();
  const linkId = useLinkParam();
  const me = useLoad(() =>
    api.get<ParentProfileView>('/parents/me').catch((err: unknown) => {
      if (err instanceof ApiError && err.kind === 'not-found') return null;
      throw err;
    }),
  );
  const [notice, setNotice] = useState('');
  return (
    <>
      <h1>Gia đình</h1>
      {notice && <Notice tone="success">{notice}</Notice>}
      <Loaded state={me}>
        {(profile) => (
          <div className="card">
            <h2>Thông tin của tôi</h2>
            {!profile && (
              <p className="muted">
                Điền họ tên và số điện thoại trước khi thêm con hoặc nhập mã liên kết.
              </p>
            )}
            <ParentProfileForm
              profile={profile}
              onSaved={(p) => {
                me.setData(p);
                setNotice('Đã lưu thông tin của bạn.');
              }}
            />
          </div>
        )}
      </Loaded>
      <div className="card">
        <h2>Nhập mã từ học sinh</h2>
        <p className="muted">Con bạn tạo mã ở trang Gia đình của con rồi đưa cho bạn.</p>
        <EnterCode
          linkId={linkId}
          onAccepted={(s) => {
            setNotice(`Đã liên kết với ${s.fullName}.`);
            reload();
          }}
        />
      </div>
      {me.data?.verification === 'PENDING' && (
        <Notice tone="info">
          Trung tâm đang duyệt thông tin của bạn (thường gọi vào số điện thoại bạn đã khai). Bạn vẫn
          xem lịch, bài tập của con; con chỉ ghi danh được lớp có thu phí sau khi bạn được duyệt.
        </Notice>
      )}
      {me.data?.verification === 'REJECTED' && (
        <Notice tone="warning">
          Trung tâm chưa duyệt bạn làm phụ huynh
          {me.data.rejectionReason ? `: ${me.data.rejectionReason}.` : '.'} Hãy sửa thông tin bên
          dưới rồi lưu lại để gửi duyệt lần nữa, hoặc liên hệ trung tâm.
        </Notice>
      )}
      {family && (
        <div className="card">
          <h2>Các con</h2>
          {family.students.map((s) => {
            const primary = s.parents.find((p) => p.isPrimary);
            const iAmPrimary = Boolean(me.data && primary?.id === me.data.id);
            return (
              <div key={s.id} className="stack" style={{ marginBottom: '1rem' }}>
                <p>
                  <b>{s.fullName}</b> · {formatDate(s.dob)}
                  {s.hasAccount ? ' · đã có tài khoản riêng' : ' · chưa có tài khoản'}
                </p>
                {s.guardianRequired && (
                  <Notice tone="warning">Chưa có phụ huynh chính cho học sinh này.</Notice>
                )}
                {s.hasAccount === false && (
                  <MakeCode student={s} label="Tạo mã cho con" emailLabel="Email của con" />
                )}
                {iAmPrimary && (
                  // docs/hoc-sinh-phu-huynh.md G4, Q4: the other Parent joins as a secondary one.
                  <details>
                    <summary>Mời phụ huynh thứ hai</summary>
                    <p className="muted">
                      Người nhập mã này luôn là phụ huynh phụ: xem lịch, điểm, nhận xét của con;
                      không xem học phí, không duyệt đề xuất.
                    </p>
                    <MakeCode
                      student={s}
                      direction="STUDENT_INVITES_GUARDIAN"
                      label="Tạo mã mời phụ huynh"
                      emailLabel="Email phụ huynh thứ hai"
                    />
                  </details>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="card">
        <h2>Thêm hồ sơ con</h2>
        <p className="muted">
          Bạn là phụ huynh chính của hồ sơ này. Con chưa có email vẫn học được: bạn dùng chế độ
          &quot;Xem như con&quot;.
        </p>
        <ProfileFields
          submitLabel="Thêm con"
          onSubmit={async (body) => {
            const res = await api.post<StudentView>('/parents/me/children', body);
            setNotice(`Đã thêm hồ sơ ${res.data.fullName}.`);
            reload();
          }}
        />
      </div>
    </>
  );
}

function ParentProfileForm({
  profile,
  onSaved,
}: {
  profile: ParentProfileView | null;
  onSaved(p: ParentProfileView): void;
}) {
  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [provinceCode, setProvinceCode] = useState<number | null>(profile?.provinceCode ?? null);
  const [error, setError] = useState('');
  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()}>
      <ErrorBox error={error} />
      <div className="grid">
        <Field label="Họ tên phụ huynh">
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={100} />
        </Field>
        <Field label="Số điện thoại" hint={PHONE_HINT}>
          <PhoneInput value={phone} onChange={setPhone} required />
        </Field>
        <Field label="Tỉnh/thành (không bắt buộc)">
          <ProvinceSelect value={provinceCode} onChange={setProvinceCode} />
        </Field>
      </div>
      <ActionButton
        type="submit"
        disabled={!fullName.trim() || !phone.trim()}
        onClick={async () => {
          setError('');
          if (!isVnPhone(phone)) return setError(`Số điện thoại chưa đúng. ${PHONE_HINT}.`);
          try {
            const res = await api.put<ParentProfileView>('/parents/me', {
              fullName: fullName.trim(),
              phone: phoneDigits(phone),
              provinceCode,
            });
            onSaved(res.data);
          } catch (err) {
            setError(familyErrorText(err));
          }
        }}
      >
        Lưu thông tin
      </ActionButton>
    </form>
  );
}
