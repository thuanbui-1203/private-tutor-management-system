/**
 * P4 of the centre model (docs/08 §4.2, C3, §6): scenario 2 end to end. A Parent fills in the
 * request form (with a placement survey), Staff take it and propose two Tutors, the Parent picks
 * one, Staff schedule a free trial (a TRIAL Class, at most 2 Sessions), the Tutor teaches it and
 * assesses the Student, the family rates the fit, Staff switch Tutor on the same request, the
 * second trial goes well and Staff enroll the Student in the Tutor's regular Class.
 *
 * Checked on the way: Staff cannot set a Tutor's pay (P0), an Admin does before the trial; the
 * trial produces no invoice and the Tutor's work item is the match's full rate; a proposed Tutor
 * never sees the family's contact details, and loses the request once not chosen; the regular enrollment
 * goes through the usual flow (Monthly Class → enrollment invoice).
 */
import { randomUUID } from 'node:crypto';
import {
  addDays,
  eventually,
  hook,
  newStaff,
  newTutor,
  selfRegistered,
  verify,
  vnDate,
  vnPeriod,
  withClaims,
  type Client,
  type Json,
  userIdOf,
} from './support';

function bornYearsAgo(age: number) {
  const [y, m, d] = vnDate().split('-').map(Number);
  return new Date(Date.UTC(y - age, m - 1, d)).toISOString().slice(0, 10);
}

