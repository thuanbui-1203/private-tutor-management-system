'use client';
/**
 * First sign-in: Google, or e-mail + password with a verified address → choose a role → POST /auth/register with the ID token → forced token
 * refresh to pick up the `role` claim → that role's home. An address in ADMIN_EMAILS becomes an
 * Admin whatever was chosen, and a known address gets its own account back. A Student also gives
 * their name and date of birth, so the centre creates their Student record (docs/08 §3.1), or
 * skips it to take the profile a Parent already made (family link code): they are asked for that
 * code first, so they do not make a second profile (docs/hoc-sinh-phu-huynh.md Q3).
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
  // A Student is first asked for a Parent's code (docs/hoc-sinh-phu-huynh.md G3, Q3): with one,
  // they take the profile the Parent made instead of making a second one.
  const [studentStep, setStudentStep] = useState<'ask' | 'form' | null>(null);
  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');

  async function choose(role: Choice, profile?: { fullName: string; dob: string }, then?: string) {
    setError('');
    try {
      await request('POST', '/auth/register', { body: { role, ...(profile && { profile }) } });
    } catch (err) {
      const invited =
        err instanceof ApiError && (err.body as { code?: string } | null)?.code === 'INVITED';
      setError(
        invited
          ? 'Email này đã được gia sư mời. Hãy mở liên kết trong email lời mời để kích hoạt.'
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
    router.replace(nextPath() ?? then ?? (s?.role ? HOME_OF[s.role] : '/'));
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
      {studentStep === 'ask' ? (
        <div className="stack" aria-label="Mã mời từ phụ huynh">
          <h2>Bạn có mã mời từ phụ huynh?</h2>
          <p className="muted">
            Nếu phụ huynh đã tạo hồ sơ học sinh cho bạn, họ sẽ có mã liên kết 6 số (hoặc gửi email
            có đường dẫn). Dùng mã đó để nhận đúng hồ sơ, giữ nguyên lịch học, bài tập và học phí.
          </p>
          <div>
            <ActionButton onClick={() => choose('STUDENT', undefined, '/student/family')}>
              Có, tôi có mã từ phụ huynh
            </ActionButton>
          </div>
          <div>
            <button type="button" className="btn secondary" onClick={() => setStudentStep('form')}>
              Chưa có, tôi tự tạo hồ sơ
            </button>
          </div>
          <div>
            <button type="button" className="link" onClick={() => setStudentStep(null)}>
              Quay lại chọn vai trò
            </button>
          </div>
        </div>
      ) : studentStep === 'form' ? (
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
          <div>
            <button type="button" className="btn secondary" onClick={() => setStudentStep('ask')}>
              Quay lại
            </button>
          </div>
        </form>
      ) : (
        <div className="stack">
          {CHOICES.map(([role, label]) => (
            <div key={role}>
              <ActionButton
                onClick={role === 'STUDENT' ? () => setStudentStep('ask') : () => choose(role)}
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
