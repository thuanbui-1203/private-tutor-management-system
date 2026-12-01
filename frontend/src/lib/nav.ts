import {
  Activity,
  BadgeCheck,
  BookOpen,
  CalendarDays,
  CalendarRange,
  CalendarX,
  ChevronsUp,
  ClipboardList,
  FileText,
  Gauge,
  GraduationCap,
  Heart,
  History,
  Home,
  Landmark,
  LineChart,
  ListChecks,
  MessageSquareWarning,
  Receipt,
  ScrollText,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Star,
  Tags,
  TrendingUp,
  UserCog,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon?: LucideIcon;
  /** The drawer section it is listed under. */
  group?: string;
  /** Other pages this entry stands for: it is shown active on them too. */
  also?: string[];
  /** The role's main task (a Student's or Parent's "Tìm gia sư"): drawn as a call to action. */
  primary?: boolean;
}

/** The drawer section that starts folded (opened while one of its pages is shown). */
export const MORE_GROUP = 'Thêm';

const CLASSES = 'Lớp và học sinh';
const CENTRE = 'Trung tâm';
const MONEY = 'Tiền';
const ACCOUNT = 'Tài khoản';

/** Each role's menu. A Tutor's focus is their Classes and Students (docs/10 G3). */
export const TUTOR_NAV: NavItem[] = [
  { href: '/tutor', label: 'Tổng quan', icon: Home },
  { href: '/tutor/students', label: 'Học sinh', icon: Users, group: CLASSES },
  { href: '/tutor/classes', label: 'Lớp học', icon: BookOpen, group: CLASSES },
  { href: '/tutor/schedule', label: 'Lịch dạy', icon: CalendarRange, group: CLASSES },
  { href: '/tutor/calendar', label: 'Lịch tháng', icon: CalendarDays, group: CLASSES },
  // Learning requests the centre proposed this Tutor for, and the trial assessment (docs/08 §4.2).
  { href: '/tutor/requests', label: 'Yêu cầu học', icon: ClipboardList, group: CLASSES },
  // Tuition is the centre's (docs/08 C10, P8): a Tutor sees their own pay, never invoices.
  { href: '/tutor/pay', label: 'Công dạy', icon: Wallet, group: MONEY },
  { href: '/tutor/bank-account', label: 'TK nhận lương', icon: Landmark, group: MONEY },
  { href: '/tutor/profile', label: 'Hồ sơ', icon: UserRound, group: ACCOUNT },
];

/** A hired Tutor's rules and violations (docs/11 §4–§5); an applicant has neither yet. */
const RULES = 'Nội quy';
export const HIRED_TUTOR_NAV: NavItem[] = [
  { href: '/tutor/rules', label: 'Nội quy & Quy định', icon: ScrollText, group: RULES },
  { href: '/tutor/violations', label: 'Vi phạm của tôi', icon: ShieldAlert, group: RULES },
];

/** A Tutor's menu: the rules and violations once hired. */
export const tutorNav = (hired: boolean) =>
  hired ? [...TUTOR_NAV, ...HIRED_TUTOR_NAV] : TUTOR_NAV;

/** The centre's money screens under /tutor: Admin (and Staff for invoices), never a Tutor. */
const CENTRE_MONEY_NAV: NavItem[] = [
  { href: '/tutor/invoices', label: 'Hóa đơn', icon: Receipt, group: MONEY },
  { href: '/tutor/revenue', label: 'Doanh thu', icon: TrendingUp, group: MONEY },
  { href: '/tutor/payer-accounts', label: 'TK phụ huynh', icon: Landmark, group: MONEY },
];

/** Pages a Tutor may not open (docs/08 C10): the families' invoices and payments. */
export const tutorMayOpen = (pathname: string) =>
  !CENTRE_MONEY_NAV.some((n) => pathname === n.href || pathname.startsWith(`${n.href}/`));

/** The centre's listed price list (docs/10 2.1): the Admin edits, Staff read. */
const PRICE_LIST: NavItem = {
  href: '/admin/price-list',
  label: 'Bảng học phí',
  icon: Tags,
  group: CENTRE,
};

/** "Quản lý vi phạm" (docs/11 §5): Staff record and list, only the Admin decides. */
const VIOLATIONS: NavItem = {
  href: '/admin/violations',
  label: 'Quản lý vi phạm',
  icon: ShieldAlert,
  group: CENTRE,
};

/** "Duyệt phụ huynh" (docs/hoc-sinh-phu-huynh.md Q1a): Staff and the Admin verify Parents. */
const PARENT_VERIFICATION: NavItem = {
  href: '/admin/parents',
  label: 'Duyệt phụ huynh',
  icon: ShieldCheck,
  group: CENTRE,
};

