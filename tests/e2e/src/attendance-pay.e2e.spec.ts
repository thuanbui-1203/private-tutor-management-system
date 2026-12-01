/**
 * P6 of the centre model (docs/08 §5.2, C4–C6) through the real gateway and broker: a leave request
 * sent less than 24 hours ahead makes the Student ABSENT, so the family is charged and the Tutor is
 * not paid for the Session; a dispute after the Session holds the Tutor's pay until Staff resolve it.
 */
import {
  addDays,
  eventually,
  hook,
  newClass,
  newStaff,
  newTutor,
  selfRegistered,
  vnDate,
  withClaims,
  type Client,
  type Json,
} from './support';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const FEE = 250_000;
/** Rank C (every new Tutor): 50.000 VND / hour × the 1-hour Sessions below (docs/11 §1). */
const RATE = 50_000;

/** A date of birth of someone well past 18: they confirm their own Sessions (C6). */
const adultDob = () => addDays(vnDate(), -20 * 366);

const ok = (r: { status: number; body: Json }, what: string) => {
  if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

describe('End-to-end: leave, confirmation and pay (docs/08 P6)', () => {
  let admin: Client;
  let staff: Client;
  let tutor: Client;
  let tutorId: string;
  let classId: string;
  let student: Client;
  let studentId: string;

  beforeAll(async () => {
    admin = (await withClaims('ADMIN')).client;
    staff = (await newStaff(admin)).client;
    tutor = await newTutor();
    tutorId = ok(await tutor.get('/users/me'), 'me').id;
    classId = (await newClass(tutor, 'PER_SESSION', FEE)).id;
    // No bank account: this Tutor's valid work is held, never part of another suite's payroll run.

    student = (await selfRegistered('STUDENT', { fullName: 'Phạm Thu Trang', dob: adultDob() }))
      .client;
    studentId = await eventually(async () => ok(await student.get('/students/me'), 'me').id);
    await eventually(async () =>
      ok(await staff.post(`/classes/${classId}/enrollments`, { studentId }), 'enroll'),
    );
  });

  /** A Session of the Class starting `ms` from now (the Student must be on the Roster). */
  const sessionIn = (ms: number) =>
    eventually(async () => {
      const s = await hook<{ id: string; date: string }>('schedule', 'sessions', {
        classId,
        startsAt: new Date(Date.now() + ms).toISOString(),
        minutes: 60,
      });
      return s;
    });

  /** The Tutor records the Student's Attendance and writes the summary of the Session. */
  async function teach(sessionId: string, status: string) {
    const saved = await eventually(async () => {
      const sheet = ok(await tutor.get(`/sessions/${sessionId}/attendance`), 'sheet');
      if (sheet.students.length !== 1) throw new Error('roster not synced yet');
      return ok(
        await tutor.put(`/sessions/${sessionId}/attendance`, {
          records: [{ studentId, status }],
        }),
        'attendance',
      );
    });
    await eventually(async () =>
      ok(
        await tutor.put(`/academic/sessions/${sessionId}/note`, {
          topic: 'Hàm số bậc nhất',
          summary: 'Ôn tập đồ thị và bài tập 1–4',
        }),
        'note',
      ),
    );
    return saved;
  }

  /** The Student's confirmation of the Session, once the window is open. */
  const confirmation = (sessionId: string) =>
    eventually(async () => {
      const list = ok(
        await student.get(`/session-confirmations?studentId=${studentId}`),
        'confirmations',
      ) as Json[];
      const c = list.find((x) => x.sessionId === sessionId);
      if (!c) throw new Error('confirmation not open yet');
      return c;
    });

  const workOf = async (sessionId: string) =>
    (
      ok(await tutor.get(`/billing/payroll/work?period=${vnDate().slice(0, 7)}`), 'work') as Json[]
    ).find((w) => w.sessionId === sessionId);

  test('late leave (< 24h): the family is charged, the Tutor is not paid (C4)', async () => {
    const session = await sessionIn(5 * HOUR);
    const leave = await eventually(async () =>
      ok(
        await student.post('/leave-requests', {
          sessionId: session.id,
          studentId,
          reason: 'Em bị sốt',
        }),
        'leave',
      ),
    );
    expect(leave).toMatchObject({ status: 'ACCEPTED', late: true, attendance: 'ABSENT' });

    // Time passes: the Session is under way. The Tutor marks "có phép", the late leave says ABSENT.
    await hook('schedule', `sessions/${session.id}/move`, {
      startsAt: new Date(Date.now() - MINUTE).toISOString(),
      minutes: 60,
    });
    const saved = await teach(session.id, 'EXCUSED');
    expect(saved.records).toEqual([expect.objectContaining({ studentId, status: 'ABSENT' })]);

    const c = await confirmation(session.id);
    expect(c).toMatchObject({ status: 'PENDING', attendance: 'ABSENT', canRespond: true });
    ok(await student.post(`/session-confirmations/${c.id}/confirm`, {}), 'confirm');

    // Charged per chargeAbsent …
    const line = await eventually(async () => {
      const list = ok(
        await staff.get(`/billing/invoices?studentId=${studentId}&kind=MONTHLY`),
        'invoices',
      ) as Json[];
      for (const inv of list) {
        const detail = ok(await staff.get(`/billing/invoices/${inv.id}`), 'invoice');
        const l = detail.items.find((i: Json) => i.sessionId === session.id);
        if (l) return l;
      }
      throw new Error('not billed yet');
    });
    expect(line).toMatchObject({ amount: FEE, attendanceStatus: 'ABSENT' });
    // … and the Tutor's work for the Session is worth nothing, even once confirmed.
    await eventually(async () => {
      expect(await workOf(session.id)).toMatchObject({
        attended: false,
        amount: 0,
        status: 'NOT_PAYABLE',
      });
    });
  });

  test('a dispute holds the pay until Staff resolve it (C6)', async () => {
    const session = await sessionIn(-MINUTE);
    await teach(session.id, 'PRESENT');
    await eventually(async () =>
      expect(await workOf(session.id)).toMatchObject({
        amount: RATE,
        status: 'AWAITING_CONFIRMATION',
      }),
    );
    const c = await confirmation(session.id);
    ok(
      await student.post(`/session-confirmations/${c.id}/dispute`, {
        reason: 'Buổi học chỉ diễn ra 20 phút',
      }),
      'dispute',
    );
    await eventually(async () =>
      expect(await workOf(session.id)).toMatchObject({ amount: RATE, status: 'DISPUTED' }),
    );
    // The record Staff judge stays put: the Tutor cannot change it now.
    const change = await tutor.put(`/sessions/${session.id}/attendance`, {
      records: [{ studentId, status: 'LATE' }],
    });
    expect(change.status).toBe(409);
    expect(change.body).toMatchObject({ code: 'ATTENDANCE_UNDER_REVIEW' });
    // Not counted in a payroll at all while disputed (not even as held for a bank account).
    const owed = async () => {
      const p = ok(
        await admin.get(`/billing/payroll/preview?period=${vnDate().slice(0, 7)}`),
        'preview',
      );
      return {
        p,
        amount: [...(p.tutors as Json[]), ...(p.held as Json[])]
          .filter((t) => t.tutorId === tutorId)
          .reduce((sum, t) => sum + t.amount, 0),
      };
    };
    const disputed = await owed();
    expect(disputed.p.unsettled.disputed).toBeGreaterThanOrEqual(1);
    expect(disputed.amount).toBe(0);

    // The family and the Tutor cannot settle it; Staff can.
    expect(
      (
        await tutor.post(`/session-confirmations/${c.id}/resolve`, {
          decision: 'DISMISS',
          note: 'x',
        })
      ).status,
    ).toBe(403);
    const queue = ok(await staff.get('/session-confirmations?status=DISPUTED'), 'queue') as Json[];
    expect(queue.find((x) => x.id === c.id)).toMatchObject({
      studentName: 'Phạm Thu Trang',
      disputeReason: 'Buổi học chỉ diễn ra 20 phút',
    });
    ok(
      await staff.post(`/session-confirmations/${c.id}/resolve`, {
        decision: 'DISMISS',
        note: 'Đã đối chiếu với gia sư: buổi học đủ giờ',
      }),
      'resolve',
    );
    await eventually(async () =>
      expect(await workOf(session.id)).toMatchObject({ amount: RATE, status: 'ELIGIBLE' }),
    );
    expect((await owed()).amount).toBe(RATE);
  });

  test('a Tutor correction after the family confirmed waits for the family again (C6)', async () => {
    const session = await sessionIn(-MINUTE);
    await teach(session.id, 'ABSENT');
    const c = await confirmation(session.id);
    ok(await student.post(`/session-confirmations/${c.id}/confirm`, {}), 'confirm');
    await eventually(async () =>
      expect(await workOf(session.id)).toMatchObject({ amount: 0, status: 'NOT_PAYABLE' }),
    );

    // The Tutor now says the Student came: worth the rate, but not paid until the family checks.
    ok(
      await tutor.put(`/sessions/${session.id}/attendance`, {
        records: [{ studentId, status: 'PRESENT' }],
      }),
      'correct',
    );
    const again = await confirmation(session.id);
    expect(again).toMatchObject({ status: 'PENDING', attendance: 'PRESENT', canRespond: true });
    await eventually(async () =>
      expect(await workOf(session.id)).toMatchObject({
        amount: RATE,
        status: 'AWAITING_CONFIRMATION',
      }),
    );
    // The family disputes the change: still held.
    ok(
      await student.post(`/session-confirmations/${c.id}/dispute`, {
        reason: 'Em không đi học buổi đó',
      }),
      'dispute',
    );
    await eventually(async () =>
      expect(await workOf(session.id)).toMatchObject({ amount: RATE, status: 'DISPUTED' }),
    );
  });
});
