'use client';
/**
 * The public pages (docs/10 G7): the landing page with its big search, the results, a Tutor's
 * profile and the listed price list, all readable without an account (public fields only,
 * rate-limited per IP by the gateway). Signing in is asked only when a visitor acts.
 */
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  BadgeCheck,
  CalendarClock,
  GraduationCap,
  HandCoins,
  LayoutDashboard,
  LogIn,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  Tags,
  UserPlus,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Logo } from '@/components/brand';
import { SearchForm, SearchResults, type Audience } from '@/components/search';
import { EmptyState, Loaded, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { MODE_LABEL } from '@/lib/discovery';
import { formatDate, formatMoney } from '@/lib/format';
import { HOME_OF } from '@/lib/labels';
import { fromQuery, NO_SEARCH, toQueryString } from '@/lib/search';
import type { PriceList, PriceRow } from '@/lib/timgiasu';

const GUEST: Audience = { kind: 'guest' };

/** The public top bar: on the night sky of the landing page, or as a slim bar elsewhere. */
export function PublicTop({ onSky = false }: { onSky?: boolean }) {
  const { session, loading } = useAuth();
  const home = session?.role ? HOME_OF[session.role] : null;
  return (
    <header className={onSky ? 'public-top' : 'public-top bar'}>
      <Logo href="/" />
      <nav aria-label="Trang công khai">
        <Link href="/search" className="hide-sm">
          Tìm gia sư
        </Link>
        <Link href="/price-list" className="hide-sm">
          Bảng học phí
        </Link>
        {loading ? null : home ? (
          <Link className="btn star" href={home}>
            <LayoutDashboard size={16} aria-hidden="true" />
            Vào trang của tôi
          </Link>
        ) : (
          <>
            <Link className="btn secondary" href="/login">
              <LogIn size={16} aria-hidden="true" />
              Đăng nhập
            </Link>
            <Link className="btn star hide-xs" href="/register">
              Đăng ký
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="footer">
      <div className="footer-inner">
        <Logo href="/" size={24} />
        <span>
          Trung tâm gia sư TimGiaSu · timgiasu.date. Gia sư được trung tâm xác minh; học phí đóng
          cho trung tâm theo bảng giá niêm yết.
        </span>
        <span className="row">
          <Link href="/search">Tìm gia sư</Link>
          <Link href="/price-list">Bảng học phí</Link>
          <Link href="/register">Đăng ký làm gia sư</Link>
        </span>
      </div>
    </footer>
  );
}

/** A public page with the slim top bar. */
export function PublicPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="public">
      <div className="sky slim">
        <PublicTop onSky />
      </div>
      <main id="main" className="public-main">
        {children}
      </main>
      <PublicFooter />
    </div>
  );
}

// ---------------------------------------------------------------- landing

const STEPS = [
  {
    icon: Search,
    title: 'Tìm theo nhu cầu của con',
    text: 'Môn, khối, học online hay tại nhà, phường gần nhà, học phí và giờ rảnh trong tuần.',
  },
  {
    icon: CalendarClock,
    title: 'Đăng ký, học thử',
    text: 'Trung tâm nhận yêu cầu, xếp buổi học thử với gia sư hợp lịch nhất.',
  },
  {
    icon: GraduationCap,
    title: 'Học và theo dõi',
    text: 'Lịch học, bài tập, điểm, chuyên cần và học phí ở một chỗ, cho cả phụ huynh và con.',
  },
];

/** The landing page: a night sky, the big search, how it works, and the listed prices. */
export function Landing() {
  const router = useRouter();
  const { session, loading } = useAuth();
  // Signed-in users go straight to their own home.
  useEffect(() => {
    if (!loading && session?.emailVerified && session.role) router.replace(HOME_OF[session.role]);
  }, [loading, session, router]);
  return (
    <div className="public">
      <div className="sky">
        <PublicTop onSky />
        <div className="hero">
          <p className="hero-kicker">
            <Sparkles size={16} aria-hidden="true" />
            Trung tâm gia sư đã xác minh
          </p>
          <h1>Tìm gia sư hợp lịch, đúng giá, gần nhà.</h1>
          <p>
            Xem lớp đang tuyển sinh và gia sư của trung tâm ngay, chưa cần tài khoản. Học phí theo
            bảng giá niêm yết, đóng cho trung tâm, không thỏa thuận riêng.
          </p>
        </div>
      </div>
      <main id="main" className="public-main landing">
        <SearchForm
          value={NO_SEARCH}
          audience={GUEST}
          variant="hero"
          onSearch={(f) => router.push(`/search?${toQueryString(f)}`)}
        />
        <section aria-labelledby="how" className="how">
          <h2 id="how">Cách TimGiaSu làm việc</h2>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <span className="step-num" aria-hidden="true">
                  {i + 1}
                </span>
                <div>
                  <h3>
                    <s.icon size={18} aria-hidden="true" />
                    {s.title}
                  </h3>
                  <p>{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <div className="two-col">
          <section aria-labelledby="prices">
            <div className="section-title">
              <h2 id="prices">
                <Tags size={20} aria-hidden="true" />
                Học phí niêm yết
              </h2>
              <Link href="/price-list">Xem cả bảng</Link>
            </div>
            <PriceTable limit={6} />
          </section>
          <section aria-labelledby="promise" className="promise">
            <h2 id="promise">Vì sao phụ huynh chọn trung tâm</h2>
            <ul>
              <li>
                <BadgeCheck size={20} aria-hidden="true" />
                <span>
                  <b>Gia sư được xác minh.</b> Bằng cấp, chứng chỉ do trung tâm kiểm tra; đánh giá
                  đã duyệt, không hiện tên người viết.
                </span>
              </li>
              <li>
                <HandCoins size={20} aria-hidden="true" />
                <span>
                  <b>Một bảng giá cho mọi gia đình.</b> Học phí theo môn, khối và hình thức; quét
                  VietQR để đóng cho trung tâm.
                </span>
              </li>
              <li>
                <MapPin size={20} aria-hidden="true" />
                <span>
                  <b>Gần nhà hoặc online.</b> Lọc theo tỉnh và phường, hoặc học online với gia sư ở
                  bất cứ đâu.
                </span>
              </li>
              <li>
                <ShieldCheck size={20} aria-hidden="true" />
                <span>
                  <b>Mọi liên hệ qua trung tâm.</b> Không lộ số điện thoại của con hay của gia sư.
                </span>
              </li>
            </ul>
            <div className="row">
              <Link className="btn primary" href="/register">
                <UserPlus size={16} aria-hidden="true" />
                Tạo tài khoản phụ huynh
              </Link>
              <Link className="btn secondary" href="/register">
                Đăng ký làm gia sư
              </Link>
            </div>
          </section>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

// ---------------------------------------------------------------- results

/** `/search`: the results for a guest; a signed-in family goes to their own search. */
export function PublicSearch() {
  const params = useSearchParams();
  const router = useRouter();
  const { session } = useAuth();
  const qs = params.toString();
  const filters = useMemo(() => fromQuery(new URLSearchParams(qs)), [qs]);
  const family = session?.role === 'PARENT' || session?.role === 'STUDENT';
  useEffect(() => {
    if (family && session?.role) router.replace(`${HOME_OF[session.role]}/find?${qs}`);
  }, [family, session, router, qs]);
  return (
    <PublicPage>
      <h1>Tìm gia sư, lớp học</h1>
      <p className="lead">
        Lớp đang tuyển sinh và gia sư đã được trung tâm xác minh. Chọn giờ rảnh để thấy mức khớp
        lịch; đăng nhập khi bạn muốn đăng ký học.
      </p>
      <SearchForm
        value={filters}
        audience={GUEST}
        onSearch={(f) => router.replace(`/search?${toQueryString(f)}`)}
      />
      <SearchResults filters={filters} audience={GUEST} />
    </PublicPage>
  );
}

// ---------------------------------------------------------------- price list

const FEE_UNIT = { PER_SESSION: 'buổi', MONTHLY: 'tháng' } as const;

export const gradeText = (r: { gradeFrom: number; gradeTo: number }) =>
  r.gradeFrom === r.gradeTo ? `Lớp ${r.gradeFrom}` : `Lớp ${r.gradeFrom}–${r.gradeTo}`;

/** The rows in force, by subject. `limit` shows the first few (the landing page). */
export function PriceTable({ limit, mode }: { limit?: number; mode?: string }) {
  const list = useLoad(() => api.get<PriceList>('/price-list', { mode }), [mode]);
  return (
    <Loaded state={list}>
      {(p) => {
        const rows = [...p.items].sort(
          (a, b) =>
            a.subject.localeCompare(b.subject, 'vi') ||
            a.gradeFrom - b.gradeFrom ||
            a.mode.localeCompare(b.mode),
        );
        if (rows.length === 0)
          return <EmptyState icon={Tags} title="Trung tâm chưa công bố bảng học phí" />;
        const shown = limit ? rows.slice(0, limit) : rows;
        return (
          <>
            <PriceRows rows={shown} />
            {!limit && p.upcoming && p.upcoming.length > 0 && (
              <>
                <h2>Sắp áp dụng</h2>
                <PriceRows rows={p.upcoming} withDate />
              </>
            )}
          </>
        );
      }}
    </Loaded>
  );
}

function PriceRows({ rows, withDate }: { rows: PriceRow[]; withDate?: boolean }) {
  return (
    <div className="table-wrap price-table stack-sm">
      <table>
        <thead>
          <tr>
            <th>Môn</th>
            <th>Khối</th>
            <th>Hình thức</th>
            <th className="num">Học phí</th>
            {withDate && <th>Áp dụng từ</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="cell-title">
                <b>{r.subject}</b>
              </td>
              <td data-label="Khối">{gradeText(r)}</td>
              <td data-label="Hình thức">{MODE_LABEL[r.mode]}</td>
              <td className="num" data-label="Học phí">
                <span>
                  <span className="fee">{formatMoney(r.amount)}</span>
                  <span className="hint">/{FEE_UNIT[r.feeType]}</span>
                </span>
              </td>
              {withDate && <td data-label="Áp dụng từ">{formatDate(r.effectiveFrom)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** `/price-list`: the centre's listed prices (docs/10 2.1), public. */
export function PublicPriceList() {
  const [mode, setMode] = useState('');
  return (
    <PublicPage>
      <h1>Bảng học phí niêm yết</h1>
      <p className="lead">
        Học phí mỗi buổi theo môn, khối và hình thức học. Gia đình đóng cho trung tâm qua VietQR;
        công của gia sư do trung tâm trả.
      </p>
      <div
        className="chips"
        role="group"
        aria-label="Hình thức"
        style={{ marginBottom: 'var(--s-4)' }}
      >
        {[
          ['', 'Tất cả'],
          ['ONLINE', MODE_LABEL.ONLINE],
          ['OFFLINE', MODE_LABEL.OFFLINE],
        ].map(([v, l]) => (
          <button
            key={v}
            type="button"
            className="chip"
            aria-pressed={mode === v}
            onClick={() => setMode(v)}
          >
            {l}
          </button>
        ))}
      </div>
      <PriceTable mode={mode || undefined} />
    </PublicPage>
  );
}
