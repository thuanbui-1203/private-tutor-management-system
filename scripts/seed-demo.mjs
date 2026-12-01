// `pnpm seed:demo`: sample accounts and data for demoing the app, created the way real users
// would create them, through the API gateway. Two parts:
//
// 1. The first Tutors and their families (#23): the Tutors sign up, are verified and open their
//    Classes with weekly Schedules; the Parents sign up and add their children, a Student with an
//    e-mail signs up on their own and links to their Parent by a family code; Staff enroll them and
//    record the Payments (the centre takes the money, docs/08 C10).
// 2. The centre model (docs/08, P7): a Staff account (Giáo vụ) granted by an Admin, verified Tutors
//    and one waiting for a review, a Student who signed up on their own and is linked to her Parent
//    by a family code, a learning request taken from the form through matching, a free trial and
//    the Tutor's assessment to the regular enrollment, the online classroom (link, material, an
//    assignment handed in and graded), a leave request the Parent approves, and an adult Student's
//    Session taught, summarised and confirmed with a rating of the Tutor.
//
// The trial and the confirmed Session must have started before the Tutors record them, and the API
// only schedules the future: the seed books them a minute or two ahead and waits for that moment.
// Nothing uses an invitation link or a /internal/test hook, so it also runs against production.
//
// Three ways to sign the demo accounts in (docs/09-huong-dan-demo.md):
//   node scripts/seed-demo.mjs              Google accounts on the Auth emulator (`pnpm emulators`).
//   node scripts/seed-demo.mjs --password   E-mail + password accounts on the Auth emulator: the
//                                           same code as --real, for tests (seed-demo.e2e.spec.ts).
//   node scripts/seed-demo.mjs --real       E-mail + password accounts on the REAL Firebase project
//                                           (the VPS): DEMO_GATEWAY must name its API, e.g.
//                                           https://api.timgiasu.date/api, and no emulator is set.
// With a password, every account is created (or updated) by firebase-admin with the e-mail marked
// verified, then signs in through the Identity Toolkit REST API with the web API key. One random
// password (DEMO_PASSWORD, or 24+ random characters) is shared by every demo account; it is written
// to dumps/demo-passwords.txt (git-ignored; DEMO_PASSWORD_FILE to change) and printed once.
// The Admin step (verify Tutors, grant STAFF, set pay rates) uses `reviewer@tms.demo` with ADMIN
// claims; with a password it is disabled again at the end, so no extra Admin stays behind.
//
// Env: DEMO_GATEWAY (default http://localhost:8080/api),
//      FIREBASE_AUTH_EMULATOR_HOST (default 127.0.0.1:9099; must be unset with --real),
//      --real only: GOOGLE_APPLICATION_CREDENTIALS (else infra/keys/*.json) and FIREBASE_WEB_API_KEY
//      (else NEXT_PUBLIC_FIREBASE_API_KEY from frontend/.env.local).
//
// Re-running is safe: a part whose first account already exists (in Identity) is skipped, and each
// of its accounts is signed up again when its Firebase account is new (a database that outlived
// its accounts gets them back, with their old data); with a password, a second run only resets the
// passwords. A run that stopped half-way leaves its part half-made; empty the stack to seed it again.
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const ARGS = new Set(process.argv.slice(2));
const REAL = ARGS.has('--real');
/** E-mail + password accounts made by firebase-admin (--real, or --password on the emulator). */
const PASSWORD_MODE = REAL || ARGS.has('--password');
const GATEWAY = process.env.DEMO_GATEWAY ?? 'http://localhost:8080/api';
const EMULATOR = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099';
const IDENTITY_TOOLKIT = `http://${EMULATOR}/identitytoolkit.googleapis.com/v1`;
const REVIEWER_EMAIL = 'reviewer@tms.demo';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// ------------------------------------------------------------------ part 1: the first Tutors
const TUTORS = [
  {
    key: 'minh',
    email: 'gv.minh@tms.demo',
    name: 'Thầy Nguyễn Văn Minh',
    classes: [
      {
        key: 'toan9',
        name: 'Toán 9 – Ôn thi vào 10',
        subject: 'Toán',
        type: 'GROUP',
        maxStudents: 6,
        feeType: 'MONTHLY',
        feeAmount: 1_200_000,
        slots: [
          [2, '18:00', '19:30'],
          [5, '18:00', '19:30'],
        ],
      },
      {
        key: 'toan7',
        name: 'Toán 7 – Kèm 1-1',
        subject: 'Toán',
        type: 'ONE_ON_ONE',
        feeType: 'PER_SESSION',
        feeAmount: 250_000,
        slots: [[3, '17:30', '19:00']],
      },
    ],
  },
  {
    key: 'lan',
    email: 'gv.lan@tms.demo',
    name: 'Cô Trần Thị Lan',
    classes: [
      {
        key: 'ielts',
        name: 'IELTS Foundation',
        subject: 'Tiếng Anh',
        type: 'GROUP',
        maxStudents: 8,
        feeType: 'MONTHLY',
        feeAmount: 1_500_000,
        slots: [
          [2, '19:00', '20:30'],
          [4, '19:00', '20:30'],
        ],
      },
      {
        key: 'anh6',
        name: 'Tiếng Anh 6 – Nhóm nhỏ',
        subject: 'Tiếng Anh',
        type: 'GROUP',
        maxStudents: 4,
        feeType: 'PER_SESSION',
        feeAmount: 200_000,
        slots: [[7, '09:00', '10:30']],
      },
    ],
  },
];

