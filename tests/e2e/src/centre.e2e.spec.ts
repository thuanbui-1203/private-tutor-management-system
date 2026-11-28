/**
 * P1 of the centre model (docs/08 C9, §6): a Student belongs to the centre, not to one Tutor.
 * Staff add a Student and put them in two Tutors' Classes; each Tutor then sees them (derived
 * from StudentEnrolled), each sees only their own Class, Sessions and the Invoice that carries
 * their line; a Tutor who does not teach them sees nothing, anywhere.
 */
import { randomUUID } from 'node:crypto';
import { eventually, hook, newClass, newStaff, newTutor, withClaims, type Client } from './support';

describe('End-to-end: centre Students taught by several Tutors (docs/08 P1)', () => {
  test('Staff enroll one Student with two Tutors; a third Tutor never sees them', async () => {
    const { client: admin } = await withClaims('ADMIN');
    const { client: staff } = await newStaff(admin);
    const math = await newTutor();
    const english = await newTutor();
    const stranger = await newTutor();

    const created = await staff.post('/students', {
      fullName: 'Vũ Thảo',
      dob: '2012-09-10',
      invite: false,
      parents: [
        {
          fullName: 'Vũ Hằng',
          phone: '0905556677',
          email: `hang.${randomUUID().slice(0, 6)}@e2e.test`,
          isPrimary: true,
        },
      ],
    });
    expect(created.status).toBe(201);
    const studentId = created.body.id as string;
    for (const t of [math, english, stranger]) {
      expect((await t.get(`/students/${studentId}`)).status).toBe(404);
    }

    // Staff put the Student in a Class of each Tutor (the Tutors could not: not theirs yet).
    const mathClass = await newClass(math, 'PER_SESSION', 200_000);
    const englishClass = await newClass(english, 'PER_SESSION', 150_000);
    const refused = await math.post(`/classes/${mathClass.id}/enrollments`, { studentId });
    expect(refused.status).toBe(422);
    for (const cls of [mathClass, englishClass]) {
      await eventually(async () => {
        const r = await staff.post(`/classes/${cls.id}/enrollments`, { studentId });
        if (r.status !== 201) throw new Error(`enroll: ${r.status} ${JSON.stringify(r.body)}`);
      });
    }

    // Each Tutor now sees the Student (StudentEnrolled → student-service), the stranger does not.
    for (const t of [math, english]) {
      await eventually(async () =>
        expect((await t.get(`/students/${studentId}`)).status).toBe(200),
      );
      const list = await t.get('/students');
      expect(list.body.items.map((s: { id: string }) => s.id)).toContain(studentId);
    }
    expect((await stranger.get(`/students/${studentId}`)).status).toBe(404);
    expect(
      (await stranger.get('/students')).body.items.map((s: { id: string }) => s.id),
    ).not.toContain(studentId);

    // Classes: each Tutor sees only their own Class of this Student; Staff see both.
    const classIds = async (c: Client) =>
      ((await c.get(`/students/${studentId}/classes`)).body as { class: { id: string } }[])
        .map((e) => e.class.id)
        .sort();
    expect(await classIds(math)).toEqual([mathClass.id]);
    expect(await classIds(english)).toEqual([englishClass.id]);
    expect(await classIds(staff)).toEqual([mathClass.id, englishClass.id].sort());
    expect((await stranger.get(`/students/${studentId}/classes`)).status).toBe(404);

    // One Session each, attended: one Monthly invoice with a line per Tutor.
    for (const [tutor, cls] of [
      [math, mathClass],
      [english, englishClass],
    ] as const) {
      const session = await eventually(async () =>
        hook<{ id: string }>('schedule', 'sessions', {
          classId: cls.id,
          startsAt: new Date(Date.now() - 10 * 60_000).toISOString(),
        }),
      );
      await eventually(async () => {
        const r = await tutor.put(`/sessions/${session.id}/attendance`, {
          records: [{ studentId, status: 'PRESENT' }],
        });
        if (r.status !== 200) throw new Error(`attendance: ${r.status} ${JSON.stringify(r.body)}`);
      });
    }
    const invoice = await eventually(async () => {
      const list = await staff.get(`/billing/invoices?studentId=${studentId}&kind=MONTHLY`);
      const inv = (list.body as { id: string; total: number }[])[0];
      if (!inv || inv.total !== 350_000) throw new Error('both lines not billed yet');
      return inv;
    });
    for (const t of [math, english]) {
      expect((await t.get(`/billing/invoices/${invoice.id}`)).status).toBe(200);
    }
    expect((await stranger.get(`/billing/invoices/${invoice.id}`)).status).toBe(404);
    expect((await stranger.get(`/billing/invoices?studentId=${studentId}`)).body).toEqual([]);
    expect((await stranger.get(`/students/${studentId}/attendance`)).status).toBe(404);
  });
});
