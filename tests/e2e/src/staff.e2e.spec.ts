/**
 * P0 of the centre model (docs/08 C2, §6): Staff (Giáo vụ) run the centre's daily work through
 * the real gateway, and get 403 on payroll, bank account numbers, the audit trail, revenue and
 * role management. The Admin keeps every one of those (docs/02 role matrix).
 */
import { randomUUID } from 'node:crypto';
import {
  addDays,
  eventually,
  newStaff,
  newTutor,
  vnDate,
  vnPeriod,
  verify,
  withClaims,
  type Client,
} from './support';

const idOf = async (c: Client) => (await c.get('/users/me')).body.id as string;

describe('End-to-end: Staff (Giáo vụ) role, docs/08 P0', () => {
  test('1. Staff do centre operations for any Tutor: review, Students, Classes, Sessions, Attendance, Invoices, Payments', async () => {
    const { client: admin } = await withClaims('ADMIN');
    const { client: staff, userId: staffId } = await newStaff(admin);
    expect((await staff.get('/users/me')).body).toMatchObject({ id: staffId, role: 'STAFF' });

    // Recruitment and the hire are the Admin's (docs/11 §4); Staff read the profile.
    const tutor = await newTutor({ verified: false });
    await verify(tutor);
    const tutorId = await idOf(tutor);
    expect((await staff.get(`/tutors/${tutorId}`)).body.status).toBe('VERIFIED');

    // Users: read only.
    const users = await staff.get('/users?role=TUTOR');
    expect(users.status).toBe(200);
    expect(users.body.map((u: { id: string }) => u.id)).toContain(tutorId);

    // A Student belongs to the centre (docs/08 C9); a Class to the Tutor Staff name (Staff never teach).
    const student = await staff.post('/students', {
      fullName: 'Phạm Minh',
      dob: '2011-02-03',
      invite: false,
      parents: [
        {
          fullName: 'Phạm Hoa',
          phone: '0907654321',
          email: `hoa.${randomUUID().slice(0, 6)}@e2e.test`,
          isPrimary: true,
        },
      ],
    });
    expect(student.status).toBe(201);
    expect(student.body).not.toHaveProperty('tutorId');
    // Not enrolled anywhere yet: no Tutor sees the centre's Student (docs/08 P1).
    expect((await tutor.get(`/students/${student.body.id}`)).status).toBe(404);
    const classBody = {
      name: `Giáo vụ ${randomUUID().slice(0, 4)}`,
      subject: 'Toán',
      type: 'GROUP',
      maxStudents: 6,
      feeType: 'MONTHLY',
      feeAmount: 1_000_000,
      chargeAbsent: true,
    };
    expect((await staff.post('/classes', classBody)).status).toBe(400); // no tutorId
    const cls = await staff.post('/classes', { ...classBody, tutorId });
    expect(cls.status).toBe(201);
    expect(cls.body.tutorId).toBe(tutorId);
    expect((await staff.get('/students')).status).toBe(200);
    expect((await staff.get(`/students/${student.body.id}`)).status).toBe(200);
    expect((await staff.get('/classes')).body.map((c: { id: string }) => c.id)).toContain(
      cls.body.id,
    );

    // A Session (once the Class reached schedule-service) and its Attendance sheet.
    const session = await eventually(async () => {
      const r = await staff.post('/sessions', {
        classId: cls.body.id,
        date: addDays(vnDate(), 3),
        startTime: '15:00',
        endTime: '16:30',
      });
      if (r.status !== 201) throw new Error(`session: ${r.status} ${JSON.stringify(r.body)}`);
      return r.body as { id: string };
    });
    const sessions = await staff.get(`/sessions?from=${vnDate()}&to=${addDays(vnDate(), 7)}`);
    expect(sessions.status).toBe(200);
    expect(sessions.body.map((s: { id: string }) => s.id)).toContain(session.id);

    // Enrollment → Enrollment invoice → Staff record the payment.
    const enrolled = await eventually(async () => {
      const r = await staff.post(`/classes/${cls.body.id}/enrollments`, {
        studentId: student.body.id,
      });
      if (r.status !== 201) throw new Error(`enroll: ${r.status} ${JSON.stringify(r.body)}`);
      return r.body as { id: string; status: string };
    });
    expect(enrolled.status).toBe('AWAITING_PAYMENT');
    // StudentEnrolled → student-service: now the class's Tutor teaches them and sees them.
    await eventually(async () =>
      expect((await tutor.get(`/students/${student.body.id}`)).status).toBe(200),
    );
    await eventually(async () => {
      const sheet = await staff.get(`/sessions/${session.id}/attendance`);
      expect(sheet.status).toBe(200);
      expect(sheet.body.students.map((s: { studentId: string }) => s.studentId)).toContain(
        student.body.id,
      );
    });
    expect((await staff.get(`/students/${student.body.id}/attendance`)).status).toBe(200);
    const invoice = await eventually(async () => {
      const r = await staff.get(`/billing/enrollments/${enrolled.id}/invoice`);
      if (r.status !== 200) throw new Error(`invoice: ${r.status}`);
      return r.body as { id: string; total: number };
    });
    expect((await staff.get('/billing/invoices')).status).toBe(200);
    // The VietQR names the centre's account, never a Tutor's (docs/08 C10): Staff may show it.
    const qr = await staff.get(`/billing/invoices/${invoice.id}/qr`);
    expect([200, 503]).toContain(qr.status); // 503 when the stack has no centre account
    const paid = await staff.post(`/billing/invoices/${invoice.id}/payments`, {
      amount: invoice.total,
      method: 'CASH',
    });
    expect(paid.status).toBe(201);
    expect(paid.body.invoiceStatus).toBe('PAID');
  });

  test('2. Staff get 403 on payroll, bank account numbers, audit, revenue and role management; the Admin does not', async () => {
    const { client: admin } = await withClaims('ADMIN');
    const { client: staff, userId: staffId } = await newStaff(admin);
    const tutor = await newTutor({ verified: false });
    const tutorId = await idOf(tutor);
    const period = vnPeriod();

    const forbidden: [string, string, unknown?][] = [
      ['GET', `/billing/payroll/classes?period=${period}`],
      ['GET', '/billing/payroll/work'],
      ['GET', '/billing/payroll/payouts'],
      ['GET', `/billing/payroll/preview?period=${period}`],
      ['GET', '/billing/payroll/runs'],
      ['POST', '/billing/payroll/runs', { period }],
      ['GET', '/billing/bank-accounts'],
      ['GET', '/billing/bank-account'],
      ['GET', `/billing/reports/revenue?from=${period}&to=${period}`],
      ['GET', '/audit/access'],
      ['GET', '/audit/changes?correlationId=' + randomUUID()],
      ['PATCH', `/users/${tutorId}`, { role: 'STAFF' }],
      ['PATCH', `/users/${tutorId}`, { status: 'DISABLED' }],
      ['PATCH', `/users/${staffId}`, { role: 'ADMIN' }],
      ['DELETE', `/students/${randomUUID()}`],
      ['GET', '/tutors/me'],
    ];
    for (const [method, path, body] of forbidden) {
      const r = await staff.request(method, path, body);
      expect(`${method} ${path} → ${r.status}`).toBe(`${method} ${path} → 403`);
    }

    // The Admin is unchanged.
    for (const path of [
      `/billing/payroll/classes?period=${period}`,
      '/billing/payroll/runs',
      `/billing/payroll/preview?period=${period}`,
      '/billing/bank-accounts',
      `/billing/reports/revenue?from=${period}&to=${period}`,
      '/audit/access',
      '/users',
    ]) {
      const r = await admin.get(path);
      expect(`GET ${path} → ${r.status}`).toBe(`GET ${path} → 200`);
    }

    // Only the Admin revokes Staff; afterwards the old role's limits apply again.
    expect((await admin.patch(`/users/${staffId}`, { role: 'PARENT' })).body.role).toBe('PARENT');
    await new Promise((r) => setTimeout(r, 1100));
    await staff.refresh();
    expect((await staff.get('/users?role=TUTOR')).status).toBe(403);
    expect((await staff.get('/billing/invoices')).status).toBe(403);
  });
});
