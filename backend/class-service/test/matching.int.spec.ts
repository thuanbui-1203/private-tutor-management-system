/**
 * LearningRequests, matching and trials (docs/08 §4.2, C3, P4) against a throwaway database and a
 * fake student-service: the request form, Staff proposing Tutors, the family's choice, the free
 * TRIAL Class (no fee, the match's pay carried to billing), the Tutor's assessment, the family's
 * fit, a switch of Tutor on the same request, and the regular enrollment at the end.
 *   docker compose up -d postgres && pnpm --filter @tms/class-service test:int
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createEvent } from '@tms/contracts';
import { CatalogService } from '../src/classes/catalog.service';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, creator, type TestDb } from './support';

type Headers = Record<string, string>;

describe('Class: learning requests, matching and trials (docs/08 P4)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fakeStudents: Server;
  /** studentId → what student-service says about them. */
  const known = new Map<string, { fullName: string; minor: boolean; guardianRequired: boolean }>();
  /** `${studentId}:${userId}` → relation. */
  const relations = new Map<string, string>();
  const staff = as('STAFF');
  const admin = as('ADMIN');
  const tutorA = as('TUTOR');
  const tutorB = as('TUTOR');
  const tutorC = as('TUTOR');
  const unverified = as('TUTOR');
  /** A P3 request seeded before the P4 migration. */
  const legacy = { id: randomUUID(), classId: randomUUID(), parent: randomUUID() };
  /** Matches made before pay became the Admin's: one live without a trial, one with a trial. */
  const oldMatches = {
    live: randomUUID(),
    trialled: randomUUID(),
    trialClassId: randomUUID(),
    proposer: randomUUID(),
  };

  beforeAll(async () => {
    env = await createTestDb('class_match_it', {
      '20261129210000_match_pay_rate_by_admin': async (db) => {
        await db.query(
          `INSERT INTO learning_matches (id, request_id, tutor_id, pay_rate, status, proposed_by,
             trial_class_id, updated_at)
           VALUES ($1, $3, $4, 170000, 'PROPOSED', $5, NULL, now()),
                  ($2, $3, $4, 160000, 'ENDED', $5, $6, now())`,
          [
            oldMatches.live,
            oldMatches.trialled,
            legacy.id,
            randomUUID(),
            oldMatches.proposer,
            oldMatches.trialClassId,
          ],
        );
      },
      '20261129200000_matching': async (db) => {
        await db.query(
          `INSERT INTO classes (id, tutor_id, name, subject, type, max_students, fee_type, fee_amount,
             fee_effective_from, updated_at)
           VALUES ($1, $2, 'Hóa 10', 'Hóa học', 'GROUP', 4, 'PER_SESSION', 150000, '2026-11', now())`,
          [legacy.classId, randomUUID()],
        );
        await db.query(
          `INSERT INTO learning_requests (id, student_id, class_id, status, created_by, created_at, updated_at)
           VALUES ($1, $2, $3, 'SUBMITTED', $4, '2026-11-29T01:00:00Z', now())`,
          [legacy.id, randomUUID(), legacy.classId, legacy.parent],
        );
      },
    });
    fakeStudents = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const [, , , id, sub] = url.pathname.split('/');
      const json = (status: number, body: unknown = {}) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      const s = known.get(id);
      if (!s) return json(404);
      if (sub === 'access') {
        const userId = url.searchParams.get('userId')!;
        return json(200, {
          studentId: id,
          userId,
          relation: relations.get(`${id}:${userId}`) ?? null,
        });
      }
      json(200, {
        id,
        status: 'ACTIVE',
        payerContact: { name: 'Lan', phone: '0901234567' },
        ...s,
      });
    });
    await new Promise<void>((r) => fakeStudents.listen(0, '127.0.0.1', r));
    process.env.STUDENT_SERVICE_URL = `http://127.0.0.1:${(fakeStudents.address() as AddressInfo).port}`;
    const { AppModule } = await import('../src/app.module');
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.init();
    for (const t of [tutorA, tutorB, tutorC]) await standing(t['x-user-id'], 'VERIFIED');
    await standing(unverified['x-user-id'], 'SUBMITTED');
  });

  afterAll(async () => {
    await app?.close();
    await new Promise((r) => fakeStudents?.close(r));
    await env?.close();
  });

  const http = () => request(app.getHttpServer());
  const prisma = () => app.get(PrismaService);
  async function standing(tutorId: string, to: 'VERIFIED' | 'SUBMITTED') {
    const event = createEvent(
      'TutorStatusChanged',
      { tutorId, from: 'DRAFT', to },
      { correlationId: randomUUID() },
    );
    const service = app.get(EnrollmentsService);
    await prisma().$transaction((tx) => service.onTutorStatus(event as never, tx as never));
  }
  /** schedule-service says a Session of the Class was taught. */
  async function taught(classId: string, tutorId: string) {
    const startAt = new Date(Date.now() - 2 * 3_600_000);
    const event = createEvent(
      'SessionChanged',
      {
        sessionId: randomUUID(),
        classId,
        tutorId,
        startAt: startAt.toISOString(),
        endAt: new Date(startAt.getTime() + 3_600_000).toISOString(),
        status: 'COMPLETED',
        presentStudentIds: [],
      },
      { correlationId: randomUUID() },
    );
    const catalog = app.get(CatalogService);
    await prisma().$transaction((tx) => catalog.onSessionChanged(event as never, tx as never));
  }
  /** A Student and their family: primary / secondary Parent, the Student's own account. */
  function family(opts: { minor?: boolean; guardianRequired?: boolean } = {}) {
    const studentId = randomUUID();
    known.set(studentId, {
      fullName: 'Lê Minh Châu',
      minor: opts.minor ?? true,
      guardianRequired: opts.guardianRequired ?? false,
    });
    const primary = as('PARENT');
    const secondary = as('PARENT');
    const student = as('STUDENT');
    relations.set(`${studentId}:${primary['x-user-id']}`, 'primary-parent');
    relations.set(`${studentId}:${secondary['x-user-id']}`, 'secondary-parent');
    relations.set(`${studentId}:${student['x-user-id']}`, 'self');
    return { studentId, primary, secondary, student };
  }
  const regularClass = async (owner: Headers, body: object = {}) =>
    (
      await http()
        .post('/classes')
        .set(creator(owner).headers)
        .send({
          ...creator(owner).body,
          name: 'Toán 8',
          subject: 'Toán',
          type: 'GROUP',
          maxStudents: 4,
          feeType: 'MONTHLY',
          feeAmount: 1_200_000,
          ...body,
        })
        .expect(201)
    ).body as { id: string };
  const act = (who: Headers, id: string, verb: string, body: object = {}) =>
    http().post(`/learning-requests/${id}/${verb}`).set(who).send(body);
  const outbox = async (type: string, classId: string) =>
    (
      await env.db.query(
        `SELECT payload->'data' AS data FROM outbox_events
          WHERE event_type = $1 AND payload->'data'->>'classId' = $2`,
        [type, classId],
      )
    ).rows.map((r) => r.data);

  const form = {
    subject: 'Toán',
    grade: 8,
    goal: 'Lấy lại gốc hình học',
    mode: 'OFFLINE',
    provinceCode: 79,
    wardCode: 26740,
    preferredSlots: [{ weekday: 3, startTime: '18:00', endTime: '19:30' }],
    tutorWishes: 'Cô giáo kiên nhẫn, gọi số 0901234567 trước khi đến',
    budget: 250_000,
  };

  it('backfills the P3 requests: the subject of their Class and how they began', async () => {
    const row = (
      await env.db.query('SELECT subject FROM learning_requests WHERE id = $1', [legacy.id])
    ).rows[0];
    expect(row.subject).toBe('Hóa học');
    const steps = await env.db.query(
      'SELECT from_status, to_status, actor_id, actor_role, at FROM learning_request_steps WHERE request_id = $1',
      [legacy.id],
    );
    expect(steps.rows).toEqual([
      {
        from_status: null,
        to_status: 'SUBMITTED',
        actor_id: legacy.parent,
        actor_role: 'PARENT',
        at: new Date('2026-11-29T01:00:00Z'),
      },
    ]);
  });

  it('match pay of before docs/11 S2 (per session) is cleared: the rank applies until an Admin types an hourly rate', async () => {
    const rows = (
      await env.db.query(
        'SELECT id, pay_rate, pay_rate_set_by FROM learning_matches WHERE id = ANY($1) ORDER BY pay_rate NULLS FIRST',
        [[oldMatches.live, oldMatches.trialled]],
      )
    ).rows;
    expect(rows).toEqual(
      expect.arrayContaining([
        { id: oldMatches.live, pay_rate: null, pay_rate_set_by: null },
        { id: oldMatches.trialled, pay_rate: null, pay_rate_set_by: null },
      ]),
    );
  });

  it('scenario 2: form → proposals → choice → free trial → assessment → switch → enrolled', async () => {
    const f = family();
    const create = (who: Headers, body: object = {}) =>
      http()
        .post('/learning-requests')
        .set(who)
        .send({ studentId: f.studentId, ...form, ...body });

    // Who may ask: the primary Parent; not a secondary one, not the minor, not a stranger.
    await create(f.secondary).expect(403);
    expect((await create(f.student).expect(422)).body.code).toBe('ASK_A_PARENT');
    await create(as('PARENT')).expect(404);
    await create(f.primary, { mode: 'ONLINE' }).expect(400); // ONLINE has no place
    const made = await create(f.primary).expect(201);
    const id = made.body.id as string;
    expect(made.body).toMatchObject({
      status: 'SUBMITTED',
      studentName: 'Lê Minh Châu',
      subject: 'Toán',
      grade: 8,
      preferredSlots: form.preferredSlots,
    });
    // The family never sees Staff-only fields.
    expect(made.body.budget).toBeUndefined();
    expect(made.body.tutorWishes).toBeUndefined();
    await create(f.primary).expect(409); // one open request per subject

    // The centre's queue finds it by the Student's name or the subject (docs/11 S1).
    const queue = async (q: string) =>
      (await http().get('/learning-requests').query({ q }).set(staff).expect(200)).body.map(
        (r: { id: string }) => r.id,
      );
    expect(await queue('minh châu')).toContain(id);
    expect(await queue('toán')).toContain(id);
    expect(await queue('không có ai tên này')).not.toContain(id);

    // Staff take it, then propose; a Tutor sees nothing before being proposed.
    await act(staff, id, 'matches', {
      tutors: [{ tutorId: tutorA['x-user-id'] }],
    }).expect(409);
    await act(f.primary, id, 'take').expect(403);
    expect((await act(staff, id, 'take').expect(200)).body).toMatchObject({
      status: 'MATCHING',
      assignedTo: staff['x-user-id'],
      budget: 250_000,
    });
    await http().get(`/learning-requests/${id}`).set(tutorA).expect(404);
    expect((await http().get('/learning-requests').set(tutorA).expect(200)).body).toEqual([]);

    const notVerified = await act(staff, id, 'matches', {
      tutors: [{ tutorId: unverified['x-user-id'] }],
    }).expect(422);
    expect(notVerified.body.code).toBe('TUTOR_NOT_VERIFIED');
    await act(staff, id, 'matches', { tutors: [] }).expect(400);
    // Pay reaches payroll: Staff never set it (P0), not even for a trial.
    const staffPay = await act(staff, id, 'matches', {
      tutors: [{ tutorId: tutorA['x-user-id'], payRate: 100_000_000 }],
    }).expect(403);
    expect(staffPay.body.code).toBe('PAY_RATE_ADMIN_ONLY');
    const proposed = await act(staff, id, 'matches', {
      tutors: [
        { tutorId: tutorA['x-user-id'], note: 'Dạy hình học tốt' },
        { tutorId: tutorB['x-user-id'] },
      ],
    }).expect(200);
    expect(proposed.body.status).toBe('PROPOSED');
    expect(proposed.body.matches.map((m: { payRate: number | null }) => m.payRate)).toEqual([
      null,
      null,
    ]);

    // Staff cannot skip the family's choice by enrolling while proposals are open.
    const skip = await act(staff, id, 'enroll', {
      classId: (await regularClass(tutorC)).id,
    }).expect(409);
    expect(skip.body.code).toBe('NOT_CHOSEN_YET');

    // The proposed Tutor sees the learner's needs at ward level: no family contact, no budget.
    const seen = (await http().get(`/learning-requests/${id}`).set(tutorA).expect(200)).body;
    expect(seen).toMatchObject({
      studentName: 'Lê Minh Châu',
      grade: 8,
      goal: 'Lấy lại gốc hình học',
      wardCode: 26740,
      match: { payRate: null, status: 'PROPOSED', note: 'Dạy hình học tốt' },
    });
    expect(JSON.stringify(seen)).not.toMatch(/0901234567|budget|tutorWishes|createdBy|studentId/);
    expect(
      (await http().get('/learning-requests').set(tutorA).expect(200)).body.map(
        (r: { id: string }) => r.id,
      ),
    ).toEqual([id]);

    // The family sees the Tutors proposed, never their pay (C10); the primary Parent chooses.
    const familyView = (await http().get(`/learning-requests/${id}`).set(f.secondary).expect(200))
      .body;
    expect(familyView.matches).toHaveLength(2);
    expect(familyView.canDecide).toBe(false); // the secondary Parent
    const asPrimary = await http()
      .get('/learning-requests')
      .query({ studentId: f.studentId })
      .set(f.primary)
      .expect(200);
    expect(asPrimary.body).toEqual([expect.objectContaining({ id, canDecide: true })]);
    expect(JSON.stringify(familyView)).not.toMatch(/payRate|180000/);
    const [matchA, matchB] = familyView.matches as { id: string }[];
    await act(f.secondary, id, 'choose', { matchId: matchA.id }).expect(403);
    await act(f.student, id, 'choose', { matchId: matchA.id }).expect(403); // a minor
    await act(f.primary, id, 'choose', { matchId: randomUUID() }).expect(404);
    const chose = await act(f.primary, id, 'choose', { matchId: matchA.id }).expect(200);
    expect(chose.body.matches.map((m: { status: string }) => m.status)).toEqual([
      'CHOSEN',
      'NOT_CHOSEN',
    ]);
    await act(f.primary, id, 'choose', { matchId: matchB.id }).expect(404);
    // A Tutor not chosen no longer reads the request (name, goal, slots).
    await http().get(`/learning-requests/${id}`).set(tutorB).expect(404);
    expect((await http().get('/learning-requests').set(tutorB).expect(200)).body).toEqual([]);

    // Only an Admin sets the hourly pay of the assignment; a trial needs none (docs/11 §1).
    await act(tutorA, id, 'trial').expect(403);
    const payRate = (who: Headers, matchId: string, amount: number) =>
      http()
        .put(`/learning-requests/${id}/matches/${matchId}/pay-rate`)
        .set(who)
        .send({ payRate: amount });
    await payRate(staff, matchA.id, 100_000_000).expect(403);
    await payRate(f.primary, matchA.id, 1).expect(403);
    await payRate(admin, matchB.id, 200_000).expect(404); // not chosen
    await payRate(admin, matchA.id, 0).expect(400);
    const priced = await payRate(admin, matchA.id, 180_000).expect(200);
    expect(priced.body.matches[0]).toMatchObject({
      payRate: 180_000,
      payRateSetBy: admin['x-user-id'],
    });
    expect(
      (await http().get(`/learning-requests/${id}`).set(tutorA).expect(200)).body.match,
    ).toMatchObject({ payRate: 180_000 });

    // The free trial: a TRIAL Class, the Student in it; paid at the rank's rate in billing.
    const trial = await act(staff, id, 'trial').expect(200);
    expect(trial.body.status).toBe('TRIAL_SCHEDULED');
    const trialClassId = trial.body.matches[0].trialClassId as string;
    expect(trial.body.matches[0].trialClass).toMatchObject({
      id: trialClassId,
      name: 'Học thử Toán – Lê Minh Châu',
    });
    const cls = await prisma().class.findUniqueOrThrow({ where: { id: trialClassId } });
    expect(cls).toMatchObject({
      kind: 'TRIAL',
      tutorId: tutorA['x-user-id'],
      type: 'ONE_ON_ONE',
      feeType: 'PER_SESSION',
      feeAmount: 0,
      chargeAbsent: false,
    });
    const [created] = await outbox('ClassCreated', trialClassId);
    expect(created).toMatchObject({ kind: 'TRIAL', feeAmount: 0 });
    expect(created).not.toHaveProperty('trialPay');
    // The Admin may still change the hourly pay until the Student joins a Class.
    await payRate(admin, matchA.id, 190_000).expect(200);
    expect(await outbox('StudentEnrolled', trialClassId)).toEqual([
      expect.objectContaining({ studentId: f.studentId, status: 'ACTIVE', classKind: 'TRIAL' }),
    ]);
    // Never in the catalog, never enrolled into by hand, never changed.
    const listed = await http().get('/classes/catalog').set(f.student).expect(200);
    expect(listed.body.items.map((c: { id: string }) => c.id)).not.toContain(trialClassId);
    const byHand = await http()
      .post(`/classes/${trialClassId}/enrollments`)
      .set(staff)
      .send({ studentId: randomUUID() })
      .expect(422);
    expect(byHand.body.code).toBe('TRIAL_CLASS');
    await http().patch(`/classes/${trialClassId}`).set(staff).send({ feeAmount: 1 }).expect(422);
    // Nor closed on its own: that would strand the request in TRIAL_SCHEDULED.
    for (const who of [tutorA, staff]) {
      const close = await http().post(`/classes/${trialClassId}/close`).set(who).expect(422);
      expect(close.body.code).toBe('TRIAL_CLASS');
    }
    // The trial Tutor does not become one who "teaches" the Student.
    const tutors = await http().get(`/internal/students/${f.studentId}/tutors`).expect(200);
    expect(tutors.body.tutorIds).toEqual([]);

    // Assessment and fit only once a trial Session was taught.
    const assessment = { assessment: 'Mất gốc tam giác đồng dạng', plan: '12 buổi, 2 buổi/tuần' };
    expect((await act(tutorA, id, 'assessment', assessment).expect(409)).body.code).toBe(
      'TRIAL_NOT_HELD',
    );
    await act(f.student, id, 'feedback', { fit: 3 }).expect(409);
    await taught(trialClassId, tutorA['x-user-id']);
    await act(tutorB, id, 'assessment', assessment).expect(404); // not the chosen Tutor
    const assessed = await act(tutorA, id, 'assessment', assessment).expect(200);
    expect(assessed.body).toMatchObject({ status: 'TRIAL_DONE', match: assessment });
    await act(f.student, id, 'feedback', { fit: 6 }).expect(400);
    await act(f.student, id, 'feedback', { fit: 2, comment: 'Cô giảng nhanh quá' }).expect(200);
    await act(f.primary, id, 'feedback', { fit: 3 }).expect(200);
    await act(as('PARENT'), id, 'feedback', { fit: 5 }).expect(404);

    // After the trial, a regular Class of another Tutor is refused.
    const classOfB = await regularClass(tutorB);
    const wrong = await act(staff, id, 'enroll', { classId: classOfB.id }).expect(422);
    expect(wrong.body.code).toBe('NOT_THE_CHOSEN_TUTOR');

    // Switch Tutor: same request back to MATCHING, the trial Class closes.
    await act(staff, id, 'switch-tutor', {}).expect(400);
    const switched = await act(staff, id, 'switch-tutor', { reason: 'Học sinh chưa hợp' }).expect(
      200,
    );
    expect(switched.body.status).toBe('MATCHING');
    expect(switched.body.matches[0]).toMatchObject({
      status: 'ENDED',
      endReason: 'Học sinh chưa hợp',
    });
    expect((await prisma().class.findUniqueOrThrow({ where: { id: trialClassId } })).status).toBe(
      'CLOSED',
    );
    expect(await outbox('ClassClosed', trialClassId)).toHaveLength(1);
    // The centre's reason stays inside the centre: the family sees neither it nor the step note.
    const afterSwitch = (await http().get(`/learning-requests/${id}`).set(f.primary).expect(200))
      .body;
    expect(JSON.stringify(afterSwitch)).not.toContain('Học sinh chưa hợp');
    expect(afterSwitch.matches[0].endReason).toBeUndefined();
    // The Tutor whose match ended no longer reads the request.
    await http().get(`/learning-requests/${id}`).set(tutorA).expect(404);
    // The Tutor who already had a trial is not proposed again for it.
    await act(staff, id, 'matches', {
      tutors: [{ tutorId: tutorA['x-user-id'] }],
    }).expect(409);

    // Second round with Tutor C, proposed by an Admin who sets the pay at once.
    const second = await act(admin, id, 'matches', {
      tutors: [{ tutorId: tutorC['x-user-id'], payRate: 190_000 }],
    }).expect(200);
    const matchC = second.body.matches.find(
      (m: { tutorId: string }) => m.tutorId === tutorC['x-user-id'],
    );
    await act(f.primary, id, 'choose', { matchId: matchC.id }).expect(200);
    const trial2 = await act(staff, id, 'trial').expect(200);
    const trialC = trial2.body.matches.find((m: { id: string }) => m.id === matchC.id).trialClassId;
    await taught(trialC, tutorC['x-user-id']);
    await act(tutorC, id, 'assessment', assessment).expect(200);
    const classOfC = await regularClass(tutorC);
    const enrolled = await act(staff, id, 'enroll', { classId: classOfC.id }).expect(201);
    expect(enrolled.body.enrollment).toMatchObject({
      classId: classOfC.id,
      studentId: f.studentId,
      status: 'AWAITING_PAYMENT', // the usual enrollment: a Monthly Class waits for payment
    });
    expect(enrolled.body.request).toMatchObject({
      status: 'ENROLLED',
      enrollmentId: enrolled.body.enrollment.id,
    });
    expect((await prisma().class.findUniqueOrThrow({ where: { id: trialC } })).status).toBe(
      'CLOSED',
    );
    // The Admin's hourly pay of the assignment becomes the Class's (docs/11 §1).
    expect(await outbox('ClassPayRateSet', classOfC.id)).toEqual([
      expect.objectContaining({
        tutorId: tutorC['x-user-id'],
        ratePerHour: 190_000,
        setBy: admin['x-user-id'],
      }),
    ]);
    await act(f.primary, id, 'cancel', { reason: 'đổi ý' }).expect(409);

    // Every step: who did it and when.
    const final = (await http().get(`/learning-requests/${id}`).set(staff).expect(200)).body;
    expect(final.steps.map((s: { to: string }) => s.to)).toEqual([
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
    expect(final.steps[0]).toMatchObject({ actorRole: 'PARENT', actorId: f.primary['x-user-id'] });
    expect(final.matches.map((m: { status: string }) => m.status)).toEqual([
      'ENDED',
      'NOT_CHOSEN',
      'ENROLLED',
    ]);
    expect(final.matches[0].feedback.map((x: { fit: number }) => x.fit).sort()).toEqual([2, 3]);

    // Change records for the request's steps.
    const audit = await env.db.query(
      `SELECT DISTINCT action FROM audit_log WHERE action LIKE 'learning-request.%' OR action LIKE 'trial-%'`,
    );
    expect(audit.rows.map((r) => r.action).sort()).toEqual([
      'learning-request.choose',
      'learning-request.create',
      'learning-request.enroll',
      'learning-request.propose',
      'learning-request.switch-tutor',
      'learning-request.take',
      'learning-request.trial',
      'trial-assessment.save',
      'trial-feedback.save',
    ]);
  });

  it('a minor without a primary Parent takes a free trial, but a paid Class still needs one', async () => {
    const f = family({ guardianRequired: true });
    const made = await http()
      .post('/learning-requests')
      .set(staff)
      .send({ studentId: f.studentId, subject: 'Vật lý', grade: 9 })
      .expect(201);
    const id = made.body.id as string;
    await act(staff, id, 'take').expect(200);
    const p = await act(admin, id, 'matches', {
      tutors: [{ tutorId: tutorB['x-user-id'], payRate: 150_000 }],
    }).expect(200);
    // Staff record the family's choice when they tell the centre.
    await act(staff, id, 'choose', { matchId: p.body.matches[0].id }).expect(200);
    const trial = await act(staff, id, 'trial').expect(200);
    expect(trial.body.status).toBe('TRIAL_SCHEDULED');
    await taught(trial.body.matches[0].trialClassId, tutorB['x-user-id']);
    await act(tutorB, id, 'assessment', { assessment: 'Khá', plan: '8 buổi' }).expect(200);
    const paid = await regularClass(tutorB, { subject: 'Vật lý' });
    const refused = await act(staff, id, 'enroll', { classId: paid.id }).expect(422);
    expect(refused.body.code).toBe('GUARDIAN_REQUIRED');
    expect((await http().get(`/learning-requests/${id}`).set(staff).expect(200)).body.status).toBe(
      'TRIAL_DONE',
    );
  });

  it('scenario 1 and cancelling: an adult asks for a named Tutor, then cancels', async () => {
    const f = family({ minor: false });
    await http()
      .post('/learning-requests')
      .set(f.student)
      .send({ studentId: f.studentId, tutorId: unverified['x-user-id'], subject: 'Toán' })
      .expect(404);
    const made = await http()
      .post('/learning-requests')
      .set(f.student)
      .send({ studentId: f.studentId, tutorId: tutorA['x-user-id'], subject: 'Toán' })
      .expect(201);
    const id = made.body.id as string;
    await act(staff, id, 'take').expect(200);
    const p = await act(admin, id, 'matches', {
      tutors: [{ tutorId: tutorA['x-user-id'], payRate: 200_000 }],
    }).expect(200);
    // An adult Student decides for themselves.
    await act(f.student, id, 'choose', { matchId: p.body.matches[0].id }).expect(200);
    const trial = await act(staff, id, 'trial').expect(200);
    const trialClassId = trial.body.matches[0].trialClassId;
    await act(as('STUDENT'), id, 'cancel', { reason: 'x' }).expect(404);
    const cancelled = await act(f.student, id, 'cancel', { reason: 'Đã tìm được lớp khác' }).expect(
      200,
    );
    expect(cancelled.body).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'Đã tìm được lớp khác',
    });
    expect(cancelled.body.matches[0].status).toBe('ENDED');
    expect((await prisma().class.findUniqueOrThrow({ where: { id: trialClassId } })).status).toBe(
      'CLOSED',
    );
    await act(staff, id, 'take').expect(409);
  });

  it('scenario 1 with a catalog Class: Staff check and enroll straight away', async () => {
    const f = family({ guardianRequired: false });
    const cls = await regularClass(tutorA, { feeType: 'PER_SESSION', feeAmount: 200_000 });
    const made = await http()
      .post('/learning-requests')
      .set(f.primary)
      .send({ studentId: f.studentId, classId: cls.id })
      .expect(201);
    expect(made.body).toMatchObject({ subject: 'Toán', class: { id: cls.id } });
    const done = await act(staff, made.body.id, 'enroll', { classId: cls.id }).expect(201);
    expect(done.body.enrollment.status).toBe('ACTIVE');
    expect(done.body.request.status).toBe('ENROLLED');
  });

  it('two enrolls at once: one wins, the other leaves no Enrollment and no event behind', async () => {
    const f = family({ guardianRequired: false });
    const made = await http()
      .post('/learning-requests')
      .set(staff)
      .send({ studentId: f.studentId, subject: 'Sinh học' })
      .expect(201);
    const id = made.body.id as string;
    await act(staff, id, 'take').expect(200);
    const p = await act(admin, id, 'matches', {
      tutors: [{ tutorId: tutorA['x-user-id'], payRate: 170_000 }],
    }).expect(200);
    await act(staff, id, 'choose', { matchId: p.body.matches[0].id }).expect(200);
    const trial = await act(staff, id, 'trial').expect(200);
    await taught(trial.body.matches[0].trialClassId, tutorA['x-user-id']);
    await act(tutorA, id, 'assessment', { assessment: 'Ổn', plan: '10 buổi' }).expect(200);
    const one = await regularClass(tutorA, { subject: 'Sinh học' });
    const two = await regularClass(tutorA, { subject: 'Sinh học' });

    const results = await Promise.all([
      act(staff, id, 'enroll', { classId: one.id }),
      act(staff, id, 'enroll', { classId: two.id }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const regular = await prisma().enrollment.findMany({
      where: { studentId: f.studentId, class: { kind: 'REGULAR' } },
    });
    expect(regular).toHaveLength(1);
    const final = (await http().get(`/learning-requests/${id}`).set(staff).expect(200)).body;
    expect(final.enrollmentId).toBe(regular[0].id);
    // Only the winner's StudentEnrolled (so only one enrollment invoice in billing).
    const loser = regular[0].classId === one.id ? two.id : one.id;
    expect(await outbox('StudentEnrolled', loser)).toEqual([]);
  });
});
