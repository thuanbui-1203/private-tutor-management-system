/**
 * Integration tests for #12 (enrollment Saga, Class side) against a throwaway database
 * and a fake student-service. Follows docs/diagrams/07-sequence-enrollment-saga.puml.
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createEvent, type EventData, type EventType } from '@tms/contracts';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, creator, type TestDb } from './support';

const DAY = 86_400_000;

describe('Class: enrollment Saga, Class side (#12)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fakeStudents: Server;
  let studentServiceUp = true;
  /** studentId → what student-service knows (a centre Student: no Tutor, docs/08 C9). */
  const known = new Map<
    string,
    { status: string; fullName: string; guardianRequired?: boolean; paidEnrollmentBlock?: string }
  >();
  /** `${studentId}:${userId}` → relation ('tutor' = teaches, taught or added them). */
  const relations = new Map<string, string>();
  /** `${studentId}:${userId}` of a Tutor who only taught the Student (ENROLLED), never added them. */
  const enrolledOnly = new Set<string>();
  /** Fails only the /access call, as if student-service went down between two calls. */
  let accessUp = true;
  /** studentId → an HTTP status /access answers with instead of a relation (a real 4xx). */
  const accessFails = new Map<string, number>();
  const tutor = as('TUTOR');
  /** Rows that existed before requested_by_tutor was added (migration 20261129000000). */
  const legacy = {
    classId: randomUUID(),
    notTaught: randomUUID(),
    added: randomUUID(),
    pendingNotTaught: randomUUID(),
    pendingAdded: randomUUID(),
    active: randomUUID(),
  };

  beforeAll(async () => {
    env = await createTestDb('class_enr_it', {
      '20261129000000_enrollment_requested_by_tutor': async (db) => {
        await db.query(
          `INSERT INTO classes (id, tutor_id, name, subject, type, max_students, fee_type,
             fee_amount, fee_effective_from, updated_at)
           VALUES ($1, $2, 'Lý 9', 'Lý', 'GROUP', 6, 'PER_SESSION', 200000, '2026-11', now())`,
          [legacy.classId, tutor['x-user-id']],
        );
        const insert = (id: string, studentId: string, status: string) =>
          db.query(
            `INSERT INTO enrollments (id, class_id, student_id, student_name, status, updated_at)
             VALUES ($1, $2, $3, '(đang xác minh)', $4, now())`,
            [id, legacy.classId, studentId, status],
          );
        await insert(legacy.pendingNotTaught, legacy.notTaught, 'PENDING');
        await insert(legacy.pendingAdded, legacy.added, 'PENDING');
        await insert(legacy.active, randomUUID(), 'ACTIVE');
      },
    });
    for (const id of [legacy.notTaught, legacy.added]) {
      known.set(id, { status: 'ACTIVE', fullName: `Học sinh ${id.slice(0, 4)}` });
    }
    relations.set(`${legacy.added}:${tutor['x-user-id']}`, 'tutor');
    fakeStudents = createServer((req, res) => {
      if (!studentServiceUp) return void res.writeHead(503).end();
      const url = new URL(req.url!, 'http://x');
      const [, , , id, sub] = url.pathname.split('/'); // /internal/students/{id}[/access]
      const json = (status: number, body?: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(body === undefined ? '{}' : JSON.stringify(body));
      };
      const s = known.get(id);
      if (!s) return json(404);
      if (sub === 'access') {
        if (!accessUp) return void res.writeHead(503).end();
        if (accessFails.has(id)) return json(accessFails.get(id)!);
        const userId = url.searchParams.get('userId')!;
        const relation = relations.get(`${id}:${userId}`) ?? null;
        return json(200, {
          studentId: id,
          userId,
          relation,
          addedRecord: relation === 'tutor' && !enrolledOnly.has(`${id}:${userId}`),
        });
      }
      json(200, { id, ...s, payerContact: { name: 'Lan', phone: '0901234567' } });
    });
    await new Promise<void>((r) => fakeStudents.listen(0, '127.0.0.1', r));
    process.env.STUDENT_SERVICE_URL = `http://127.0.0.1:${(fakeStudents.address() as AddressInfo).port}`;

    const { AppModule } = await import('../src/app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await new Promise((r) => fakeStudents?.close(r));
    await env?.close();
  });

  const http = () => request(app.getHttpServer());
  const service = () => app.get(EnrollmentsService);
  /** A centre Student that `teacher` added (CREATED); null = no Tutor knows them yet. */
  const studentOf = (teacher: Record<string, string> | null = tutor, status = 'ACTIVE') => {
    const id = randomUUID();
    known.set(id, { status, fullName: `Học sinh ${id.slice(0, 4)}` });
    if (teacher) relations.set(`${id}:${teacher['x-user-id']}`, 'tutor');
    return id;
  };
  const newClass = async (body: object = {}, owner = tutor) =>
    (
      await http()
        .post('/classes')
        .set(creator(owner).headers)
        .send({
          ...creator(owner).body,
          name: 'Toán 9',
          subject: 'Toán',
          type: 'GROUP',
          maxStudents: 6,
          feeType: 'PER_SESSION',
          feeAmount: 200000,
          ...body,
        })
        .expect(201)
    ).body.id as string;
  const enroll = (classId: string, studentId: string, who = tutor) =>
    http().post(`/classes/${classId}/enrollments`).set(who).send({ studentId });
  const row = async (id: string) =>
    (await env.db.query('SELECT * FROM enrollments WHERE id = $1', [id])).rows[0];
  const eventsOf = async (enrollmentId: string, type: string) =>
    (
      await env.db.query(
        `SELECT payload->'data' AS data FROM outbox_events WHERE event_type = $2
          AND payload->'data'->>'enrollmentId' = $1 ORDER BY created_at`,
        [enrollmentId, type],
      )
    ).rows.map((r) => r.data);
  /** Runs an event handler the way the consumer does: inside one transaction. */
  async function deliver<T extends EventType>(
    type: T,
    data: EventData<T>,
    handler: (e: never, tx: never) => Promise<void>,
  ) {
    const event = createEvent(type, data, { correlationId: randomUUID() });
    await app.get(PrismaService).$transaction((tx) => handler(event as never, tx as never));
  }

  it("PER_SESSION: 201 ACTIVE and StudentEnrolled with the Student's name", async () => {
    const classId = await newClass();
    const studentId = studentOf();
    const res = await enroll(classId, studentId).expect(201);
    expect(res.body).toMatchObject({ status: 'ACTIVE', paymentDeadline: null });
    const [event] = await eventsOf(res.body.id, 'StudentEnrolled');
    expect(event).toMatchObject({
      classId,
      tutorId: tutor['x-user-id'], // student-service derives who teaches whom from it
      studentId,
      feeType: 'PER_SESSION',
      status: 'ACTIVE',
      studentName: known.get(studentId)!.fullName,
    });
  });

  it('MONTHLY: 201 AWAITING_PAYMENT with a 7-day deadline (BR-CL-07)', async () => {
    const classId = await newClass({ feeType: 'MONTHLY', feeAmount: 1500000 });
    const res = await enroll(classId, studentOf()).expect(201);
    expect(res.body.status).toBe('AWAITING_PAYMENT');
    const days = (Date.parse(res.body.paymentDeadline) - Date.now()) / DAY;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThanOrEqual(7);
    expect((await eventsOf(res.body.id, 'StudentEnrolled'))[0]).toMatchObject({
      status: 'AWAITING_PAYMENT',
      feeType: 'MONTHLY',
    });
  });

  it('rejects an invalid Student with 422', async () => {
    const classId = await newClass();
    await enroll(classId, randomUUID()).expect(422); // unknown
    // A Student this Tutor does not teach: the same answer as an unknown one.
    const other = await enroll(classId, studentOf(as('TUTOR'))).expect(422);
    expect(other.body.message).toBe('unknown Student');
    await enroll(classId, studentOf(tutor, 'PAUSED')).expect(422);
    // Nor does a Tutor learn the status of a Student they do not teach (no status oracle).
    for (const status of ['PAUSED', 'DROPPED', 'GRADUATED']) {
      const res = await enroll(classId, studentOf(as('TUTOR'), status)).expect(422);
      expect(res.body.message).toBe('unknown Student');
    }
    // Staff still get the real reason.
    const paused = await enroll(classId, studentOf(null, 'PAUSED'), as('STAFF')).expect(422);
    expect(paused.body.message).toBe('a PAUSED Student cannot be enrolled');
  });

  it('a minor without a primary Parent: 422 GUARDIAN_REQUIRED for a paid Class (docs/08 §3.1)', async () => {
    const classId = await newClass({ feeType: 'MONTHLY', feeAmount: 1500000 });
    const minor = studentOf(null);
    known.set(minor, { ...known.get(minor)!, guardianRequired: true });
    const refused = await enroll(classId, minor, as('STAFF')).expect(422);
    expect(refused.body.code).toBe('GUARDIAN_REQUIRED');
    expect(await env.db.query('SELECT 1 FROM enrollments WHERE student_id = $1', [minor])).toEqual(
      expect.objectContaining({ rowCount: 0 }),
    );
    // Once a primary Parent is linked (student-service says so), the same enrollment goes through.
    known.set(minor, { ...known.get(minor)!, guardianRequired: false });
    expect((await enroll(classId, minor, as('STAFF')).expect(201)).body.status).toBe(
      'AWAITING_PAYMENT',
    );
  });

  it('an unverified primary Parent or no Payer: 422 with the reason student-service gives', async () => {
    const classId = await newClass({ feeType: 'MONTHLY', feeAmount: 1500000 });
    for (const code of ['PARENT_NOT_VERIFIED', 'PAYER_REQUIRED']) {
      const id = studentOf(null);
      known.set(id, { ...known.get(id)!, paidEnrollmentBlock: code });
      expect((await enroll(classId, id, as('STAFF')).expect(422)).body.code).toBe(code);
      // Verified (or "Tôi tự thanh toán"): the paid enrollment goes through.
      known.set(id, { ...known.get(id)!, paidEnrollmentBlock: undefined });
      await enroll(classId, id, as('STAFF')).expect(201);
    }
  });

  it('a PENDING enrollment of a minor still without a primary Parent is rejected on reconcile', async () => {
    const classId = await newClass();
    const minor = studentOf(null);
    studentServiceUp = false;
    const pending = await enroll(classId, minor, as('STAFF')).expect(202);
    studentServiceUp = true;
    known.set(minor, { ...known.get(minor)!, guardianRequired: true });
    await service().reconcilePending();
    expect((await row(pending.body.id)).status).toBe('REJECTED');
  });

  it('GET /internal/students/{id}/tutors: the Tutors of the live enrollments only', async () => {
    const otherTutor = as('TUTOR');
    const mine = await newClass();
    const theirs = await newClass({}, otherTutor);
    const studentId = studentOf(null);
    const tutorsNow = async () =>
      (await http().get(`/internal/students/${studentId}/tutors`).expect(200)).body;
    expect(await tutorsNow()).toEqual({ studentId, tutorIds: [] });
    await enroll(mine, studentId, as('STAFF')).expect(201);
    const e = await enroll(theirs, studentId, as('STAFF')).expect(201);
    expect((await tutorsNow()).tutorIds.sort()).toEqual(
      [tutor['x-user-id'], otherTutor['x-user-id']].sort(),
    );
    await http()
      .patch(`/classes/${theirs}/enrollments/${e.body.id}`)
      .set(otherTutor)
      .send({ status: 'WITHDRAWN' })
      .expect(200);
    expect(await tutorsNow()).toEqual({ studentId, tutorIds: [tutor['x-user-id']] });
  });

  it('who may enroll a centre Student (docs/08 P1): ADMIN, STAFF anyone; a Tutor only theirs', async () => {
    const classId = await newClass();
    // Nobody teaches this Student yet: the class's own Tutor may not pick them...
    const fresh = studentOf(null);
    await enroll(classId, fresh).expect(422);
    // ...but Staff and an Admin may put them in any Tutor's class.
    const byStaff = await enroll(classId, fresh, as('STAFF')).expect(201);
    expect((await row(byStaff.body.id)).requested_by_tutor).toBeNull();
    expect((await eventsOf(byStaff.body.id, 'StudentEnrolled'))[0].tutorId).toBe(
      tutor['x-user-id'],
    );
    const byAdmin = await enroll(classId, studentOf(null), as('ADMIN')).expect(201);
    expect(byAdmin.body.status).toBe('ACTIVE');
    // A Tutor enrolls a Student they teach in another class (or added) and is recorded.
    const own = await enroll(classId, studentOf()).expect(201);
    expect((await row(own.body.id)).requested_by_tutor).toBe(tutor['x-user-id']);
    // Parents and Students never enroll.
    await enroll(classId, studentOf(), as('PARENT')).expect(403);
    await enroll(classId, studentOf(), as('STUDENT')).expect(403);
  });

  it("a Tutor's PENDING enrollment is checked against that Tutor when student-service is back", async () => {
    const classId = await newClass();
    const notTaught = studentOf(null);
    const taught = studentOf();
    accessUp = false;
    try {
      // The lookup works but the relation cannot be checked: PENDING, never admitted blindly.
      const a = await enroll(classId, notTaught).expect(202);
      const b = await enroll(classId, taught).expect(202);
      await service().reconcilePending();
      expect((await row(a.body.id)).status).toBe('PENDING');
      accessUp = true;
      await service().reconcilePending();
      expect((await row(a.body.id)).status).toBe('REJECTED');
      expect((await row(b.body.id)).status).toBe('ACTIVE');
      expect(await eventsOf(a.body.id, 'StudentEnrolled')).toHaveLength(0);
    } finally {
      accessUp = true;
    }
  });

  it('a PENDING enrollment from before the migration is checked against the class Tutor', async () => {
    // The migration charged both to the class's Tutor; the admitted row stays NULL.
    expect((await row(legacy.pendingNotTaught)).requested_by_tutor).toBe(tutor['x-user-id']);
    expect((await row(legacy.pendingAdded)).requested_by_tutor).toBe(tutor['x-user-id']);
    expect((await row(legacy.active)).requested_by_tutor).toBeNull();
    await service().reconcilePending();
    expect((await row(legacy.pendingNotTaught)).status).toBe('REJECTED');
    expect(await eventsOf(legacy.pendingNotTaught, 'StudentEnrolled')).toHaveLength(0);
    expect((await row(legacy.pendingAdded)).status).toBe('ACTIVE');
  });

  it('a Tutor enrolls only a Student no other Tutor teaches now, and they teach or added', async () => {
    const other = as('TUTOR');
    const mine = await newClass();
    const second = await newClass();
    const theirs = await newClass({}, other);
    /** A Student `tutor` taught once (ENROLLED history only, never added them). */
    const formerly = () => {
      const id = studentOf();
      enrolledOnly.add(`${id}:${tutor['x-user-id']}`);
      return id;
    };
    // Taught in the past, nobody teaches them now (e.g. a lapsed AWAITING_PAYMENT): refused.
    const lapsed = formerly();
    const refused = await enroll(mine, lapsed).expect(422);
    expect(refused.body.message).toBe('unknown Student');
    // Taught in the past, another Tutor teaches them now: refused, same answer.
    const moved = formerly();
    await enroll(theirs, moved, as('STAFF')).expect(201);
    expect((await enroll(mine, moved).expect(422)).body.message).toBe('unknown Student');
    // Even the Tutor who added the record (CREATED / LEGACY) is refused while another teaches.
    const shared = studentOf();
    await enroll(theirs, shared, as('STAFF')).expect(201);
    await enroll(mine, shared).expect(422);
    // ...but Staff and an Admin still may.
    await enroll(mine, shared, as('STAFF')).expect(201);
    // Teaches them now in another class (ENROLLED, not added): allowed.
    const current = formerly();
    await enroll(second, current, as('STAFF')).expect(201);
    await enroll(mine, current).expect(201);
    // Added them and nobody teaches them yet: allowed.
    await enroll(mine, studentOf()).expect(201);
  });

  it("refuses a duplicate, a closed class, a full class, and someone else's class", async () => {
    const classId = await newClass({ type: 'ONE_ON_ONE', maxStudents: undefined });
    const first = studentOf();
    await enroll(classId, first).expect(201);
    await enroll(classId, first).expect(409); // BR-CL-03
    await enroll(classId, studentOf()).expect(409); // ONE_ON_ONE has one seat (BR-CL-01)
    await enroll(classId, studentOf(), as('TUTOR')).expect(404);

    const closed = await newClass();
    await http().post(`/classes/${closed}/close`).set(tutor).expect(200);
    await enroll(closed, studentOf()).expect(409);
  });

  it('concurrent enrollments for the last seat: exactly one succeeds', async () => {
    const classId = await newClass({ maxStudents: 2 });
    await enroll(classId, studentOf()).expect(201);
    // Smoke test: requests are staggered by the student-service call, so this rarely hits
    // the race; the row lock itself is proven by the next test.
    const results = await Promise.all(
      Array.from({ length: 8 }, () => enroll(classId, studentOf())),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(7);
    const taken = await env.db.query(
      `SELECT count(*)::int AS n FROM enrollments WHERE class_id = $1 AND status IN ('ACTIVE','AWAITING_PAYMENT','PENDING')`,
      [classId],
    );
    expect(taken.rows[0].n).toBe(2);
  });

  it('waits for a concurrent seat-taker and then sees the class full (row lock)', async () => {
    const classId = await newClass({ maxStudents: 2 });
    await enroll(classId, studentOf()).expect(201);
    // Another transaction locks the class row and takes the last seat, uncommitted.
    const other = await env.db.connect();
    try {
      await other.query('BEGIN');
      await other.query('SELECT id FROM classes WHERE id = $1 FOR UPDATE', [classId]);
      await other.query(
        `INSERT INTO enrollments (id, class_id, student_id, student_name, status, updated_at)
         VALUES ($1, $2, $3, 'Học sinh', 'ACTIVE', now())`,
        [randomUUID(), classId, randomUUID()],
      );
      let settled = false;
      const pending = enroll(classId, studentOf()).then((res) => {
        settled = true;
        return res;
      });
      await new Promise((r) => setTimeout(r, 400));
      expect(settled).toBe(false); // blocked on the lock, not counting stale seats
      await other.query('COMMIT');
      expect((await pending).status).toBe(409);
    } finally {
      other.release();
    }
  });

  it('a 4xx from /access while reconciling rejects that enrollment and never stops the others', async () => {
    const classId = await newClass();
    const gone = studentOf();
    const fine = studentOf();
    accessUp = false;
    const a = await enroll(classId, gone).expect(202);
    const b = await enroll(classId, fine).expect(202);
    accessUp = true;
    accessFails.set(gone, 410); // e.g. anonymised between the lookup and the access call
    try {
      await service().reconcilePending();
      expect((await row(a.body.id)).status).toBe('REJECTED');
      expect((await row(b.body.id)).status).toBe('ACTIVE');
    } finally {
      accessFails.delete(gone);
    }
  });

  it('student-service down: 202 PENDING holding a seat, later reconciled', async () => {
    const classId = await newClass({ feeType: 'MONTHLY', feeAmount: 1500000 });
    const studentId = studentOf();
    studentServiceUp = false;
    const res = await enroll(classId, studentId).expect(202);
    studentServiceUp = true;
    expect(res.body.status).toBe('PENDING');
    expect(await eventsOf(res.body.id, 'StudentEnrolled')).toHaveLength(0);

    await service().reconcilePending();
    expect((await row(res.body.id)).status).toBe('AWAITING_PAYMENT');
    expect(await eventsOf(res.body.id, 'StudentEnrolled')).toHaveLength(1);
  });

  it('a PENDING enrollment that cannot be confirmed for a day is rejected', async () => {
    const classId = await newClass();
    studentServiceUp = false;
    const res = await enroll(classId, studentOf()).expect(202);
    await service().reconcilePending(new Date(Date.now() + 2 * DAY));
    studentServiceUp = true;
    expect((await row(res.body.id)).status).toBe('REJECTED');
  });

  it('EnrollmentConfirmed records the roster confirmation, idempotently', async () => {
    const classId = await newClass();
    const studentId = studentOf();
    const { body } = await enroll(classId, studentId).expect(201);
    const data = { enrollmentId: body.id, classId, studentId };
    await deliver('EnrollmentConfirmed', data, (e, tx) => service().onConfirmed(e, tx));
    const confirmed = (await row(body.id)).roster_confirmed_at;
    expect(confirmed).not.toBeNull();
    await deliver('EnrollmentConfirmed', data, (e, tx) => service().onConfirmed(e, tx));
    expect((await row(body.id)).roster_confirmed_at).toEqual(confirmed);
  });

  it('EnrollmentSyncFailed compensates: REJECTED, seat released, StudentWithdrawn SYNC_FAILED', async () => {
    const classId = await newClass({ type: 'ONE_ON_ONE', maxStudents: undefined });
    const studentId = studentOf();
    const { body } = await enroll(classId, studentId).expect(201);
    await deliver(
      'EnrollmentSyncFailed',
      { enrollmentId: body.id, classId, studentId, error: 'roster' },
      (e, tx) => service().onSyncFailed(e, tx),
    );
    expect(await row(body.id)).toMatchObject({
      status: 'REJECTED',
      withdraw_reason: 'SYNC_FAILED',
    });
    expect((await eventsOf(body.id, 'StudentWithdrawn'))[0].reason).toBe('SYNC_FAILED');
    await enroll(classId, studentOf()).expect(201); // the seat is free again
  });

  it('PaymentReceived for a paid Enrollment invoice activates; anything else does not', async () => {
    const classId = await newClass({ feeType: 'MONTHLY', feeAmount: 1500000 });
    const { body } = await enroll(classId, studentOf()).expect(201);
    const pay = (extra: object) =>
      deliver(
        'PaymentReceived',
        {
          invoiceId: randomUUID(),
          amount: 100000,
          method: 'CASH',
          invoiceKind: 'ENROLLMENT',
          enrollmentId: body.id,
          invoiceStatus: 'PARTIALLY_PAID',
          ...extra,
        } as EventData<'PaymentReceived'>,
        (e, tx) => service().onPayment(e, tx),
      );
    await pay({});
    expect((await row(body.id)).status).toBe('AWAITING_PAYMENT');
    await pay({ invoiceKind: 'MONTHLY', enrollmentId: undefined, invoiceStatus: 'PAID' });
    expect((await row(body.id)).status).toBe('AWAITING_PAYMENT');
    await pay({ invoiceStatus: 'PAID' });
    expect(await row(body.id)).toMatchObject({ status: 'ACTIVE', payment_deadline: null });
  });

  it('StudentStatusChanged pauses, resumes and withdraws (BR-ST-03)', async () => {
    const studentId = studentOf();
    const a = (await enroll(await newClass(), studentId).expect(201)).body.id;
    const b = (await enroll(await newClass(), studentId).expect(201)).body.id;
    const status = (from: string, to: string) =>
      deliver(
        'StudentStatusChanged',
        { studentId, from, to } as EventData<'StudentStatusChanged'>,
        (e, tx) => service().onStudentStatus(e, tx),
      );
    await status('ACTIVE', 'PAUSED');
    expect([(await row(a)).status, (await row(b)).status]).toEqual(['PAUSED', 'PAUSED']);
    await status('PAUSED', 'ACTIVE');
    expect([(await row(a)).status, (await row(b)).status]).toEqual(['ACTIVE', 'ACTIVE']);
    await status('ACTIVE', 'DROPPED');
    expect(await row(a)).toMatchObject({ status: 'WITHDRAWN', withdraw_reason: 'STUDENT_STATUS' });
    expect(await eventsOf(b, 'StudentWithdrawn')).toHaveLength(1);
  });

  it('withdraws enrollments unpaid after 7 days (UNPAID), not before', async () => {
    const classId = await newClass({ feeType: 'MONTHLY', feeAmount: 1500000 });
    const { body } = await enroll(classId, studentOf()).expect(201);
    await service().expireUnpaid(new Date(Date.now() + 6 * DAY));
    expect((await row(body.id)).status).toBe('AWAITING_PAYMENT');
    await service().expireUnpaid(new Date(Date.now() + 8 * DAY));
    expect(await row(body.id)).toMatchObject({ status: 'WITHDRAWN', withdraw_reason: 'UNPAID' });
    expect((await eventsOf(body.id, 'StudentWithdrawn'))[0].reason).toBe('UNPAID');
  });

  it('pauses, resumes and withdraws on request; re-enrolling a withdrawn Student is allowed', async () => {
    const classId = await newClass();
    const studentId = studentOf();
    const { body } = await enroll(classId, studentId).expect(201);
    const change = (to: string) =>
      http().patch(`/classes/${classId}/enrollments/${body.id}`).set(tutor).send({ status: to });
    await change('ACTIVE').expect(409);
    await change('PAUSED').expect(200);
    await change('ACTIVE').expect(200);
    await change('WITHDRAWN').expect(200);
    expect((await row(body.id)).withdraw_reason).toBe('REQUESTED');
    await change('PAUSED').expect(409);
    const again = await enroll(classId, studentId).expect(201);
    expect(again.body.id).toBe(body.id);
  });

  it('GET /students/{id}/classes: the Tutor, linked Parents and the Student; others 404', async () => {
    const studentId = studentOf();
    const classId = await newClass();
    await enroll(classId, studentId).expect(201);
    const parent = as('PARENT');
    relations.set(`${studentId}:${parent['x-user-id']}`, 'secondary-parent');

    const mine = await http().get(`/students/${studentId}/classes`).set(tutor).expect(200);
    expect(mine.body.map((c: { class: { id: string } }) => c.class.id)).toEqual([classId]);
    await http().get(`/students/${studentId}/classes`).set(parent).expect(200);
    await http().get(`/students/${studentId}/classes`).set(as('PARENT')).expect(404);
    await http().get(`/students/${studentId}/classes`).set(as('TUTOR')).expect(404);
  });

  it("a Student's classes for each of the five roles (docs/08 P1)", async () => {
    // One centre Student in two Tutors' classes.
    const math = as('TUTOR');
    const english = as('TUTOR');
    const studentId = studentOf(math);
    relations.set(`${studentId}:${english['x-user-id']}`, 'tutor');
    const mathClass = await newClass({}, math);
    const englishClass = await newClass({ subject: 'Anh' }, english);
    await enroll(mathClass, studentId, math).expect(201);
    await enroll(englishClass, studentId, as('STAFF')).expect(201);
    const parent = as('PARENT');
    const self = as('STUDENT');
    relations.set(`${studentId}:${parent['x-user-id']}`, 'primary-parent');
    relations.set(`${studentId}:${self['x-user-id']}`, 'self');
    const classesFor = async (who: Record<string, string>) =>
      (await http().get(`/students/${studentId}/classes`).set(who).expect(200)).body
        .map((c: { class: { id: string } }) => c.class.id)
        .sort();
    const both = [mathClass, englishClass].sort();

    expect(await classesFor(as('ADMIN'))).toEqual(both);
    expect(await classesFor(as('STAFF'))).toEqual(both);
    expect(await classesFor(parent)).toEqual(both);
    expect(await classesFor(self)).toEqual(both);
    // Each Tutor sees only their own class of this Student.
    expect(await classesFor(math)).toEqual([mathClass]);
    expect(await classesFor(english)).toEqual([englishClass]);
    // Anyone else: 404, never whether the Student exists.
    for (const who of [as('TUTOR'), as('PARENT'), as('STUDENT')]) {
      await http().get(`/students/${studentId}/classes`).set(who).expect(404);
    }
    // A Tutor never reads another Tutor's class or roster.
    await http().get(`/classes/${englishClass}/students`).set(math).expect(404);
    await http().get(`/classes/${englishClass}/students`).set(as('STAFF')).expect(200);
  });

  it('only a VERIFIED Tutor takes Students (BR-TU-01); the newest status wins', async () => {
    const owner = as('TUTOR');
    const classId = await newClass({}, owner);
    const status = (to: 'VERIFIED' | 'SUSPENDED', at: string) => {
      const event = createEvent(
        'TutorStatusChanged',
        { tutorId: owner['x-user-id'], from: to === 'VERIFIED' ? 'SUBMITTED' : 'VERIFIED', to },
        { correlationId: randomUUID(), occurredAt: new Date(at) },
      );
      const service = app.get(EnrollmentsService);
      return app
        .get(PrismaService)
        .$transaction((tx) => service.onTutorStatus(event as never, tx as never));
    };
    process.env.REQUIRE_VERIFIED_TUTOR = 'true';
    try {
      const refused = await enroll(classId, studentOf(owner), owner).expect(422);
      expect(refused.body.code).toBe('TUTOR_NOT_VERIFIED');
      await status('VERIFIED', '2026-11-27T10:00:00Z');
      await status('SUSPENDED', '2026-11-27T09:00:00Z'); // older, arriving late: ignored
      await enroll(classId, studentOf(owner), owner).expect(201);
      await status('SUSPENDED', '2026-11-27T11:00:00Z');
      await enroll(classId, studentOf(owner), owner).expect(422);
    } finally {
      process.env.REQUIRE_VERIFIED_TUTOR = 'false';
    }
  });
});