// `email`: the Student signs up on their own (else their Parent adds them). `tutor`: whose Classes
// they take (informational). `payer: 'SELF'`: an adult who signs up pays for themselves.
// `pay`: 'full' | 'partial' | undefined (unpaid) for a MONTHLY Enrollment invoice.
const STUDENTS = [
  {
    tutor: 'minh',
    fullName: 'Nguyễn Minh Khoa',
    dob: '2011-03-15',
    grade: 9,
    school: 'THCS Trưng Vương',
    email: 'hs.khoa@tms.demo',
    parent: {
      key: 'hoa',
      fullName: 'Nguyễn Thị Hoa',
      phone: '0912345678',
      email: 'ph.hoa@tms.demo',
    },
    classes: [['toan9', 'full']],
  },
  {
    tutor: 'minh',
    fullName: 'Nguyễn Thu Hà',
    dob: '2013-08-02',
    grade: 7,
    school: 'THCS Trưng Vương',
    parent: { key: 'hoa' },
    classes: [['toan7']],
  },
  {
    tutor: 'minh',
    fullName: 'Trần Gia Bảo',
    dob: '2011-11-20',
    grade: 9,
    school: 'THCS Nguyễn Du',
    parent: { key: 'nam', fullName: 'Trần Văn Nam', phone: '0987654321', email: 'ph.nam@tms.demo' },
    classes: [['toan9']],
  },
  {
    tutor: 'minh',
    fullName: 'Lê Hoàng Phúc',
    dob: '2011-06-09',
    grade: 9,
    school: 'THCS Nguyễn Du',
    parent: {
      key: 'tuan',
      fullName: 'Lê Minh Tuấn',
      phone: '0903111222',
      email: 'ph.tuan@tms.demo',
    },
    classes: [['toan9', 'partial']],
  },
  {
    tutor: 'lan',
    fullName: 'Phạm Quỳnh Anh',
    dob: '2008-01-25',
    grade: 12,
    school: 'THPT Chu Văn An',
    email: 'hs.quynhanh@tms.demo',
    payer: 'SELF',
    classes: [['ielts', 'full']],
  },
  {
    tutor: 'lan',
    fullName: 'Võ Đức Huy',
    dob: '2014-04-12',
    grade: 6,
    school: 'THCS Lê Lợi',
    parent: {
      key: 'thao',
      fullName: 'Võ Thị Thảo',
      phone: '0938222333',
      email: 'ph.thao@tms.demo',
    },
    classes: [['anh6'], ['ielts', 'full']],
  },
  {
    tutor: 'lan',
    fullName: 'Đặng Bảo Ngọc',
    dob: '2014-09-30',
    grade: 6,
    school: 'THCS Lê Lợi',
    parent: { key: 'mai', fullName: 'Đặng Thị Mai', phone: '0977444555', email: 'ph.mai@tms.demo' },
    classes: [['anh6']],
  },
];

// ------------------------------------------------------------------ part 2: the centre model
const STAFF_EMAIL = 'giaovu@tms.demo';
const CENTRE = {
  hanh: {
    email: 'gv.hanh@tms.demo',
    name: 'Cô Phạm Thu Hạnh',
    subjects: [{ subject: 'Toán', gradeFrom: 6, gradeTo: 12 }],
    availability: [
      { weekday: 3, startTime: '17:00', endTime: '21:00' },
      { weekday: 6, startTime: '17:00', endTime: '21:00' },
    ],
  },
  dung: {
    email: 'gv.dung@tms.demo',
    name: 'Thầy Lê Quốc Dũng',
    subjects: [{ subject: 'Toán', gradeFrom: 9, gradeTo: 12 }],
    availability: [{ weekday: 7, startTime: '07:30', endTime: '11:30' }],
  },
  /** Submitted, not reviewed yet: something for Staff to do on the console. */
  ngoc: {
    email: 'gv.ngoc@tms.demo',
    name: 'Cô Ngô Bích Ngọc',
    subjects: [{ subject: 'Tiếng Anh', gradeFrom: 6, gradeTo: 12 }],
    availability: [{ weekday: 2, startTime: '18:00', endTime: '21:00' }],
  },
  linh: { email: 'hs.linh@tms.demo', fullName: 'Đỗ Khánh Linh', dob: '2011-05-20' },
  trang: { email: 'ph.trang@tms.demo', fullName: 'Đỗ Thu Trang', phone: '0907778899' },
  an: { email: 'hs.an@tms.demo', fullName: 'Trần Bảo An', dob: '2006-09-12' },
  /** Cô Hạnh's regular Class the request ends in (Staff create it for her). */
  hanhClass: {
    name: 'Toán 9 – Nhóm nhỏ ôn thi vào 10',
    subject: 'Toán',
    type: 'GROUP',
    maxStudents: 4,
    feeType: 'MONTHLY',
    feeAmount: 1_000_000,
    slots: [
      [3, '19:00', '20:30'],
      [6, '19:00', '20:30'],
    ],
  },
  dungClass: {
    name: 'Toán 12 – Luyện thi THPT',
    subject: 'Toán',
    type: 'GROUP',
    maxStudents: 6,
    feeType: 'PER_SESSION',
    feeAmount: 300_000,
    slots: [[7, '08:00', '09:30']],
  },
};