const ok = <T = Json>(r: { status: number; body: T }, what: string, status = 200) => {
  if (r.status !== status) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

describe('End-to-end: learning request, matching, free trial, switch of Tutor (docs/08 P4)', () => {
  /** Unique to this run, so other suites' Tutors and requests never match. */
  const subject = `Hình học ${randomUUID().slice(0, 6)}`;
  const parentPhone = '0907778899';
  let admin: Client;
  let staff: Client;
  let tutorA: Client;
  let tutorB: Client;
  let tutorAId: string;
  let tutorBId: string;
  let student: Client;
  let parent: Client;
  let studentId: string;
  let requestId: string;

  beforeAll(async () => {
    admin = (await withClaims('ADMIN')).client;
    staff = (await newStaff(admin)).client;
    tutorA = await newTutor({ verified: false });
    tutorB = await newTutor({ verified: false });
    for (const [t, name] of [
      [tutorA, 'Cô An Học Thử'],
      [tutorB, 'Thầy Bình Học Thử'],
    ] as const) {
      await verify(t, admin, {
        displayName: name,
        subjects: [{ subject, gradeFrom: 6, gradeTo: 9 }],
        areas: [{ kind: 'ONLINE' }],
      });
    }
    tutorAId = ok(await tutorA.get('/tutors/me'), 'me').tutorId;
    tutorBId = ok(await tutorB.get('/tutors/me'), 'me').tutorId;

    // A 14-year-old who signed up on their own, linked to their primary Parent by code.
    const self = await selfRegistered('STUDENT', {
      fullName: 'Đỗ Khánh Linh',
      dob: bornYearsAgo(14),
    });
    student = self.client;
    studentId = (await eventually(async () => ok(await student.get('/students/me'), 'students/me')))
      .id;
    const code = ok(await student.post('/family/codes', { studentId }), 'code', 201).code;
    parent = (await selfRegistered('PARENT')).client;
    ok(await parent.put('/parents/me', { fullName: 'Đỗ Thu Trang', phone: parentPhone }), 'me');
    ok(await parent.post('/family/codes/accept', { code }), 'accept');
    // A Parent who signed up on their own is verified by the centre first (Q1a).
    const parentId = ok(await parent.get('/parents/me'), 'parent').id;
    ok(await staff.post(`/parents/${parentId}/review`, { decision: 'VERIFY' }), 'verify');
  });

  /** The free trial of the request's chosen Tutor: 1 future Session by API, 1 under way now. */
  async function trialWith(tutor: Client, tutorId: string) {
    const r = ok(await staff.post(`/learning-requests/${requestId}/trial`), 'trial');
    expect(r.status).toBe('TRIAL_SCHEDULED');
    const match = r.matches.find((m: Json) => m.tutorId === tutorId && m.status === 'CHOSEN');
    const trialClassId = match.trialClassId as string;
    expect(match.trialClass.name).toContain('Học thử');
    // Staff plan the trial Sessions (schedule-service allows at most 2).
    const later = await eventually(async () =>
      ok(
        await staff.post('/sessions', {
          classId: trialClassId,
          date: addDays(vnDate(), 3),
          startTime: '19:00',
          endTime: '20:30',
        }),
        'trial session',
        201,
      ),
    );
    expect(later.kind).toBe('TRIAL');
    const now = await hook<{ id: string; date: string }>('schedule', 'sessions', {
      classId: trialClassId,
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      minutes: 30,
    });
    const third = await staff.post('/sessions', {
      classId: trialClassId,
      date: addDays(vnDate(), 5),
      startTime: '19:00',
      endTime: '20:30',
    });
    expect(third.status).toBe(422);
    expect(third.body.code).toBe('TRIAL_SESSION_LIMIT');

    // The Tutor teaches it: the Student is on the trial roster without a primary-Parent check.
    await eventually(async () => {
      const sheet = ok(await tutor.get(`/sessions/${now.id}/attendance`), 'sheet');
      expect(sheet.students.map((s: Json) => s.studentId)).toEqual([studentId]);
      ok(
        await tutor.put(`/sessions/${now.id}/attendance`, {
          records: [{ studentId, status: 'PRESENT' }],
        }),
        'attendance',
      );
    });
    return { trialClassId, laterId: later.id as string, nowId: now.id };
  }

  test('scenario 2 with one switch of Tutor, ending in a regular enrollment', async () => {
    // ---- The family's request form, with a placement survey.
    const made = ok(
      await parent.post('/learning-requests', {
        studentId,
        subject,
        grade: 8,
        goal: 'Vững hình học để thi học kỳ',
        mode: 'ONLINE',
        preferredSlots: [{ weekday: 3, startTime: '19:00', endTime: '20:30' }],
        tutorWishes: `Liên hệ mẹ qua ${parentPhone}`,
        budget: 250_000,
      }),
      'request',
      201,
    );
    requestId = made.id;
    expect(made).toMatchObject({ status: 'SUBMITTED', studentName: 'Đỗ Khánh Linh', subject });
    ok(
      await parent.post(`/students/${studentId}/placement-surveys`, {
        subject,
        selfLevel: 2,
        weakAreas: 'Tam giác đồng dạng',
        learningRequestId: requestId,
      }),
      'survey',
      201,
    );
    // The 14-year-old asks through a proposal, not on their own.
    const minor = await student.post('/learning-requests', { studentId, subject: 'Văn' });
    expect(minor.status).toBe(422);

    // ---- Staff take it and propose two Tutors; pay is the Admin's (P0), never Staff's.
    const queue = ok(await staff.get('/learning-requests?status=SUBMITTED'), 'queue');
    expect(queue.map((r: Json) => r.id)).toContain(requestId);
    expect(ok(await staff.post(`/learning-requests/${requestId}/take`), 'take').status).toBe(
      'MATCHING',
    );
    const staffPay = await staff.post(`/learning-requests/${requestId}/matches`, {
      tutors: [{ tutorId: tutorAId, payRate: 100_000_000 }],
    });
    expect(staffPay.status).toBe(403);
    expect(staffPay.body.code).toBe('PAY_RATE_ADMIN_ONLY');
    const proposed = ok(
      await staff.post(`/learning-requests/${requestId}/matches`, {
        tutors: [{ tutorId: tutorAId, note: 'Kinh nghiệm ôn hình học' }, { tutorId: tutorBId }],
      }),
      'propose',
    );
    expect(proposed.status).toBe('PROPOSED');

    // A proposed Tutor sees the need, never the family's contacts nor the budget.
    const seen = ok(await tutorA.get(`/learning-requests/${requestId}`), 'tutor view');
    expect(seen).toMatchObject({
      studentName: 'Đỗ Khánh Linh',
      grade: 8,
      match: { payRate: null },
    });
    const json = JSON.stringify(ok(await tutorA.get('/learning-requests'), 'tutor list'));
    expect(json).toContain(requestId);
    for (const secret of [parentPhone, parent.email, student.email, '250000'])
      expect(json).not.toContain(secret);
    expect((await (await newTutor()).get(`/learning-requests/${requestId}`)).status).toBe(404);

    // ---- The Parent picks Tutor A (the family never sees the pay).
    const familyView = ok(await parent.get(`/learning-requests/${requestId}`), 'family view');
    expect(JSON.stringify(familyView)).not.toContain('payRate');
    const matchA = familyView.matches.find((m: Json) => m.tutorId === tutorAId);
    ok(
      await parent.post(`/learning-requests/${requestId}/choose`, { matchId: matchA.id }),
      'choose',
    );
    // Tutor B was not chosen: the request is gone from their view.
    expect((await tutorB.get(`/learning-requests/${requestId}`)).status).toBe(404);

    // ---- Only an Admin sets Tutor A's hourly pay (Staff cannot); a trial needs none.
    const payPath = `/learning-requests/${requestId}/matches/${matchA.id}/pay-rate`;
    expect((await staff.put(payPath, { payRate: 100_000_000 })).status).toBe(403);
    ok(await admin.put(payPath, { payRate: 60_000 }), 'admin sets pay');

    // ---- First trial, with Tutor A: free for the family, "Phí học thử" = rank C × hours
    // (50.000 VND / hour × the 30-minute Session, docs/11 §1).
    const first = await trialWith(tutorA, tutorAId);
    await eventually(async () => {
      const work = ok(await tutorA.get(`/billing/payroll/work?period=${vnPeriod()}`), 'work');
      expect(work).toEqual([expect.objectContaining({ sessionId: first.nowId, amount: 25_000 })]);
    });
    expect(ok(await staff.get(`/billing/invoices?studentId=${studentId}`), 'invoices')).toEqual([]);
    const balance = ok(await parent.get(`/billing/students/${studentId}/balance`), 'balance');
    expect(balance.outstanding ?? 0).toBe(0);

    // The Tutor's assessment once class-service knows the Session was taught.
    const assessed = await eventually(async () =>
      ok(
        await tutorA.post(`/learning-requests/${requestId}/assessment`, {
          assessment: 'Chưa vững tam giác đồng dạng, tính toán chậm',
          plan: '16 buổi, 2 buổi mỗi tuần',
        }),
        'assessment',
      ),
    );
    expect(assessed.status).toBe('TRIAL_DONE');
    ok(
      await student.post(`/learning-requests/${requestId}/feedback`, {
        fit: 2,
        comment: 'Cô giảng nhanh quá',
      }),
      'student feedback',
    );
    ok(
      await parent.post(`/learning-requests/${requestId}/feedback`, { fit: 2 }),
      'parent feedback',
    );

    // ---- Not a fit: Staff switch Tutor on the same request; the trial Class closes.
    const switched = ok(
      await staff.post(`/learning-requests/${requestId}/switch-tutor`, {
        reason: 'Học sinh muốn giảng chậm hơn',
      }),
      'switch',
    );
    expect(switched.status).toBe('MATCHING');
    await eventually(async () => {
      const sessions = ok(
        await staff.get(`/sessions?classId=${first.trialClassId}&to=${addDays(vnDate(), 10)}`),
        'sessions',
      );
      expect(sessions.find((s: Json) => s.id === first.laterId).status).toBe('CANCELLED');
    });

    // ---- Second round with Tutor B, proposed by an Admin who sets the pay at once.
    const again = ok(
      await admin.post(`/learning-requests/${requestId}/matches`, {
        tutors: [{ tutorId: tutorBId, payRate: 200_000 }],
      }),
      'propose again',
    );
    const matchB = again.matches.find(
      (m: Json) => m.tutorId === tutorBId && m.status === 'PROPOSED',
    );
    ok(
      await parent.post(`/learning-requests/${requestId}/choose`, { matchId: matchB.id }),
      'choose B',
    );
    const second = await trialWith(tutorB, tutorBId);
    await eventually(async () => {
      const work = ok(await tutorB.get(`/billing/payroll/work?period=${vnPeriod()}`), 'work B');
      expect(work).toEqual([expect.objectContaining({ sessionId: second.nowId, amount: 25_000 })]);
    });
    await eventually(async () =>
      ok(
        await tutorB.post(`/learning-requests/${requestId}/assessment`, {
          assessment: 'Nắm được kiến thức nền',
          plan: '12 buổi, 1 buổi mỗi tuần',
        }),
        'assessment B',
      ),
    );
    ok(await parent.post(`/learning-requests/${requestId}/feedback`, { fit: 5 }), 'fit 5');
    // Still no invoice after two trials.
    expect(ok(await staff.get(`/billing/invoices?studentId=${studentId}`), 'invoices')).toEqual([]);

    // ---- Staff enroll the Student in Tutor B's regular Monthly Class: the usual flow.
    const regular = ok(
      await staff.post('/classes', {
        tutorId: userIdOf(tutorB),
        name: 'Hình học 8 – nhóm nhỏ',
        subject,
        type: 'GROUP',
        maxStudents: 4,
        feeType: 'MONTHLY',
        feeAmount: 1_000_000,
      }),
      'class',
      201,
    );
    const enrolled = await eventually(async () =>
      ok(
        await staff.post(`/learning-requests/${requestId}/enroll`, { classId: regular.id }),
        'enroll',
        201,
      ),
    );
    expect(enrolled.enrollment.status).toBe('AWAITING_PAYMENT');
    expect(enrolled.request).toMatchObject({
      status: 'ENROLLED',
      enrollmentId: enrolled.enrollment.id,
    });
    const invoices = await eventually(async () => {
      const list = ok(await staff.get(`/billing/invoices?studentId=${studentId}`), 'invoices');
      if (list.length === 0) throw new Error('no enrollment invoice yet');
      return list;
    });
    expect(invoices).toEqual([
      expect.objectContaining({ kind: 'ENROLLMENT', enrollmentId: enrolled.enrollment.id }),
    ]);

    // ---- The family's tracker: every step, the switch included.
    const tracker = ok(await parent.get(`/learning-requests/${requestId}`), 'tracker');
    expect(tracker.steps.map((s: Json) => s.to)).toEqual([
      'SUBMITTED',
      'MATCHING',
      'PROPOSED',
      'PROPOSED',
      'TRIAL_SCHEDULED',
      'TRIAL_DONE',
      'MATCHING',
      'PROPOSED',
      'PROPOSED',
      'TRIAL_SCHEDULED',
      'TRIAL_DONE',
      'ENROLLED',
    ]);
    // The centre's reason for the switch stays inside the centre.
    expect(JSON.stringify(tracker)).not.toContain('Học sinh muốn giảng chậm hơn');
    expect(tracker.matches.map((m: Json) => [m.tutorId, m.status])).toEqual([
      [tutorAId, 'ENDED'],
      [tutorBId, 'NOT_CHOSEN'],
      [tutorBId, 'ENROLLED'],
    ]);
  });
});