/** A Staff member's or Admin's own name, phone and province (docs/11 S1). */
const CONTACT_CARD: NavItem = {
  href: '/admin/account',
  label: 'Thông tin liên hệ',
  icon: UserRound,
  group: ACCOUNT,
};

/**
 * Admin: the centre console (their home, docs/08 P7), the Tutors list, then every Tutor screen
 * (they see the whole centre, BR-AU-01).
 */
export const ADMIN_NAV: NavItem[] = [
  { href: '/admin/overview', label: 'Tổng quan', icon: Gauge },
  { href: '/admin', label: 'Gia sư', icon: GraduationCap, group: CENTRE },
  { href: '/admin/users', label: 'Người dùng', icon: UserCog, group: CENTRE },
  { href: '/admin/tutors', label: 'Duyệt gia sư', icon: BadgeCheck, group: CENTRE },
  PARENT_VERIFICATION,
  { href: '/admin/requests', label: 'Yêu cầu học', icon: ClipboardList, group: CENTRE },
  { href: '/admin/disputes', label: 'Phản ánh', icon: MessageSquareWarning, group: CENTRE },
  { href: '/admin/ratings', label: 'Duyệt đánh giá', icon: Star, group: CENTRE },
  VIOLATIONS,
  // The up-rank queue (docs/11 §6): Admin only, it changes pay.
  { href: '/admin/uprank', label: 'Duyệt Up Rank', icon: ChevronsUp, group: CENTRE },
  PRICE_LIST,
  { href: '/admin/payroll', label: 'Trả công', icon: Wallet, group: MONEY },
  { href: '/admin/audit', label: 'Nhật ký', icon: History, group: CENTRE },
  // The Tutor's own view of proposals is not the centre's queue.
  ...TUTOR_NAV.filter((n) => n.group === CLASSES && n.href !== '/tutor/requests'),
  ...CENTRE_MONEY_NAV,
  ...TUTOR_NAV.filter((n) => n.group === MONEY || n.group === ACCOUNT),
  CONTACT_CARD,
];
/**
 * Staff (Giáo vụ, docs/08 C2): the centre's daily work. No payroll, no bank account numbers,
 * no audit trail, no role changes, no revenue: those screens are neither listed nor opened.
 */
export const STAFF_NAV: NavItem[] = [
  { href: '/staff', label: 'Tổng quan', icon: Gauge },
  { href: '/admin/requests', label: 'Yêu cầu học', icon: ClipboardList, group: CENTRE },
  // After a Session: disputes to resolve, ratings of Tutors to approve (docs/08 §5.2).
  { href: '/admin/disputes', label: 'Phản ánh', icon: MessageSquareWarning, group: CENTRE },
  { href: '/admin/ratings', label: 'Duyệt đánh giá', icon: Star, group: CENTRE },
  { href: '/admin/tutors', label: 'Duyệt gia sư', icon: BadgeCheck, group: CENTRE },
  { href: '/admin/users', label: 'Người dùng', icon: UserCog, group: CENTRE },
  PARENT_VERIFICATION,
  VIOLATIONS,
  PRICE_LIST,
  { href: '/tutor/students', label: 'Học sinh', icon: Users, group: CLASSES },
  { href: '/tutor/classes', label: 'Lớp học', icon: BookOpen, group: CLASSES },
  { href: '/tutor/schedule', label: 'Lịch dạy', icon: CalendarRange, group: CLASSES },
  { href: '/tutor/invoices', label: 'Hóa đơn', icon: Receipt, group: MONEY },
  CONTACT_CARD,
];

/** Every page Staff may open: the menu above, their sub-pages, and the Attendance sheets. */
const STAFF_PATHS = [...STAFF_NAV.map((n) => n.href), '/tutor/sessions'];

export const staffMayOpen = (pathname: string) =>
  STAFF_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** The menu of a role that shares the Admin / Tutor screens. */
export const navOf = (role: string | null | undefined) =>
  role === 'ADMIN' ? ADMIN_NAV : role === 'STAFF' ? STAFF_NAV : TUTOR_NAV;

/** Icons the family menu uses (components/family.tsx). */
export const FAMILY_ICONS = {
  Activity,
  CalendarX,
  Send,
  Home,
  Search,
  Heart,
  BookOpen,
  CalendarDays,
  CalendarRange,
  ListChecks,
  LineChart,
  FileText,
  Receipt,
  Landmark,
  Users,
  UserRound,
  ShieldCheck,
  ClipboardList,
  History,
  GraduationCap,
  BadgeCheck,
  MessageSquareWarning,
};
