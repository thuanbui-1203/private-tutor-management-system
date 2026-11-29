// `pnpm seed:demo`: sample accounts and data for demoing the app, created the way real users
// would create them, through the API gateway. Two parts:
//
// 1. The first Tutors and their families (#23): Tutor = Google sign-in → POST /auth/register,
//    Student / Parent = the Tutor creates the Student (no e-mail) → invites → the invitee accepts,
//    then Classes, weekly Schedules, Enrollments; the centre's Staff record the Payments.
// 2. The centre model (docs/08, P7): a Staff account (Giáo vụ) granted by an Admin, verified Tutors
//    and one waiting for a review, a Student who signed up on their own and is linked to her Parent
//    by a family code, a learning request taken from the form through matching, a free trial and
//    the Tutor's assessment to the regular enrollment, the online classroom (link, material, an
//    assignment handed in and graded), a leave request the Parent approves, and an adult Student's
//    Session taught, summarised and confirmed with a rating of the Tutor.
//
// The trial and the confirmed Session must have started before the Tutors record them, and the API
// only schedules the future: the seed books them a minute or two ahead and waits for that moment.
//
// The stack must be up with NODE_ENV not "production" (the invitation link is returned only then).
// Only with the Auth emulator (`pnpm emulators`): the demo addresses are not real Google accounts.
// Env: DEMO_GATEWAY (default http://localhost:8080/api),
//      FIREBASE_AUTH_EMULATOR_HOST (default 127.0.0.1:9099).
//
// Re-running is safe: a part whose first account already exists (in Identity) is skipped. A run
// that stopped half-way leaves its part half-made; empty the stack to seed it again.
import { randomUUID } from 'node:crypto';

const GATEWAY = process.env.DEMO_GATEWAY ?? 'http://localhost:8080/api';
const EMULATOR = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099';
const IDENTITY_TOOLKIT = `http://${EMULATOR}/identitytoolkit.googleapis.com/v1`;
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

