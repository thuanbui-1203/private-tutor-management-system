/**
 * TimGiaSu backend (docs/10) end to end, through the gateway: the public search for guests (price
 * list, catalog, Tutor directory: public fields only, "Học phí dự kiến" from the price list via
 * PriceListChanged), a Student under 18 reading their own Invoices (read only), "Gửi hóa đơn qua
 * email" arriving in Mailpit, and the activity timeline / Tutor home fed by schedule-service's
 * LeaveRequestChanged.
 */
import { randomUUID } from 'node:crypto';
import {
  addDays,
  anonymous,
  eventually,
  hook,
  newClass,
  newStaff,
  newTutor,
  selfRegistered,
  verify,
  vnDate,
  withClaims,
  type Client,
  type Json,
} from './support';

const MAILPIT = process.env.E2E_MAILPIT ?? 'http://127.0.0.1:28025';
const HOUR = 3_600_000;

function bornYearsAgo(age: number) {
  const [y, m, d] = vnDate().split('-').map(Number);
  return addDays(new Date(Date.UTC(y - age, m - 1, d)).toISOString().slice(0, 10), 0);
}

const ok = (r: { status: number; body: Json }, what: string) => {
  if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

/** Nothing personal in a guest's answer: no e-mail address, no phone number, no family data. */
function expectNoPersonalData(body: unknown, secrets: string[]) {
  const json = JSON.stringify(body);
  expect(json).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
  expect(json).not.toMatch(/0\d{9}/);
  for (const key of ['payerContact', 'studentName', 'email', 'phone', 'parents', 'bio', 'gpa']) {
    expect(json).not.toContain(`"${key}"`);
  }
  for (const s of secrets) expect(json).not.toContain(s);
}

describe('End-to-end: TimGiaSu backend (docs/10)', () => {
  let admin: Client;
  let staff: Client;
  let tutor: Client;
  let tutorId: string;
  let classId: string;
  const subject = `Toán ${randomUUID().slice(0, 4)}`;

  beforeAll(async () => {
    admin = (await withClaims('ADMIN')).client;
    staff = (await newStaff(admin)).client;
    tutor = await newTutor({ verified: false });
    // A display name that is not the e-mail, so the guest view can be checked for addresses.
    await verify(tutor, admin, {
      displayName: 'Cô Thu Trang',
      bio: 'Liên hệ riêng 0909123456',
      subjects: [{ subject, gradeFrom: 6, gradeTo: 12, suggestedFee: 999_000 }],
      areas: [{ kind: 'ONLINE' }],
      availability: [{ weekday: 3, startTime: '18:00', endTime: '21:00' }],
    });
    tutorId = ok(await tutor.get('/tutors/me'), 'me').tutorId;
    classId = (await newClass(tutor, 'MONTHLY', 1_200_000)).id;
  });

  test('guests search the price list, the catalog and the directory: public fields only', async () => {
    const price = await admin.post('/price-list', {
      subject,
      gradeFrom: 6,
      gradeTo: 12,
      mode: 'ONLINE',
      feeType: 'PER_SESSION',
      amount: 300_000,
      effectiveFrom: addDays(vnDate(), -1),
    });
    expect(price.status).toBe(201);
    expect((await staff.post('/price-list', { ...price.body, id: undefined })).status).toBe(403);

    const list = await anonymous(`/price-list?subject=${encodeURIComponent(subject)}`);
    expect(list.status).toBe(200);
    expect(list.body.items).toEqual([expect.objectContaining({ amount: 300_000, mode: 'ONLINE' })]);

    const catalog = await anonymous(`/classes/catalog?subject=${encodeURIComponent('toán')}`);
    expect(catalog.status).toBe(200);
    expectNoPersonalData(catalog.body, [tutor.email]);

    // "Học phí dự kiến" reaches tutor-service through PriceListChanged.
    const card = await eventually(async () => {
      const r = await anonymous(`/tutors/directory?ids=${tutorId}&online=true`);
      const item = r.body.items?.[0];
      if (r.status !== 200 || item?.estimatedFeeFrom !== 300_000)
        throw new Error(`directory: ${r.status} ${JSON.stringify(r.body)}`);
      return item;
    });
    expect(card.subjects[0].estimatedFee).toEqual({
      amount: 300_000,
      feeType: 'PER_SESSION',
      mode: 'ONLINE',
    });
    const cheap = await anonymous(`/tutors/directory?ids=${tutorId}&online=true&feeMax=250000`);
    expect(cheap.body.items).toEqual([]);
    // Schedule match with explicit slots: free Wednesday evening.
    const match = await anonymous(
      `/tutors/directory?ids=${tutorId}&slots=3@18:30-20:00,6@08:00-10:00`,
    );
    expect(match.body.items[0].slotMatch).toEqual({ matched: 1, total: 2 });
    const profile = await anonymous(`/tutors/directory/${tutorId}`);
    expect(profile.status).toBe(200);
    for (const body of [card, profile.body, match.body]) {
      expectNoPersonalData(body, [tutor.email, '0909123456', 'Liên hệ riêng', '999000']);
    }
    // Reading only: anything else still needs an account.
    expect((await anonymous('/classes')).status).toBe(401);
    expect((await anonymous('/tutors/directory?slotsOf=mine')).status).toBe(401);
  });

  describe('a Student under 18 and their primary Parent', () => {
    let student: Client;
    let parent: Client;
    let studentId: string;
    let invoiceId: string;

    beforeAll(async () => {
      ({ client: student } = await selfRegistered('STUDENT', {
        fullName: 'Vũ Minh Khang',
        dob: bornYearsAgo(15),
      }));
      studentId = (
        await eventually(async () => ok(await student.get('/students/me'), 'students/me'))
      ).id;
      ({ client: parent } = await selfRegistered('PARENT'));
      ok(await parent.put('/parents/me', { fullName: 'Vũ Thu Hà', phone: '0903334455' }), 'me');
      const code = ok(await student.post('/family/codes', { studentId }), 'code');
      ok(await parent.post('/family/codes/accept', { code: code.code }), 'accept');
      // A Parent who signed up on their own is verified by the centre first (Q1a).
      const parentId = ok(await parent.get('/parents/me'), 'parent').id;
      ok(await staff.post(`/parents/${parentId}/review`, { decision: 'VERIFY' }), 'verify');
      ok(await staff.post(`/classes/${classId}/enrollments`, { studentId }), 'enroll');
      invoiceId = (
        await eventually(async () => {
          const r = await parent.get(`/billing/students/${studentId}/invoices`);
          if (r.status !== 200 || !r.body.length) throw new Error(`invoices: ${r.status}`);
          return r.body[0];
        })
      ).id;
    });

    test('the minor reads their own Invoice and its VietQR, but never pays or sends it', async () => {
      const mine = await student.get(`/billing/students/${studentId}/invoices`);
      expect(mine.status).toBe(200);
      expect(mine.body.map((i: Json) => i.id)).toEqual([invoiceId]);
      expect((await student.get(`/billing/invoices/${invoiceId}`)).status).toBe(200);
      expect((await student.get(`/billing/students/${studentId}/balance`)).status).toBe(200);
      const qr = await student.get(`/billing/invoices/${invoiceId}/qr`);
      expect([200, 503]).toContain(qr.status); // 503 only when no centre account is configured
      const pay = await student.post(`/billing/invoices/${invoiceId}/payments`, {
        amount: 1000,
        method: 'CASH',
      });
      expect(pay.status).toBe(403);
      const mail = await student.post(`/billing/invoices/${invoiceId}/email`);
      expect(mail.status).toBe(403);
      expect(mail.body.code).toBe('PAYER_ONLY');
    });

    test('the Parent e-mails the Invoice: it arrives in Mailpit', async () => {
      // The address is the Payer's as billing knows it now; the link to the Parent reaches billing
      // as StudentUpdated, so under load the first send may still go to the old contact. Up to
      // the 3 sends an hour allows.
      const toParent = async () => {
        const r = await fetch(
          `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${parent.email}`)}`,
        );
        const found = ((await r.json()) as { messages: Json[] }).messages;
        if (!found.length) throw new Error('no e-mail yet');
        return found[0];
      };
      let message: Json = null;
      for (let attempt = 0; attempt < 3 && !message; attempt++) {
        const sent = await parent.post(`/billing/invoices/${invoiceId}/email`);
        expect(sent.status).toBe(200);
        message = await eventually(toParent, 10_000).catch(() => null);
      }
      if (!message) {
        // Say where it went instead, to tell a wrong address from no e-mail at all.
        const all = (await (await fetch(`${MAILPIT}/api/v1/messages?limit=50`)).json()) as Json;
        const sentTo = all.messages
          .filter((m: Json) => String(m.Subject).includes('Vũ Minh Khang'))
          .map((m: Json) => m.To.map((t: Json) => t.Address).join(','));
        throw new Error(`no e-mail to the Parent; e-mails of this Invoice went to: ${sentTo}`);
      }
      expect(message.Subject).toContain('Vũ Minh Khang');
      const full = (await (await fetch(`${MAILPIT}/api/v1/message/${message.ID}`)).json()) as Json;
      expect(full.Text).toContain('Còn phải đóng');
    });

    test('a leave request reaches the timeline (unread) and the Tutor home', async () => {
      const session = await eventually(async () =>
        hook<{ id: string }>('schedule', 'sessions', {
          classId,
          startsAt: new Date(Date.now() + 72 * HOUR).toISOString(),
          minutes: 60,
        }),
      );
      await eventually(async () =>
        ok(
          await student.post('/leave-requests', {
            sessionId: session.id,
            studentId,
            reason: 'Lý do riêng của gia đình',
          }),
          'leave',
        ),
      );
      const timeline = await eventually(async () => {
        const r = ok(await parent.get(`/academic/students/${studentId}/activity`), 'activity');
        if (!r.items.some((i: Json) => i.kind === 'LEAVE')) throw new Error('no leave yet');
        return r;
      });
      expect(timeline.unread).toBeGreaterThan(0);
      expect(JSON.stringify(timeline)).not.toContain('Lý do riêng');
      // The Parent marks everything read; the Student's own state is separate.
      const read = ok(
        await parent.post(`/academic/students/${studentId}/activity/read-all`),
        'read-all',
      );
      expect(read.unread).toBe(0);
      const own = ok(
        await student.get(`/academic/students/${studentId}/activity/unread-count`),
        'count',
      );
      expect(own.unread).toBeGreaterThan(0);
      const badge = ok(
        await parent.get(`/academic/notifications/badge?studentIds=${studentId}`),
        'badge',
      );
      expect(badge.total).toBe(0);

      const home = await eventually(async () => {
        const h = ok(await tutor.get('/academic/tutor/home'), 'home');
        if (!h.leaveRequests.items.some((l: Json) => l.studentId === studentId))
          throw new Error('not on the home yet');
        return h;
      });
      expect(home.classes.map((c: Json) => c.classId)).toContain(classId);
      expect(JSON.stringify(home)).not.toContain('Lý do riêng');
      const pay = ok(
        await tutor.get(`/billing/payroll/work/summary?period=${vnDate().slice(0, 7)}`),
        'pay',
      );
      expect(pay).toMatchObject({ period: vnDate().slice(0, 7) });
      // The calendar has the Session for the family.
      await eventually(async () => {
        const cal = ok(
          await parent.get(
            `/academic/calendar?from=${vnDate()}&to=${addDays(vnDate(), 6)}&studentId=${studentId}`,
          ),
          'calendar',
        );
        if (!cal.events.some((e: Json) => e.id === session.id)) throw new Error('not yet');
      });
    });
  });
});
