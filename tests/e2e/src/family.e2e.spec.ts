/**
 * P2 of the centre model (docs/08 §3.1, §6): a Student signs up on their own, links a Parent with
 * a family link code and is enrolled in a paid Class; a 17-year-old with no linked Parent is
 * refused (422 GUARDIAN_REQUIRED), an adult pays for themselves.
 */
import {
  addDays,
  eventually,
  newClass,
  newStaff,
  newTutor,
  selfRegistered,
  vnDate,
  withClaims,
  type Client,
} from './support';

/** The date of birth of someone who turns `age` today (Vietnam date). */
function bornYearsAgo(age: number, extraDays = 0) {
  const [y, m, d] = vnDate().split('-').map(Number);
  const date = new Date(Date.UTC(y - age, m - 1, d)).toISOString().slice(0, 10);
  return addDays(date, extraDays);
}

/** The Student record appears once UserRegistered reaches student-service. */
const ownRecord = (student: Client) =>
  eventually(async () => {
    const r = await student.get('/students/me');
    if (r.status !== 200) throw new Error(`students/me: ${r.status}`);
    return r.body as { id: string; payer?: string; guardianRequired: boolean };
  });

describe('End-to-end: family accounts (docs/08 P2)', () => {
  let staff: Client;
  let classId: string;

  beforeAll(async () => {
    const { client: admin } = await withClaims('ADMIN');
    staff = (await newStaff(admin)).client;
    const tutor = await newTutor();
    classId = (await newClass(tutor, 'MONTHLY', 1_200_000)).id;
  });

  const enroll = (studentId: string) =>
    staff.post(`/classes/${classId}/enrollments`, { studentId });

  test('a Student signs up, links a Parent with a code, then is enrolled in a paid Class', async () => {
    const { client: student } = await selfRegistered('STUDENT', {
      fullName: 'Lê Minh Châu',
      dob: bornYearsAgo(15),
    });
    const me = await ownRecord(student);
    // A minor does not pay: the fees (and who pays) are not shown to them (BR-ST-05).
    expect(me).toMatchObject({ guardianRequired: true, hasAccount: true });
    expect(me).not.toHaveProperty('payer');

    // Under 18 with no Parent yet: no paid Class (the Tutor's verification may still be on its way).
    const refused = await eventually(async () => {
      const r = await enroll(me.id);
      if (r.status !== 422 || r.body.code !== 'GUARDIAN_REQUIRED')
        throw new Error(`enroll: ${r.status} ${JSON.stringify(r.body)}`);
      return r;
    });
    expect(refused.body.code).toBe('GUARDIAN_REQUIRED');

    // The Student invites a guardian with a 6-digit code.
    const made = await student.post('/family/codes', { studentId: me.id });
    expect(made.status).toBe(201);
    expect(made.body.code).toMatch(/^\d{6}$/);

    // The Parent signs up on their own, gives their contact, then confirms with the code.
    const { client: parent } = await selfRegistered('PARENT');
    const early = await parent.post('/family/codes/accept', { code: made.body.code });
    expect(early.status).toBe(422);
    expect(early.body.code).toBe('PARENT_PROFILE_REQUIRED');
    expect(
      (await parent.put('/parents/me', { fullName: 'Lê Thu Hà', phone: '0903334455' })).status,
    ).toBe(200);
    const wrong = made.body.code === '000000' ? '000001' : '000000';
    const miss = await parent.post('/family/codes/accept', {
      code: wrong,
      linkId: made.body.linkId,
    });
    expect(miss.body).toMatchObject({ code: 'FAMILY_CODE_INVALID', attemptsLeft: 4 });
    const seen = await parent.post('/family/codes/inspect', { code: made.body.code });
    expect(seen.body).toMatchObject({ studentName: 'Lê Minh Châu' });
    const linked = await parent.post('/family/codes/accept', { code: made.body.code });
    expect(linked.status).toBe(200);
    expect(linked.body).toMatchObject({
      id: me.id,
      payer: 'PRIMARY_PARENT',
      guardianRequired: false,
    });
    // Single use.
    expect((await parent.post('/family/codes/accept', { code: made.body.code })).status).toBe(422);

    // The Parent signed up on their own: the centre verifies them before the first paid
    // enrollment (docs/hoc-sinh-phu-huynh.md G1, Q1a), so a Student's second account cannot pay.
    const unverified = await enroll(me.id);
    expect(unverified.status).toBe(422);
    expect(unverified.body.code).toBe('PARENT_NOT_VERIFIED');
    const parentId = (await parent.get('/parents/me')).body.id as string;
    expect((await staff.post(`/parents/${parentId}/review`, { decision: 'VERIFY' })).status).toBe(
      200,
    );

    // Now the enrollment goes through; the Parent is the Payer and sees the enrollment invoice.
    const enrolled = await enroll(me.id);
    expect(enrolled.status).toBe(201);
    expect(enrolled.body.status).toBe('AWAITING_PAYMENT');
    const children = await parent.get('/parents/me/children');
    expect(children.body.map((c: { id: string }) => c.id)).toEqual([me.id]);
    await eventually(async () => {
      const r = await parent.get(`/billing/students/${me.id}/invoices`);
      if (r.status !== 200 || !(r.body as unknown[]).length)
        throw new Error(`invoices: ${r.status} ${JSON.stringify(r.body)}`);
    });

    // The learner profile and a placement survey, filled in by the Student.
    const profile = await student.put(`/students/${me.id}/learning-profile`, {
      grade: 10,
      programme: 'MOET',
      subjectLevels: [{ subject: 'Toán', level: 'AVERAGE' }],
      mode: 'ONLINE',
      freeSlots: [{ weekday: 3, start: '19:00', end: '21:00' }],
    });
    expect(profile.status).toBe(200);
    const survey = await student.post(`/students/${me.id}/placement-surveys`, {
      subject: 'Toán',
      selfLevel: 3,
      weakAreas: 'Hình học không gian',
    });
    expect(survey.status).toBe(201);
    expect((await parent.get(`/students/${me.id}/placement-surveys`)).body).toHaveLength(1);
  });

  test('a 17-year-old with no linked Parent is refused with 422; at 18 they pay themselves', async () => {
    const { client: minor } = await selfRegistered('STUDENT', {
      fullName: 'Trần Gia Huy',
      dob: bornYearsAgo(18, 1), // turns 18 tomorrow: still 17 today
    });
    const seventeen = await ownRecord(minor);
    const refused = await eventually(async () => {
      const r = await enroll(seventeen.id);
      if (r.status !== 422 || r.body.code !== 'GUARDIAN_REQUIRED')
        throw new Error(`enroll: ${r.status} ${JSON.stringify(r.body)}`);
      return r;
    });
    expect(refused.status).toBe(422);

    const { client: adult } = await selfRegistered('STUDENT', {
      fullName: 'Phạm An Nhiên',
      dob: bornYearsAgo(18),
    });
    const eighteen = await ownRecord(adult);
    expect(eighteen).toMatchObject({ payer: 'SELF', guardianRequired: false });
    const ok = await enroll(eighteen.id);
    expect(ok.status).toBe(201);
  });

  test('a Parent adds a child; the child takes the profile with the code', async () => {
    const { client: parent } = await selfRegistered('PARENT');
    await parent.put('/parents/me', { fullName: 'Ngô Hạnh', phone: '0907778899' });
    const child = await parent.post('/parents/me/children', {
      fullName: 'Ngô Bảo',
      dob: bornYearsAgo(12),
    });
    expect(child.status).toBe(201);
    expect(child.body).toMatchObject({ hasAccount: false, guardianRequired: false });
    const code = await parent.post('/family/codes', { studentId: child.body.id });
    expect(code.body.direction).toBe('PARENT_INVITES_CHILD');

    // The child signs up without a profile of their own, then enters the code.
    const { client: kid } = await selfRegistered('STUDENT');
    expect((await kid.get('/students/me')).status).toBe(404);
    const joined = await kid.post('/family/codes/accept', {
      code: code.body.code,
      linkId: code.body.linkId,
    });
    expect(joined.status).toBe(200);
    expect((await kid.get('/students/me')).body.id).toBe(child.body.id);
    // A minor with a primary Parent from the start: a paid Class is fine.
    expect((await enroll(child.body.id)).status).toBe(201);
  });
});