// `login`: activate an account for the Student itself (needs `email`) and/or each Parent.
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
/** Google sign-in, as the app does it with the emulator. */
const signIn = async (email) => {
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

/** A Tutor's profile, a credential and submission; the Admin verifies it unless `review` is false. */
async function newTutor(t, admin, review = true) {
  const api = await register(t.email, 'TUTOR');
  await api.ok('PUT', '/tutors/me', {
    kind: 'GRADUATE',
    displayName: t.name,
    school: 'Đại học Sư phạm Hà Nội',
    schoolCountry: 'VN',
    subjects: t.subjects,
    areas: [{ kind: 'LOCAL', provinceCode: 1, wardCode: null }, { kind: 'ONLINE' }],
    availability: t.availability,
  });
  const pdf = Buffer.from('%PDF-1.4\nBang tot nghiep (du lieu demo)\n%%EOF\n').toString('base64');
  await api.ok('POST', '/tutors/me/credentials', {
    kind: 'DEGREE',
    title: 'Cử nhân Sư phạm',
    issuer: 'Đại học Sư phạm Hà Nội',
    country: 'VN',
    file: { name: 'bang-demo.pdf', contentBase64: pdf },
  });
  const p = await api.ok('POST', '/tutors/me/submit');
  if (review) {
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
 * An Admin for the review: an emulator account given the claims directly (no users row; the
 * gateway and the services only read the claims). Only possible with the emulator.
 */
async function reviewer() {
  const email = 'reviewer@tms.demo';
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

/**
 * The centre's Staff member (docs/08 C2), the way it really happens: the person signs up (as a
 * Parent: nobody can choose STAFF), then an Admin grants the role. Kept when it is there already.
 */
async function staffAccount(admin) {
  let api = await signIn(STAFF_EMAIL);
  if (roleOf(api) === 'STAFF') return api;
  // Identity gives a known address its role back on a new emulator account (signInAgain).
  if (!roleOf(api)) api = await register(STAFF_EMAIL, 'PARENT');
  if (roleOf(api) === 'STAFF') return api;
  const me = await api.ok('GET', '/users/me');
  await admin.ok('PATCH', `/users/${me.id}`, { role: 'STAFF' });
  // The grant revoked the old tokens; revocation is compared in whole seconds.
  await sleep(1100);
  console.log(`✓ Staff ${STAFF_EMAIL} (Giáo vụ)`);
  return signIn(STAFF_EMAIL);
}

async function inviteAndAccept(tutor, email, fullName, role) {
  const inv = await tutor.ok('POST', '/auth/invitations', { email, fullName, role });
  const token = inv.acceptUrl?.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error(`no invitation link for ${email} (is NODE_ENV=production?)`);
  await (await signIn(email)).ok('POST', `/auth/invitations/${token}/accept`, {});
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
 * address: the databases kept their data while the emulator started empty (no `--import`). Then
 * the account is signed up again so it gets its role back, and the part is left as it is.
 */
async function seeded(email, admin) {
  if (roleOf(await signIn(email))) return true;
  const users = await admin.ok('GET', '/users');
  if (!users.some((u) => u.email === email)) return false;
  await register(email, 'TUTOR');
  return true;
}

// ------------------------------------------------------------------ part 1
async function firstTutors(admin, staff) {
  if (await seeded(TUTORS[0].email, admin)) {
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
      const cls = await api.ok('POST', '/classes', { ...body, chargeAbsent: true });
      classes[key] = { ...cls, ...c, api };
      await weekly(api, cls.id, slots);
      console.log(`  ✓ Class "${c.name}" + ${slots.length} weekly schedule(s)`);
    }
  }

  const parents = {}; // key → { parentId }
  for (const s of STUDENTS) {
    const api = tutors[s.tutor];
    const parentLinks = [];
    if (s.parent && parents[s.parent.key]) {
      parentLinks.push({ parentId: parents[s.parent.key].parentId, isPrimary: true });
    } else if (s.parent) {
      const { fullName, phone, email } = s.parent;
      parentLinks.push({ fullName, phone, email, isPrimary: true });
    }
    const student = await api.ok('POST', '/students', {
      fullName: s.fullName,
      dob: s.dob,
      grade: s.grade,
      school: s.school,
      ...(s.email && { email: s.email }),
      ...(s.payer && { payer: s.payer }),
      parents: parentLinks,
      invite: false,
    });
    console.log(`✓ Student ${s.fullName}`);

    if (s.parent && !parents[s.parent.key]) {
      const detail = await api.ok('GET', `/students/${student.id}`);
      const parent = (detail.parents ?? []).find((p) => p.email === s.parent.email);
      parents[s.parent.key] = { parentId: parent.id };
      await inviteAndAccept(api, s.parent.email, s.parent.fullName, 'PARENT');
      console.log(`  ✓ Parent account ${s.parent.email}`);
    }
    if (s.email) {
      await inviteAndAccept(api, s.email, s.fullName, 'STUDENT');
      console.log(`  ✓ Student account ${s.email}`);
    }

    for (const [classKey, pay] of s.classes) {
      const cls = classes[classKey];
      const enr = await eventually(() =>
        api.ok('POST', `/classes/${cls.id}/enrollments`, { studentId: student.id }),
      );
      let note = enr.status;
      if (cls.feeType === 'MONTHLY' && pay) {
        const amount = await payEnrollment(staff, enr.id, pay);
        note += ` → paid ${pay} (${amount.toLocaleString('vi-VN')} ₫)`;
      }
      console.log(`  ✓ Enrolled in "${cls.name}": ${note}`);
    }
  }
}

// ------------------------------------------------------------------ part 2
async function centreStory(admin, staff) {
  if (await seeded(CENTRE.hanh.email, admin)) {
    console.log(`Part 2 already there (${CENTRE.hanh.email} is known): skipped.`);
    return;
  }
  // ---- Tutors: two verified for matching, one waiting for a review.
  const hanh = await newTutor(CENTRE.hanh, admin);
  const dung = await newTutor(CENTRE.dung, admin);
  await newTutor(CENTRE.ngoc, admin, false);
  console.log(
    `✓ Tutors ${CENTRE.hanh.email}, ${CENTRE.dung.email} (verified), ${CENTRE.ngoc.email} (waiting for a review)`,
  );

  // ---- Staff open each verified Tutor's regular Class; the Admin sets the pay (P0).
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
    await eventually(() =>
      admin.ok('PUT', `/billing/payroll/rates/${cls.id}`, {
        amount: key === 'hanh' ? 220_000 : 200_000,
      }),
    );
    regular[key] = cls;
    console.log(`  ✓ Class "${spec.name}" of ${tutor.email}, weekly schedule, pay rate`);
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
  await admin.ok('PUT', `/learning-requests/${req.id}/matches/${matchHanh.id}/pay-rate`, {
    payRate: 180_000,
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

async function main() {
  const admin = await reviewer();
  const staff = await staffAccount(admin);
  await firstTutors(admin, staff);
  await centreStory(admin, staff);
  console.log('\nDone. Accounts: DEMO-ACCOUNTS.md (Google sign-in on the Auth emulator).');
}

main().catch((err) => {
  console.error(`seed:demo failed: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