// ------------------------------------------------------------------ HTTP
async function call(url, init = {}) {
  const res = await fetch(url, init);
  const text = await res.text();
  let body = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* keep text */
  }
  return { status: res.status, body };
}
async function firebase(path, body) {
  const r = await call(`${IDENTITY_TOOLKIT}/${path}?key=demo-key`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (r.status !== 200) throw new Error(`firebase ${path}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

// ------------------------------------------------------------------ password mode
/** Refuses what would touch the wrong project; returns firebase-admin, the key and the password. */
function passwordSetup() {
  if (REAL) {
    if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
      fail('--real is for the real Firebase project: unset FIREBASE_AUTH_EMULATOR_HOST');
    }
    if (!process.env.DEMO_GATEWAY) {
      fail('--real needs DEMO_GATEWAY, the real API (e.g. https://api.timgiasu.date/api)');
    }
    if (/\/\/(localhost|127\.0\.0\.1)[:/]/.test(GATEWAY)) {
      fail(`--real refuses a local gateway (${GATEWAY}): local stacks use the emulator`);
    }
  } else {
    // The emulator by construction: firebase-admin talks to it, never to a real project.
    process.env.FIREBASE_AUTH_EMULATOR_HOST = EMULATOR;
  }
  // firebase-admin is a dependency of identity-service only.
  const require = createRequire(join(ROOT, 'backend/identity-service/package.json'));
  const { cert, initializeApp } = require('firebase-admin/app');
  const { getAuth } = require('firebase-admin/auth');
  let app;
  let apiKey = 'demo-key';
  let signInBase = IDENTITY_TOOLKIT;
  if (REAL) {
    const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS || firstKeyFile();
    if (!keyFile) fail('--real needs GOOGLE_APPLICATION_CREDENTIALS or a key in infra/keys/');
    const key = JSON.parse(readFileSync(keyFile, 'utf8'));
    if (!key.project_id || key.project_id.startsWith('demo-')) {
      fail(`the service account key is for "${key.project_id}", not a real project`);
    }
    app = initializeApp({ projectId: key.project_id, credential: cert(key) });
    apiKey = process.env.FIREBASE_WEB_API_KEY || webApiKey();
    if (!apiKey) {
      fail(
        '--real needs FIREBASE_WEB_API_KEY or NEXT_PUBLIC_FIREBASE_API_KEY in frontend/.env.local',
      );
    }
    signInBase = 'https://identitytoolkit.googleapis.com/v1';
    console.log(`Real Firebase project ${key.project_id}, API ${GATEWAY}`);
  } else {
    app = initializeApp({ projectId: 'demo-tms' });
    console.log(`Password accounts on the Auth emulator ${EMULATOR}, API ${GATEWAY}`);
  }
  const password = process.env.DEMO_PASSWORD || randomBytes(24).toString('base64url');
  if (password.length < 12) fail('DEMO_PASSWORD must have at least 12 characters');
  savePassword(password);
  return { auth: getAuth(app), apiKey, signInBase, password };
}

function fail(message) {
  console.error(`seed:demo: ${message}`);
  process.exit(1);
}
function firstKeyFile() {
  const dir = join(ROOT, 'infra/keys');
  const file = existsSync(dir) && readdirSync(dir).find((f) => f.endsWith('.json'));
  return file ? join(dir, file) : undefined;
}
function webApiKey() {
  const file = join(ROOT, 'frontend/.env.local');
  if (!existsSync(file)) return undefined;
  return readFileSync(file, 'utf8')
    .match(/^NEXT_PUBLIC_FIREBASE_API_KEY=(.*)$/m)?.[1]
    ?.trim()
    .replace(/^["']|["']$/g, '');
}
/**
 * Saved before any account changes, so a failure half-way never loses it. Only the line of the
 * demo accounts is replaced: rotate-demo-passwords.mjs keeps admin@tms.local's in the same file.
 */
function savePassword(password) {
  const file = process.env.DEMO_PASSWORD_FILE || join(ROOT, 'dumps/demo-passwords.txt');
  mkdirSync(dirname(file), { recursive: true });
  const kept = existsSync(file)
    ? readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .filter((l) => l && !l.startsWith('*@tms.demo:'))
    : [];
  writeFileSync(file, [...kept, `*@tms.demo: ${password}`, ''].join('\n'), { mode: 0o600 });
  console.log(`Password of every demo account (also in ${file}): ${password}`);
}

let pw; // set by main() in password mode
const accounts = new Map(); // e-mail → Firebase uid, once made ready in this run

/**
 * The e-mail + password account, ready to sign in: created when missing (a database may have
 * outlived its Firebase accounts), else given this run's password. Marked verified (C1).
 */
async function ensureAccount(email, { enable = false } = {}) {
  if (accounts.has(email)) return accounts.get(email);
  let uid;
  try {
    uid = (await pw.auth.getUserByEmail(email)).uid;
    await pw.auth.updateUser(uid, {
      password: pw.password,
      emailVerified: true,
      ...(enable && { disabled: false }),
    });
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') throw err;
    uid = (await pw.auth.createUser({ email, password: pw.password, emailVerified: true })).uid;
  }
  accounts.set(email, uid);
  return uid;
}

/** Signs in as the app does: Google on the emulator, or e-mail + password. */
const signIn = async (email) => {
  if (PASSWORD_MODE) {
    await ensureAccount(email);
    const r = await call(`${pw.signInBase}/accounts:signInWithPassword?key=${pw.apiKey}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: pw.password, returnSecureToken: true }),
    });
    if (r.status !== 200)
      throw new Error(`sign-in ${email}: ${r.status} ${JSON.stringify(r.body)}`);
    return new Api(r.body.idToken, email);
  }
  const google = JSON.stringify({ sub: `google-${email}`, email, email_verified: true });
  const { idToken } = await firebase('accounts:signInWithIdp', {
    postBody: `id_token=${encodeURIComponent(google)}&providerId=google.com`,
    requestUri: 'http://localhost',
    returnSecureToken: true,
    returnIdpCredential: true,
  });
  return new Api(idToken, email);
};
const roleOf = (api) =>
  JSON.parse(Buffer.from(api.token.split('.')[1], 'base64url').toString()).role;

