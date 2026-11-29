import type { NavItem } from '@/components/session';

/** Each role's menu. Screens are added group by group (#23). */
export const TUTOR_NAV: NavItem[] = [
  { href: '/tutor', label: 'Tổng quan' },
  { href: '/tutor/profile', label: 'Hồ sơ' },
  { href: '/tutor/students', label: 'Học sinh' },
  { href: '/tutor/classes', label: 'Lớp học' },
  { href: '/tutor/schedule', label: 'Lịch dạy' },
  // Learning requests the centre proposed this Tutor for, and the trial assessment (docs/08 §4.2).
  { href: '/tutor/requests', label: 'Yêu cầu học' },
  // Tuition is the centre's (docs/08 C10, P8): a Tutor sees their own pay, never invoices.
  { href: '/tutor/pay', label: 'Công dạy' },
  { href: '/tutor/bank-account', label: 'TK nhận lương' },
];

/** The centre's money screens under /tutor: Admin (and Staff for invoices), never a Tutor. */
const CENTRE_MONEY_NAV: NavItem[] = [
  { href: '/tutor/invoices', label: 'Hóa đơn' },
  { href: '/tutor/revenue', label: 'Doanh thu' },
  { href: '/tutor/payer-accounts', label: 'TK phụ huynh' },
];

/** Pages a Tutor may not open (docs/08 C10): the families' invoices and payments. */
export const tutorMayOpen = (pathname: string) =>
  !CENTRE_MONEY_NAV.some((n) => pathname === n.href || pathname.startsWith(`${n.href}/`));
/**
 * Admin: the centre console (their home, docs/08 P7), the Tutors list, then every Tutor screen
 * (they see the whole centre, BR-AU-01).
 */
export const ADMIN_NAV: NavItem[] = [
  { href: '/admin/overview', label: 'Tổng quan' },
  { href: '/admin', label: 'Giáo viên' },
  { href: '/admin/users', label: 'Người dùng' },
  { href: '/admin/tutors', label: 'Duyệt gia sư' },
  { href: '/admin/requests', label: 'Yêu cầu học' },
  { href: '/admin/disputes', label: 'Phản ánh' },
  { href: '/admin/ratings', label: 'Duyệt đánh giá' },
  { href: '/admin/payroll', label: 'Trả công' },
  { href: '/admin/audit', label: 'Nhật ký' },
  // The Tutor's own view of proposals is not the centre's queue.
  ...TUTOR_NAV.slice(1, -2).filter((n) => n.href !== '/tutor/requests'),
  ...CENTRE_MONEY_NAV,
  ...TUTOR_NAV.slice(-2),
];
/**
 * Staff (Giáo vụ, docs/08 C2): the centre's daily work. No payroll, no bank account numbers,
 * no audit trail, no role changes, no revenue: those screens are neither listed nor opened.
 */
export const STAFF_NAV: NavItem[] = [
  { href: '/staff', label: 'Tổng quan' },
  { href: '/admin/requests', label: 'Yêu cầu học' },
  // After a Session: disputes to resolve, ratings of Tutors to approve (docs/08 §5.2).
  { href: '/admin/disputes', label: 'Phản ánh' },
  { href: '/admin/ratings', label: 'Duyệt đánh giá' },
  { href: '/admin/tutors', label: 'Duyệt gia sư' },
  { href: '/admin/users', label: 'Người dùng' },
  { href: '/tutor/students', label: 'Học sinh' },
  { href: '/tutor/classes', label: 'Lớp học' },
  { href: '/tutor/schedule', label: 'Lịch dạy' },
  { href: '/tutor/invoices', label: 'Hóa đơn' },
];

/** Every page Staff may open: the menu above, their sub-pages, and the Attendance sheets. */
const STAFF_PATHS = [...STAFF_NAV.map((n) => n.href), '/tutor/sessions'];

export const staffMayOpen = (pathname: string) =>
  STAFF_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** The menu of a role that shares the Admin / Tutor screens. */
export const navOf = (role: string | null | undefined) =>
  role === 'ADMIN' ? ADMIN_NAV : role === 'STAFF' ? STAFF_NAV : TUTOR_NAV;
