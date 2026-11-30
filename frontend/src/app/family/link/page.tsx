'use client';
/**
 * The page a family link e-mail opens (docs/08 §3.1): sends the reader to their Family page with
 * the link id, where they enter the code. Not signed in yet → sign in (or sign up) first.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useIdParam } from '@/components/family-link';
import { Loading, Notice } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { AuthLayout } from '@/components/auth-layout';

export default function FamilyLinkPage() {
  const auth = useAuth();
  const router = useRouter();
  const id = useIdParam('id') ?? '';
  const s = auth.session;
  const familyRole = s?.emailVerified && (s.role === 'PARENT' || s.role === 'STUDENT');

  useEffect(() => {
    if (!auth.loading && familyRole) {
      router.replace(`/${s!.role === 'PARENT' ? 'parent' : 'student'}/family?link=${id}`);
    }
  }, [auth.loading, familyRole, s, id, router]);

  if (auth.loading || familyRole) return <Loading />;
  const next = encodeURIComponent(`/family/link?id=${id}`);
  return (
    <AuthLayout>
      <h1>Liên kết gia đình</h1>
      {s?.role ? (
        <Notice tone="warning">
          Mã liên kết gia đình chỉ dành cho tài khoản học sinh hoặc phụ huynh.
        </Notice>
      ) : (
        <>
          <p className="lead">
            Đăng nhập (hoặc tạo tài khoản học sinh / phụ huynh) rồi nhập mã 6 số trong email.
          </p>
          <p className="row">
            <Link className="btn primary" href={`/login?next=${next}`}>
              Đăng nhập
            </Link>
            <Link className="btn secondary" href={`/register?next=${next}`}>
              Tạo tài khoản
            </Link>
          </p>
        </>
      )}
    </AuthLayout>
  );
}