class Api {
  constructor(token, email) {
    this.token = token;
    this.email = email;
  }
  async ok(method, path, body) {
    const r = await call(`${GATEWAY}${path}`, {
      method,
      headers: {
        ...(this.token && { authorization: `Bearer ${this.token}` }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (r.status >= 300)
      throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }
}

/** Events travel through RabbitMQ: retry until the other service has caught up. */
async function eventually(check, timeoutMs = 45_000, every = 700) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      return await check();
    } catch (e) {
      last = e;
      await sleep(every);
    }
  }
  throw last;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Vietnam (UTC+7) `YYYY-MM-DD` and `HH:MM` of an instant. */
const vnDate = (ms = Date.now()) => new Date(ms + 7 * HOUR).toISOString().slice(0, 10);
const vnTime = (ms) => new Date(ms + 7 * HOUR).toISOString().slice(11, 16);
const tomorrowVn = () => vnDate(Date.now() + DAY);

/**
 * A Session slot starting at a whole minute 1–2 minutes from now (today, Vietnam time), up to 45
 * minutes long; null just before midnight, when it would not fit today.
 */
function soonSlot() {
  const startsAt = Math.ceil((Date.now() + MINUTE) / MINUTE) * MINUTE;
  const date = vnDate(startsAt);
  const end = startsAt + 45 * MINUTE;
  const endTime = vnDate(end) === date ? vnTime(end) : '23:59';
  const startTime = vnTime(startsAt);
  return endTime > startTime ? { date, startTime, endTime, startsAt } : null;
}

// ------------------------------------------------------------------ accounts
/** Signs up with a role (and a Student's name + date of birth); returns a token with the claims. */
async function register(email, role, profile) {
  await (await signIn(email)).ok('POST', '/auth/register', { role, ...(profile && { profile }) });
  return signIn(email);
}

/** A made-up but valid Vietnamese mobile, the same for an e-mail on every run. */
function demoPhone(email) {
  let h = 0;
  for (const c of email) h = (h * 31 + c.charCodeAt(0)) % 100_000_000;
  return `09${String(h).padStart(8, '0')}`;
}

/**
 * A Tutor's profile, a CV and a degree, and the application (docs/11 §4). `review`: true = the
 * Admin takes them through recruitment (CV round, invitation, both rounds passed) and hires them;
 * 'invited' = stops after the invitation e-mail; false = left at the CV round.
 */
async function newTutor(t, admin, review = true) {
  const api = await register(t.email, 'TUTOR');
  await api.ok('PUT', '/tutors/me', {
    kind: 'GRADUATE',
    displayName: t.name,
    phone: demoPhone(t.email),
    provinceCode: 1,
    school: 'Đại học Sư phạm Hà Nội',
    schoolCountry: 'VN',
    subjects: t.subjects,
    areas: [{ kind: 'LOCAL', provinceCode: 1, wardCode: null }, { kind: 'ONLINE' }],
    availability: t.availability,
  });
  const pdf = Buffer.from('%PDF-1.4\nBang tot nghiep (du lieu demo)\n%%EOF\n').toString('base64');
  const cv = Buffer.from('%PDF-1.4\nCV (du lieu demo)\n%%EOF\n').toString('base64');
  await api.ok('POST', '/tutors/me/credentials', {
    kind: 'CV',
    title: 'CV',
    issuer: 'Tự khai',
    country: 'VN',
    file: { name: 'cv-demo.pdf', contentBase64: cv },
  });
  await api.ok('POST', '/tutors/me/credentials', {
    kind: 'DEGREE',
    title: 'Cử nhân Sư phạm',
    issuer: 'Đại học Sư phạm Hà Nội',
    country: 'VN',
    file: { name: 'bang-demo.pdf', contentBase64: pdf },
  });
  const p = await api.ok('POST', '/tutors/me/submit');
  if (review) {
    const day = 86_400_000;
    await admin.ok('POST', `/tutors/${p.tutorId}/recruitment/cv`, { note: 'Dữ liệu mẫu' });
    await admin.ok('POST', `/tutors/${p.tutorId}/recruitment/invite`, {
      interviewAt: new Date(Date.now() + day).toISOString(),
      trialAt: new Date(Date.now() + 2 * day).toISOString(),
      trialSubject: t.subjects[0].subject,
      note: 'Mang theo bằng gốc để đối chiếu',
    });
  }
  if (review === true) {
    for (const round of ['INTERVIEW', 'TRIAL'])
      await admin.ok('POST', `/tutors/${p.tutorId}/recruitment/results`, {
        round,
        result: 'PASSED',
      });
    await admin.ok('POST', `/tutors/${p.tutorId}/review`, {
      decision: 'VERIFY',
      credentials: p.credentials.map((c) => ({ id: c.id, status: 'VERIFIED' })),
      subjects: p.subjects.map((s) => ({ id: s.id, status: 'VERIFIED' })),
    });
  }
  api.tutorId = p.tutorId;
  return api;
}

/**
 * An Admin for the review: an account given the ADMIN claims directly (no users row; the gateway
 * and the services only read the claims). With a password it is enabled for this run only:
 * retireReviewer() disables it again, so no standing extra Admin is left (docs/09).
 */
async function reviewer() {
  const email = REVIEWER_EMAIL;
  if (PASSWORD_MODE) {
    const uid = await ensureAccount(email, { enable: true });
    await pw.auth.setCustomUserClaims(uid, { role: 'ADMIN', userId: randomUUID() });
    return signIn(email);
  }
  const { users } = await firebase('accounts:lookup', {
    idToken: (await signIn(email)).token,
  });
  const res = await fetch(
    `http://${EMULATOR}/identitytoolkit.googleapis.com/v1/projects/demo-tms/accounts:update`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
      body: JSON.stringify({
        localId: users[0].localId,
        customAttributes: JSON.stringify({ role: 'ADMIN', userId: randomUUID() }),
      }),
    },
  );
  if (!res.ok) throw new Error(`reviewer claims: ${res.status}`);
  return signIn(email);
}

/** Password mode: the reviewer loses its claims and is disabled; its tokens stop working. */
async function retireReviewer() {
  if (!PASSWORD_MODE || !accounts.has(REVIEWER_EMAIL)) return;
  const uid = accounts.get(REVIEWER_EMAIL);
  await pw.auth.setCustomUserClaims(uid, null);
  await pw.auth.updateUser(uid, { disabled: true });
  await pw.auth.revokeRefreshTokens(uid);
  console.log(`✓ ${REVIEWER_EMAIL} disabled again (no extra Admin left)`);
}

/**
 * The centre's Staff member (docs/08 C2), the way it really happens: the person signs up (as a
 * Parent: nobody can choose STAFF), then an Admin grants the role. Kept when it is there already.
 */
async function staffAccount(admin) {
  let api = await signIn(STAFF_EMAIL);
  if (roleOf(api) !== 'STAFF') {
    // Identity gives a known address its role back on a new emulator account (signInAgain).
    if (!roleOf(api)) api = await register(STAFF_EMAIL, 'PARENT');
    if (roleOf(api) !== 'STAFF') {
      const me = await api.ok('GET', '/users/me');
      await admin.ok('PATCH', `/users/${me.id}`, { role: 'STAFF' });
      // The grant revoked the old tokens; revocation is compared in whole seconds.
      await sleep(1100);
      console.log(`✓ Staff ${STAFF_EMAIL} (Giáo vụ)`);
      api = await signIn(STAFF_EMAIL);
    }
  }
  // Their contact card (docs/11 S1), shown in the Admin's "Người dùng" list.
  await api.ok('PATCH', '/users/me', {
    fullName: 'Phạm Thu Hà',
    phone: demoPhone(STAFF_EMAIL),
    provinceCode: 1,
  });
  return api;
}

/** A Class's weekly Schedules from tomorrow, once schedule-service knows the Class. */
async function weekly(api, classId, slots) {
  for (const [weekday, startTime, endTime] of slots) {
    await eventually(() =>
      api.ok('POST', '/schedules', {
        classId,
        weekday,
        startTime,
        endTime,
        fromDate: tomorrowVn(),
      }),
    );
  }
}

/** Staff record the whole (or half of the) Enrollment invoice: the centre takes the money (C10). */
/**
 * A Parent who signed up on their own waits for the centre's check before their children's first
 * paid enrollment (docs/hoc-sinh-phu-huynh.md Q1a): Staff verify them ("Duyệt phụ huynh").
 * Already verified on a re-run (409): nothing to do.
 */
async function verifyParent(staff, parent) {
  const { id, verification } = await parent.ok('GET', '/parents/me');
  if (verification === 'VERIFIED') return;
  await staff.ok('POST', `/parents/${id}/review`, { decision: 'VERIFY' });
}

async function payEnrollment(staff, enrollmentId, pay) {
  const invoice = await eventually(() =>
    staff.ok('GET', `/billing/enrollments/${enrollmentId}/invoice`),
  );
  const amount = pay === 'full' ? invoice.total : Math.round(invoice.total / 2 / 1000) * 1000;
  await staff.ok('POST', `/billing/invoices/${invoice.id}/payments`, {
    amount,
    method: pay === 'full' ? 'BANK_TRANSFER' : 'CASH',
    note: 'Dữ liệu demo',
  });
  return amount;
}

/**
 * Was a part seeded already? Its first account signs in with a role, or Identity knows the
 * address: the databases kept their data while the Firebase accounts went (an emulator started
 * empty, or a real project whose demo accounts were deleted). Then every account of the part
 * that Identity knows is signed up again, which gives it its role and its data back (Identity
 * relinks a known, verified address), and the part is left as it is.
 */
async function seeded(emails, admin) {
  const [first] = emails;
  const signedIn = await signIn(first);
  // One list per role: each lists its newest 500, and a busy database has more users in all.
  const known = new Set();
  for (const role of ['TUTOR', 'PARENT', 'STUDENT', 'STAFF']) {
    for (const u of await admin.ok('GET', `/users?role=${role}`)) known.add(u.email);
  }
  if (!roleOf(signedIn) && !known.has(first)) return false;
  let restored = 0;
  for (const email of emails) {
    if (!known.has(email) || roleOf(await signIn(email))) continue;
    // The role sent is ignored for a known address: Identity gives back the one it has.
    await register(email, 'PARENT');
    restored++;
  }
  if (restored) console.log(`  ✓ ${restored} account(s) signed up again, with their data`);
  return true;
}

// ------------------------------------------------------------------ part 1
/** Every account of part 1, its first Tutor first. */
const PART1_EMAILS = [
  ...TUTORS.map((t) => t.email),
  ...new Set(STUDENTS.flatMap((s) => [s.email, s.parent?.email]).filter(Boolean)),
];

async function firstTutors(admin, staff) {
  if (await seeded(PART1_EMAILS, admin)) {
    console.log(`Part 1 already there (${TUTORS[0].email} is known): skipped.`);
    return;
  }
  const tutors = {};
  const classes = {};
  for (const t of TUTORS) {
    const subjects = [...new Set(t.classes.map((c) => c.subject))].map((subject) => ({
      subject,
      gradeFrom: 6,
      gradeTo: 12,
    }));
    const availability = [{ weekday: 2, startTime: '17:00', endTime: '21:00' }];
    const api = await newTutor({ ...t, subjects, availability }, admin);
    tutors[t.key] = api;
    console.log(`✓ Tutor ${t.email}`);
    for (const c of t.classes) {
      const { key, slots, ...body } = c;
      // Tuition is the centre's (docs/08 C10): Staff open the Class for the Tutor with its fee.
      const cls = await eventually(() =>
        staff.ok('POST', '/classes', { ...body, tutorId: api.tutorId, chargeAbsent: true }),
      );
      classes[key] = { ...cls, ...c, api };
      await weekly(api, cls.id, slots);
      console.log(`  ✓ Class "${c.name}" + ${slots.length} weekly schedule(s)`);
    }
  }

  // The families sign up themselves (no invitation link: this also runs against production).
  const parents = {}; // key → the Parent's Api
  for (const s of STUDENTS) {
    let parent = s.parent && parents[s.parent.key];
    if (s.parent && !parent) {
      const { key, fullName, phone, email } = s.parent;
      parent = await register(email, 'PARENT');
      await parent.ok('PUT', '/parents/me', { fullName, phone });
      await verifyParent(staff, parent);
      parents[key] = parent;
      console.log(`✓ Parent ${email}`);
    }
    let studentId;
    if (s.email) {
      // A Student with an e-mail signs up on their own; their Parent links by a family code.
      const me = await register(s.email, 'STUDENT', { fullName: s.fullName, dob: s.dob });
      studentId = (await eventually(() => me.ok('GET', '/students/me'))).id;
      await eventually(() =>
        staff.ok('PATCH', `/students/${studentId}`, { grade: s.grade, school: s.school }),
      );
      if (parent) {
        const { code } = await me.ok('POST', '/family/codes', { studentId });
        await parent.ok('POST', '/family/codes/accept', { code });
      }
      console.log(`✓ Student ${s.email} (${s.fullName})${parent ? ', linked by family code' : ''}`);
    } else {
      // A younger child without an e-mail: added by their Parent, who becomes the primary Parent.
      studentId = (
        await parent.ok('POST', '/parents/me/children', {
          fullName: s.fullName,
          dob: s.dob,
          grade: s.grade,
          school: s.school,
        })
      ).id;
      console.log(`✓ Student ${s.fullName}, added by ${s.parent.email}`);
    }

    // Staff enroll the Student (a Tutor enrolls only Students they already teach, BR-ST-09).
    for (const [classKey, pay] of s.classes) {
      const cls = classes[classKey];
      const enr = await eventually(() =>
        staff.ok('POST', `/classes/${cls.id}/enrollments`, { studentId }),
      );
      let note = enr.status;
      if (cls.feeType === 'MONTHLY' && pay) {
        const amount = await payEnrollment(staff, enr.id, pay);
        note += ` → paid ${pay} (${amount.toLocaleString('vi-VN')} VND)`;
      }
      console.log(`  ✓ Enrolled in "${cls.name}": ${note}`);
    }
  }
}

// ------------------------------------------------------------------ part 2
/** Every account of part 2, its first Tutor first. */
const PART2_EMAILS = ['hanh', 'dung', 'ngoc', 'linh', 'trang', 'an'].map((k) => CENTRE[k].email);

async function centreStory(admin, staff) {
  if (await seeded(PART2_EMAILS, admin)) {
    console.log(`Part 2 already there (${CENTRE.hanh.email} is known): skipped.`);
    return;
  }
  // ---- Tutors: two verified for matching, one waiting for a review.
  const hanh = await newTutor(CENTRE.hanh, admin);
  const dung = await newTutor(CENTRE.dung, admin);
  // Mid-recruitment: CV round passed, invited to the interview and the trial teaching.
  await newTutor(CENTRE.ngoc, admin, 'invited');
  console.log(
    `✓ Tutors ${CENTRE.hanh.email}, ${CENTRE.dung.email} (verified), ${CENTRE.ngoc.email} (waiting for a review)`,
  );

  // ---- Ranks (docs/11 §1): every hired Tutor starts at C (code GS.C.<YY><XXX>); the Admin
  // raises Thầy Dũng to TC by hand, so the demo shows both ranks (TC pays from next month).
  await admin.ok('POST', `/tutors/${dung.tutorId}/rank-up`, { reason: 'Dữ liệu mẫu' });
  console.log(`✓ Ranks: ${CENTRE.hanh.email} C, ${CENTRE.dung.email} TC (pay from next month)`);

  // ---- Violations (docs/11 §5): Staff record two by hand. Cô Hạnh explains her late start (the
  // Admin decides it in the demo); Thầy Dũng's unexcused absence waits for his explanation (3 days,
  // then 200.000 VND is taken from this month's pay). The system detects the others by itself.
  const late = await staff.ok('POST', `/tutors/${hanh.tutorId}/violations`, {
    type: 'LATE_START',
    detail: 'Vào lớp muộn 20 phút, gia đình báo qua điện thoại (dữ liệu mẫu)',
  });
  await hanh.ok('POST', `/tutors/me/violations/${late.id}/explanation`, {
    explanation: 'Xe hỏng giữa đường, em đã nhắn phụ huynh trước giờ học.',
  });
  await staff.ok('POST', `/tutors/${dung.tutorId}/violations`, {
    type: 'UNEXCUSED_ABSENCE',
    detail: 'Không đến dạy, không báo trước (dữ liệu mẫu)',
  });
  console.log(
    `✓ Violations: ${CENTRE.hanh.email} late start (explained), ${CENTRE.dung.email} unexcused absence`,
  );

  // ---- Staff open each verified Tutor's regular Class; pay follows the Tutor's rank by the hour.
  const regular = {};
  for (const [key, tutor, spec] of [
    ['hanh', hanh, CENTRE.hanhClass],
    ['dung', dung, CENTRE.dungClass],
  ]) {
    const { slots, ...body } = spec;
    const cls = await eventually(() =>
      staff.ok('POST', '/classes', { ...body, tutorId: tutor.tutorId, chargeAbsent: true }),
    );
    await weekly(tutor, cls.id, slots);
    regular[key] = cls;
    console.log(`  ✓ Class "${spec.name}" of ${tutor.email}, weekly schedule`);
  }

  // ---- Linh (15) signs up on her own; her mother links to her with a family code.
  const L = CENTRE.linh;
  const linh = await register(L.email, 'STUDENT', { fullName: L.fullName, dob: L.dob });
  const linhId = (await eventually(() => linh.ok('GET', '/students/me'))).id;
  await linh.ok('PUT', `/students/${linhId}/learning-profile`, {
    school: 'THCS Cầu Giấy',
    grade: 9,
    programme: 'MOET',
    subjectLevels: [{ subject: 'Toán', level: 'AVERAGE' }],
    goals: 'Đạt 8 điểm Toán thi vào lớp 10',
    mode: 'ONLINE',
    freeSlots: [
      { weekday: 3, start: '18:30', end: '21:00' },
      { weekday: 6, start: '18:30', end: '21:00' },
    ],
  });
  const T = CENTRE.trang;
  const trang = await register(T.email, 'PARENT');
  await trang.ok('PUT', '/parents/me', { fullName: T.fullName, phone: T.phone });
  await verifyParent(staff, trang);
  const { code } = await linh.ok('POST', '/family/codes', { studentId: linhId });
  await trang.ok('POST', '/family/codes/accept', { code });
  console.log(`✓ ${L.email} signed up on her own; ${T.email} linked by family code`);

  // ---- The request form, Staff matching, the family's choice, the Admin's pay for the match.
  const req = await trang.ok('POST', '/learning-requests', {
    studentId: linhId,
    subject: 'Toán',
    grade: 9,
    goal: 'Vững hình học, đạt 8 điểm Toán thi vào lớp 10',
    mode: 'ONLINE',
    preferredSlots: [
      { weekday: 3, startTime: '19:00', endTime: '20:30' },
      { weekday: 6, startTime: '19:00', endTime: '20:30' },
    ],
    tutorWishes: 'Cô giáo kiên nhẫn, giảng chậm',
    budget: 250_000,
  });
  await trang.ok('POST', `/students/${linhId}/placement-surveys`, {
    subject: 'Toán',
    selfLevel: 3,
    lastScore: '6.5',
    weakAreas: 'Hình học: tam giác đồng dạng, đường tròn',
    goal: 'Đạt 8 điểm thi vào lớp 10',
    learningRequestId: req.id,
  });
  await staff.ok('POST', `/learning-requests/${req.id}/take`);
  const proposed = await staff.ok('POST', `/learning-requests/${req.id}/matches`, {
    tutors: [
      { tutorId: hanh.tutorId, note: 'Nhiều kinh nghiệm ôn thi vào 10, dạy chậm và kỹ' },
      { tutorId: dung.tutorId },
    ],
  });
  const matchHanh = proposed.matches.find(
    (m) => m.tutorId === hanh.tutorId && m.status === 'PROPOSED',
  );
  await trang.ok('POST', `/learning-requests/${req.id}/choose`, { matchId: matchHanh.id });
  // The Admin gives this assignment its own hourly pay (docs/11 §1): it becomes the rate of the
  // Class Trang joins later; the trial itself is paid rank × hours ("Phí học thử").
  await admin.ok('PUT', `/learning-requests/${req.id}/matches/${matchHanh.id}/pay-rate`, {
    payRate: 60_000,
  });
  const trial = await staff.ok('POST', `/learning-requests/${req.id}/trial`);
  const trialClassId = trial.matches.find((m) => m.status === 'CHOSEN').trialClassId;
  console.log(
    `✓ Learning request: proposed 2 Tutors, the family chose ${CENTRE.hanh.email}, free trial`,
  );

  // ---- An (20) signs up on her own; Staff enroll her in Thầy Dũng's Class. She also asks for
  // English: a request left waiting for Staff on the console.
  const A = CENTRE.an;
  const an = await register(A.email, 'STUDENT', { fullName: A.fullName, dob: A.dob });
  const anId = (await eventually(() => an.ok('GET', '/students/me'))).id;
  await eventually(() =>
    staff.ok('POST', `/classes/${regular.dung.id}/enrollments`, { studentId: anId }),
  );
  await an.ok('POST', '/learning-requests', {
    studentId: anId,
    subject: 'Tiếng Anh',
    grade: 12,
    goal: 'IELTS 6.5 trước khi vào đại học',
    mode: 'ONLINE',
  });
  console.log(`✓ ${A.email} signed up on her own, enrolled in "${CENTRE.dungClass.name}"`);

  // ---- Sessions: a second trial Session in 3 days (also syncs the trial Class), then a trial
  // Session and one of Thầy Dũng's starting in a minute or two.
  await eventually(() =>
    staff.ok('POST', '/sessions', {
      classId: trialClassId,
      date: vnDate(Date.now() + 3 * DAY),
      startTime: '17:00',
      endTime: '18:00',
    }),
  );
  let slot = soonSlot();
  if (!slot) {
    await sleep(3 * MINUTE); // just before midnight: wait for the next day
    slot = soonSlot();
  }
  const { startsAt, ...when } = slot;
  const trialNow = await staff.ok('POST', '/sessions', { classId: trialClassId, ...when });
  const dungNow = await staff.ok('POST', '/sessions', { classId: regular.dung.id, ...when });
  console.log(`  … waiting for the Sessions of ${when.startTime} to start`);
  await sleep(Math.max(0, startsAt - Date.now()) + 2_000);

  // ---- The trial is taught: Attendance, a summary, the assessment; the family rates the fit.
  await eventually(() =>
    hanh.ok('PUT', `/sessions/${trialNow.id}/attendance`, {
      records: [{ studentId: linhId, status: 'PRESENT' }],
    }),
  );
  await eventually(() =>
    hanh.ok('PUT', `/academic/sessions/${trialNow.id}/note`, {
      topic: 'Học thử: hệ thức lượng trong tam giác vuông',
      summary: 'Ôn hệ thức lượng, làm 4 bài tập. Em hiểu bài nhưng tính toán còn chậm.',
    }),
  );
  await eventually(() =>
    hanh.ok('POST', `/learning-requests/${req.id}/assessment`, {
      assessment: 'Nắm được kiến thức nền, còn yếu hình học và tốc độ tính toán.',
      plan: '24 buổi, 2 buổi mỗi tuần: hình học trước, sau đó luyện đề.',
    }),
  );
  await trang.ok('POST', `/learning-requests/${req.id}/feedback`, {
    fit: 5,
    comment: 'Cô giảng dễ hiểu, con thích học',
  });
  await linh.ok('POST', `/learning-requests/${req.id}/feedback`, { fit: 4 });
  console.log('✓ Trial taught and assessed; the family rated it a fit');

  // ---- Thầy Dũng's Session: Attendance and summary; An confirms it and rates him (C6).
  await eventually(() =>
    dung.ok('PUT', `/sessions/${dungNow.id}/attendance`, {
      records: [{ studentId: anId, status: 'PRESENT' }],
    }),
  );
  await eventually(() =>
    dung.ok('PUT', `/academic/sessions/${dungNow.id}/note`, {
      topic: 'Khảo sát hàm số bậc ba',
      summary: 'Ôn đạo hàm, xét tính đơn điệu và cực trị; chữa 5 câu trong đề minh họa.',
      homework: 'Làm câu 30–35 đề minh họa',
    }),
  );
  const confirmation = await eventually(async () => {
    const list = await an.ok('GET', `/session-confirmations?studentId=${anId}`);
    const c = list.find((x) => x.sessionId === dungNow.id);
    if (!c) throw new Error('the confirmation is not open yet');
    return c;
  });
  await an.ok('POST', `/session-confirmations/${confirmation.id}/confirm`, {
    rating: { score: 5, comment: 'Thầy giảng kỹ, chữa bài rất dễ hiểu' },
  });
  console.log(`✓ ${A.email} confirmed her Session and rated the Tutor (waiting for Staff)`);

  // ---- Regular enrollment through the request; Staff take the enrollment fee.
  const enrolled = await eventually(() =>
    staff.ok('POST', `/learning-requests/${req.id}/enroll`, { classId: regular.hanh.id }),
  );
  await payEnrollment(staff, enrolled.enrollment.id, 'full');
  console.log(`✓ ${L.email} enrolled in "${CENTRE.hanhClass.name}", fee paid`);

  // ---- The online classroom: link, a material, an assignment handed in and graded.
  const classId = regular.hanh.id;
  await hanh.ok('PUT', `/academic/classes/${classId}/meeting`, {
    meetingUrl: 'https://meet.google.com/abc-defg-hij',
  });
  await eventually(() => linh.ok('GET', `/academic/classes/${classId}?studentId=${linhId}`));
  await hanh.ok('POST', `/academic/classes/${classId}/materials`, {
    title: 'Tổng hợp công thức hình học lớp 9',
    kind: 'LINK',
    url: 'https://example.com/tai-lieu/hinh-hoc-9',
    note: 'Đọc trước buổi học tới',
  });
  const assignment = await hanh.ok('POST', `/academic/classes/${classId}/assignments`, {
    title: 'Bài tập tam giác đồng dạng',
    instructions: 'Làm bài 1–5 trang 42 sách giáo khoa, trình bày đủ lời giải.',
    dueAt: new Date(Date.now() + 3 * DAY).toISOString(),
    allowLate: true,
  });
  await linh.ok('PUT', `/academic/assignments/${assignment.id}/submission`, {
    studentId: linhId,
    text: 'Bài 1: ΔABC ∽ ΔDEF (g.g) vì có hai cặp góc bằng nhau …',
  });
  const detail = await hanh.ok('GET', `/academic/assignments/${assignment.id}`);
  const work = detail.work.find((w) => w.studentId === linhId);
  await hanh.ok('POST', `/academic/submissions/${work.submission.id}/grade`, {
    action: 'GRADE',
    score: 8.5,
    comment: 'Lời giải đúng, cần ghi rõ trường hợp đồng dạng ở bài 4.',
  });
  console.log('✓ Classroom: meeting link, material, assignment handed in and graded 8.5');

  // ---- Linh asks for a day off (more than 24h ahead); her mother approves it.
  const session = await eventually(async () => {
    const list = await linh.ok(
      'GET',
      `/sessions?studentId=${linhId}&classId=${classId}&from=${vnDate()}&to=${vnDate(Date.now() + 15 * DAY)}`,
    );
    const s = list.find(
      (x) => x.status === 'SCHEDULED' && Date.parse(x.startsAt) > Date.now() + 2 * DAY,
    );
    if (!s) throw new Error('no Session of the regular Class yet');
    return s;
  });
  const leave = await linh.ok('POST', '/leave-requests', {
    sessionId: session.id,
    studentId: linhId,
    reason: 'Em đi thi học sinh giỏi cấp quận',
  });
  await trang.ok('POST', `/leave-requests/${leave.id}/approve`, {});
  console.log(`✓ Leave request for ${session.date} sent by ${L.email}, approved by ${T.email}`);
}

// ------------------------------------------------------------------ part 3
/**
 * The centre's listed price list (docs/10 2.1): what families see as "Học phí dự kiến" in the
 * Tutor directory and on the public page. Left as it is when the centre already has one.
 */
const PRICES = [
  ['Toán', 6, 9, 'OFFLINE', 250_000],
  ['Toán', 6, 9, 'ONLINE', 200_000],
  ['Toán', 10, 12, 'OFFLINE', 300_000],
  ['Toán', 10, 12, 'ONLINE', 250_000],
  ['Tiếng Anh', 6, 9, 'OFFLINE', 250_000],
  ['Tiếng Anh', 6, 9, 'ONLINE', 200_000],
  ['Tiếng Anh', 10, 12, 'OFFLINE', 320_000],
  ['Tiếng Anh', 10, 12, 'ONLINE', 260_000],
  ['Ngữ văn', 6, 12, 'OFFLINE', 240_000],
  ['Vật lý', 8, 12, 'OFFLINE', 260_000],
  ['Hóa học', 8, 12, 'OFFLINE', 260_000],
];

async function priceList(admin) {
  const now = await admin.ok('GET', '/price-list?all=true');
  if (now.items.length > 0) {
    console.log('Part 3 already there (the centre has a price list): skipped.');
    return;
  }
  for (const [subject, gradeFrom, gradeTo, mode, amount] of PRICES) {
    await admin.ok('POST', '/price-list', {
      subject,
      gradeFrom,
      gradeTo,
      mode,
      feeType: 'PER_SESSION',
      amount,
      effectiveFrom: vnDate(),
    });
  }
  console.log(`✓ Listed price list: ${PRICES.length} rows (subject × grades × mode)`);
}

// ------------------------------------------------------------------ the up-rank queue
/**
 * docs/11 §6 (S5): Cô Lan is shown as eligible for "Duyệt Up Rank": hired 4 months ago (C → TC
 * needs 3), five approved ratings of 5 stars (one star-only), no violation. The API never
 * backdates a hire nor makes months of ratings, so this one step writes to tutor-service's
 * database through `docker exec <postgres container> psql` (DEMO_PG_CONTAINER, default
 * tms-local-postgres-1; DEMO_TUTOR_DB, default tutor_db). Without Docker it is skipped with a
 * note. Safe to run again: it only backdates a C Tutor hired less than 3 months ago, and only adds
 * ratings while she has fewer than five.
 */
async function upRankStory(admin) {
  const lan = TUTORS.find((t) => t.key === 'lan');
  const account = (await admin.ok('GET', '/users?role=TUTOR')).find((u) => u.email === lan.email);
  if (!account) {
    console.log(`  (up rank: ${lan.email} not found, skipped)`);
    return;
  }
  const id = account.id;
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('unexpected tutor id');
  const sql = `
    UPDATE tutor_profiles
       SET hired_at = now() - interval '4 months', rank_changed_at = now() - interval '4 months'
     WHERE tutor_id = '${id}' AND rank = 'C'
       AND COALESCE(rank_changed_at, hired_at, now()) > now() - interval '3 months';
    INSERT INTO tutor_ratings (rating_id, tutor_id, score, comment, month, approved_at)
    SELECT gen_random_uuid(), '${id}', 5, c.comment, to_char(now() - c.ago, 'YYYY-MM'), now() - c.ago
      FROM (VALUES ('Cô dạy dễ hiểu, con tiến bộ rõ'::text, interval '80 days'),
                   ('Giờ nào cũng đúng giờ, chữa bài kỹ', interval '60 days'),
                   (NULL, interval '45 days'),
                   ('Cô nhiệt tình, hay động viên con', interval '30 days'),
                   ('Phát âm chuẩn, bài tập vừa sức', interval '10 days')) AS c(comment, ago)
     WHERE (SELECT count(*) FROM tutor_ratings WHERE tutor_id = '${id}') < 5;`;
  const container = process.env.DEMO_PG_CONTAINER ?? 'tms-local-postgres-1';
  const db = process.env.DEMO_TUTOR_DB ?? 'tutor_db';
  try {
    execFileSync(
      'docker',
      [
        'exec',
        '-i',
        container,
        'sh',
        '-c',
        `psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d ${db}`,
      ],
      { input: sql, stdio: ['pipe', 'ignore', 'pipe'] },
    );
    console.log(`✓ Up rank: ${lan.email} hired 4 months ago, 5 ratings of 5 stars (eligible)`);
  } catch (err) {
    const why = err instanceof Error ? err.message.split(/\r?\n/)[0] : String(err);
    console.log(
      `  (up rank: could not reach ${container}/${db} with docker exec, skipped: ${why})`,
    );
  }
}

async function main() {
  if (PASSWORD_MODE) pw = passwordSetup();
  try {
    const admin = await reviewer();
    const staff = await staffAccount(admin);
    await firstTutors(admin, staff);
    await centreStory(admin, staff);
    await priceList(admin);
    await upRankStory(admin);
  } finally {
    await retireReviewer();
  }
  console.log(
    PASSWORD_MODE
      ? '\nDone. Accounts: docs/09-huong-dan-demo.md (e-mail + the password above).'
      : '\nDone. Accounts: DEMO-ACCOUNTS.md (Google sign-in on the Auth emulator).',
  );
}

main().catch((err) => {
  console.error(`seed:demo failed: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
