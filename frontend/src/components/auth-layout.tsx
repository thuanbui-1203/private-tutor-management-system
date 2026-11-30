/**
 * The sign-in / sign-up layout: the night sky with what TimGiaSu does on wide screens, the form
 * on the right (alone on phones, under the logo).
 */
import Link from 'next/link';
import { BadgeCheck, CalendarClock, Wallet } from 'lucide-react';
import { Logo } from './brand';

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-page">
      <aside className="auth-side sky" aria-label="Về TimGiaSu">
        <Logo href="/" />
        <div>
          <h2>Học đúng người, đúng giờ, đúng giá.</h2>
          <ul className="auth-points">
            <li>
              <BadgeCheck size={20} aria-hidden="true" />
              Gia sư được trung tâm xác minh bằng cấp, chứng chỉ.
            </li>
            <li>
              <CalendarClock size={20} aria-hidden="true" />
              Lịch học, bài tập, điểm và chuyên cần ở một chỗ.
            </li>
            <li>
              <Wallet size={20} aria-hidden="true" />
              Học phí niêm yết, đóng cho trung tâm bằng VietQR.
            </li>
          </ul>
        </div>
        <p className="hint on-dark">
          <Link href="/search">Xem lớp và gia sư</Link> không cần tài khoản.
        </p>
      </aside>
      <main id="main" className="auth-form">
        <div className="auth-brand">
          <Logo href="/" />
        </div>
        <div className="auth-inner">{children}</div>
      </main>
    </div>
  );
}
