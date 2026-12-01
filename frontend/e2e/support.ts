/**
 * Test helpers: accounts in the Firebase Auth Emulator, and a stub for the gateway (`/api/*`)
 * that records every request so tests can check method, path, body and Authorization.
 */
import { randomUUID } from 'node:crypto';
import { expect, type Page, type Route } from '@playwright/test';
import { API_URL } from '../playwright.config';

const EMULATOR = 'http://127.0.0.1:9099';
const PROJECT = 'demo-tms';
const KEY = 'demo-key';

export type Role = 'ADMIN' | 'STAFF' | 'TUTOR' | 'PARENT' | 'STUDENT';

export interface TestUser {
  email: string;
  uid: string;
  userId: string;
  role: Role | null;
}

async function emulator(path: string, body: unknown, admin = false) {
  const res = await fetch(`${EMULATOR}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(admin && { authorization: 'Bearer owner' }),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`emulator ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

/** Sets `role` + `userId` custom claims, as Identity does. */
export async function setClaims(uid: string, claims: Record<string, string>) {
  await emulator(
    `/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`,
    { localId: uid, customAttributes: JSON.stringify(claims) },
    true,
  );
}

/** The emulator account of a Google address (the same `sub` the sign-in page uses). */
export async function googleAccount(email: string): Promise<string> {
  const google = JSON.stringify({ sub: `google-${email}`, email, email_verified: true });
  const { localId } = await emulator(
    `/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${KEY}`,
    {
      postBody: `id_token=${encodeURIComponent(google)}&providerId=google.com`,
      requestUri: 'http://localhost',
      returnSecureToken: true,
      returnIdpCredential: true,
    },
  );
  return localId;
}

/** A fresh emulator account, with claims unless `role` is null. */
export async function createUser(role: Role | null): Promise<TestUser> {
  const email = `${(role ?? 'none').toLowerCase()}.${randomUUID().slice(0, 8)}@example.com`;
  const uid = await googleAccount(email);
  const userId = randomUUID();
  if (role) await setClaims(uid, { role, userId });
  return { email, uid, userId, role };
}

/** An e-mail and password account; `verified` as if its verification link had been opened. */
export async function passwordUser(role: Role, password: string, verified = true) {
  const email = `pw.${role.toLowerCase()}.${randomUUID().slice(0, 8)}@example.com`;
  const { localId: uid } = await emulator(
    `/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${KEY}`,
    { email, password, returnSecureToken: true },
  );
  if (verified) await markVerified(uid);
  const userId = randomUUID();
  await setClaims(uid, { role, userId });
  return { email, uid, userId, role } satisfies TestUser;
}

const markVerified = (uid: string) =>
  emulator(
    `/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`,
    { localId: uid, emailVerified: true },
    true,
  );

/** What opening the link in the verification e-mail does. */
export async function verifyEmail(email: string) {
  const { users } = await emulator(
    `/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:lookup`,
    { email: [email] },
    true,
  );
  await markVerified(users[0].localId);
}

/** The e-mails Firebase would have sent to `email` (the emulator keeps their codes). */
async function mails(email: string, type: 'VERIFY_EMAIL' | 'PASSWORD_RESET') {
  const res = await fetch(`${EMULATOR}/emulator/v1/projects/${PROJECT}/oobCodes`);
  const { oobCodes } = (await res.json()) as {
    oobCodes: { email: string; requestType: string }[];
  };
  return oobCodes.filter((c) => c.email === email && c.requestType === type).length;
}
export const verificationMails = (email: string) => mails(email, 'VERIFY_EMAIL');
export const resetMails = (email: string) => mails(email, 'PASSWORD_RESET');

/** The Firebase uid inside an ID token (no signature check: the emulator issued it). */
export function uidOf(authorization: string | undefined): string | undefined {
  const token = authorization?.replace(/^Bearer /, '');
  if (!token) return undefined;
  const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  return payload.user_id ?? payload.sub;
}

export interface Recorded {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  authorization?: string;
}

type Reply = { status?: number; body?: unknown } | undefined;
type Handler = (req: Recorded, route: Route) => Reply | Promise<Reply>;

/** The centre console's calls (docs/08 P7) with nothing waiting. */
export const EMPTY_CONSOLE: Record<string, Reply> = {
  'GET /learning-requests/dashboard': {
    body: {
      counts: { SUBMITTED: 0, MATCHING: 0, PROPOSED: 0, TRIAL_SCHEDULED: 0, TRIAL_DONE: 0 },
      waitingForMatch: 0,
      waiting: [],
      trials: [],
    },
  },
  'GET /sessions/dashboard': {
    body: {
      openDisputes: 0,
      pendingRatings: 0,
      leaveAwaitingParent: 0,
      upcomingTrials: 0,
      nextTrials: [],
    },
  },
  'GET /billing/invoices/dashboard': {
    body: { overdue: 0, overdueOwed: 0, awaitingPayment: 0, oldestOverdue: [] },
  },
  'GET /tutors/dashboard': { body: { waitingReview: 0, verified: 0, waiting: [] } },
};

/**
 * The TimGiaSu read models every home loads (docs/10 2.6–2.10): nothing new unless a test says
 * otherwise, so older tests need not stub the bell, the Tutor home or the family timeline.
 */
export const EMPTY_TIMGIASU: Record<string, Reply> = {
  // The Tutor home's Join / Start / End presses for today (docs/11 §4.2).
  'GET /sessions': { body: [] },
  'GET /academic/notifications/badge': {
    body: { total: 0, toGrade: 0, leaveRequests: 0, disputes: 0, students: [] },
  },
  'GET /academic/tutor/home': {
    body: {
      date: '2026-11-30',
      today: [],
      toGrade: { count: 0, items: [] },
      leaveRequests: { count: 0, items: [] },
      disputes: { count: 0, items: [] },
      classes: [],
    },
  },
  'GET /billing/payroll/work/summary': {
    body: {
      period: '2026-11',
      sessions: 0,
      total: 0,
      paid: 0,
      inRun: 0,
      payable: 0,
      waiting: 0,
      disputed: 0,
      withoutRate: 0,
    },
  },
  'GET /students/:id/learning-profile': { status: 404, body: { message: 'no profile' } },
  'GET /academic/students/:id/activity': { body: { items: [], nextCursor: null, unread: 0 } },
  'GET /academic/students/:id/todo': { body: { todo: [], done: [] } },
  'GET /billing/students/:id/balance': {
    body: {
      studentId: '',
      studentName: '',
      outstanding: 0,
      overdue: 0,
      currentMonthDraft: 0,
      invoices: [],
    },
  },
  'GET /tutors/locations/provinces': { body: [] },
  'GET /classes': { body: [] },
  // The name in the top bar (a Tutor's or Parent's own profile) and the listed price list.
  'GET /tutors/me': { body: {} },
  'GET /parents/me': { status: 404, body: { code: 'PARENT_PROFILE_REQUIRED' } },
  'GET /price-list': { body: { asOf: '2026-11-30', items: [], upcoming: [] } },
};

/**
 * Stubs the gateway. Keys are `METHOD /path` (path after `/api`, `:param` segments allowed).
 * Unmatched requests answer 501 and are recorded, so a forgotten stub fails loudly.
 */
export async function stubApi(page: Page, handlers: Record<string, Handler | Reply>) {
  const calls: Recorded[] = [];
  const unmatched: string[] = [];
  // The Admin and Staff homes load the centre console: an empty one unless a test says otherwise.
  const table = Object.entries({ ...EMPTY_CONSOLE, ...EMPTY_TIMGIASU, ...handlers }).map(
    ([key, h]) => {
      const [method, pattern] = key.split(' ');
      const re = new RegExp(`^${pattern.replace(/:[^/]+/g, '[^/]+')}$`);
      return { method, re, h };
    },
  );
  await page.route(`${API_URL}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api/, '');
    const rec: Recorded = {
      method: req.method(),
      path,
      query: url.searchParams,
      body: req.postData() ? JSON.parse(req.postData()!) : undefined,
      authorization: (await req.allHeaders()).authorization,
    };
    calls.push(rec);
    const match = table.find((t) => t.method === rec.method && t.re.test(path));
    if (!match) {
      unmatched.push(`${rec.method} ${path}`);
      return route.fulfill({ status: 501, json: { message: `no stub for ${rec.method} ${path}` } });
    }
    const reply = typeof match.h === 'function' ? await match.h(rec, route) : match.h;
    await route.fulfill({ status: reply?.status ?? 200, json: reply?.body ?? {} });
  });
  return {
    calls,
    unmatched,
    /** The recorded calls for `METHOD /path`. */
    find: (method: string, path: string) =>
      calls.filter((c) => c.method === method && c.path === path),
  };
}

export async function signIn(page: Page, user: TestUser) {
  await page.goto('/login');
  await page.getByLabel('Email Google (giả lập)').fill(user.email);
  await page.getByRole('button', { name: 'Đăng nhập với Google' }).click();
  // Signed in: the app leaves the sign-in page (for a home, a role choice, or an error reason).
  await page.waitForURL((url) => url.pathname !== '/login' || url.search !== '');
}

/** Every recorded API call carried the signed-in user's ID token. */
export function expectBearer(calls: Recorded[], user: TestUser) {
  for (const c of calls) expect(uidOf(c.authorization), `${c.method} ${c.path}`).toBe(user.uid);
}

export const meOf = (u: TestUser) => ({
  id: u.userId,
  email: u.email,
  role: u.role,
  status: 'ACTIVE',
  createdAt: '2026-11-01T00:00:00.000Z',
});

/** Unfolds the drawer's "Thêm" section (docs/10 2.13) unless it is open already. */
export async function openMore(page: Page) {
  const more = page.getByRole('navigation', { name: 'Menu chính' }).locator('details.drawer-more');
  if (!(await more.evaluate((d) => (d as HTMLDetailsElement).open)))
    await more.locator('summary').click();
}
