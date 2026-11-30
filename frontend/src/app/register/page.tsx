'use client';
/**
 * First sign-in: Google, or e-mail + password with a verified address → choose a role → POST /auth/register with the ID token → forced token
 * refresh to pick up the `role` claim → that role's home. An address in ADMIN_EMAILS becomes an
 * Admin whatever was chosen, and a known address gets its own account back. A Student also gives
 * their name and date of birth, so the centre creates their Student record (docs/08 §3.1), or
 * skips it to take the profile a Parent already made (family link code).
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SignInPanel } from '@/components/sign-in';
import { ActionButton, ErrorBox, Field, Loading, Notice } from '@/components/ui';
import { ApiError, api, describeError, request } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ageOn } from '@/lib/format';
import { HOME_OF } from '@/lib/labels';
import { AuthLayout } from '@/components/auth-layout';

const CHOICES = [
  ['TUTOR', 'Tôi là gia sư'],
  ['STUDENT', 'Tôi là học sinh'],
  ['PARENT', 'Tôi là phụ huynh'],
] as const;
type Choice = (typeof CHOICES)[number][0];

/** `?next=` when it is a path on this site (e.g. the family link page). */
function nextPath(): string | undefined {
  const next = new URLSearchParams(window.location.search).get('next');
  return next && /^\/(?![/\\])/.test(next) ? next : undefined;
}

/** The Student record is created from UserRegistered: wait a little for it to appear. */
async function waitForStudentRecord() {
  for (let i = 0; i < 20; i++) {
    try {
      await api.get('/students/me');
      return;
    } catch (err) {
      if (!(err instanceof ApiError) || err.kind !== 'not-found') return;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

export default function RegisterPage() {
  const auth = useAuth();
  const router = useRouter();
  const [error, setError] = useState('');
  const [studentForm, setStudentForm] = useState(false);
  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');

  async function choose(role: Choice, profile?: { fullName: string; dob: string }) {
    setError('');
    try {
      await request('POST', '/auth/register', { body: { role, ...(profile && { profile }) } });
    } catch (err) {
      const invited =
        err instanceof ApiError && (err.body as { code?: string } | null)?.code === 'INVITED';
      setError(
        invited
          ? 'Email này đã được giáo viên mời. Hãy mở liên kết trong email lời mời để kích hoạt.'
          : describeError(err, {
              401: 'Phiên đăng ký không hợp lệ. Hãy đăng nhập lại rồi thử lại.',
              403: 'Tài khoản này đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.',
              409: 'Tài khoản này đã được đăng ký. Hãy đăng xuất rồi đăng nhập lại.',
            }),
      );
      return;
    }
    const s = await auth.refreshClaims();
    if (s?.role === 'STUDENT' && profile) await waitForStudentRecord();
    router.replace(nextPath() ?? (s?.role ? HOME_OF[s.role] : '/'));
  }

  if (auth.loading) return <Loading />;
  if (!auth.session || !auth.session.emailVerified) {
    return (
      <AuthLayout>
        <h1>Tạo tài khoản</h1>
        <p className="muted lead">Dùng Google hoặc email bất kỳ. Sau đó bạn chọn vai trò.</p>
        <SignInPanel
          initialMode="signup"
          googleLabel="Tiếp tục với Google"
          onReady={(s) => {
            if (s.role) router.replace(nextPath() ?? HOME_OF[s.role]);
          }}
        />
        <p className="hint">
          Đã có tài khoản? <Link href="/login">Đăng nhập</Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1>Hoàn tất đăng ký</h1>
      <Notice tone="info">
        Bạn đang đăng nhập bằng <b>{auth.session.email}</b>. Hãy chọn vai trò. Vai trò không tự đổi
        được sau này.
      </Notice>
      <ErrorBox error={error} />
      {studentForm ? (
        <form className="stack" onSubmit={(e) => e.preventDefault()}>
          <h2>Thông tin học sinh</h2>
          <Field label="Họ và tên">
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={100} />
          </Field>
          <Field
            label="Ngày sinh"
            hint={
              dob && ageOn(dob) < 18
                ? 'Dưới 18 tuổi: cần liên kết phụ huynh trước khi ghi danh lớp có thu phí.'
                : undefined
            }
          >
            <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
          </Field>
          <ActionButton
            type="submit"
            disabled={!fullName.trim() || !dob}
            onClick={() => choose('STUDENT', { fullName: fullName.trim(), dob })}
          >
            Đăng ký học sinh
          </ActionButton>
          <p className="hint">
            Phụ huynh đã tạo hồ sơ cho bạn và gửi mã liên kết?{' '}
            <button type="button" className="link" onClick={() => choose('STUDENT')}>
              Đăng ký không cần thông tin, rồi nhập mã
            </button>
          </p>
          <div>
            <button type="button" className="btn secondary" onClick={() => setStudentForm(false)}>
              Quay lại
            </button>
          </div>
        </form>
      ) : (
        <div className="stack">
          {CHOICES.map(([role, label]) => (
            <div key={role}>
              <ActionButton
                onClick={role === 'STUDENT' ? () => setStudentForm(true) : () => choose(role)}
              >
                {label}
              </ActionButton>
            </div>
          ))}
          <div>
            <ActionButton
              variant="secondary"
              onClick={async () => {
                await auth.signOut();
                router.replace('/login');
              }}
            >
              Đăng xuất
            </ActionButton>
          </div>
        </div>
      )}
    </AuthLayout>
  );
}
