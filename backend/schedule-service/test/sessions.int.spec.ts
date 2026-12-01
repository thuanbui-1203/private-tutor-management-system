/**
 * Integration tests for #14 (Session lifecycle) against a throwaway database and a fake
 * student-service. State diagram: docs/diagrams/09-state-lifecycle.puml (Session).
 *   docker compose up -d postgres && pnpm --filter @tms/schedule-service test:int
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { todayInVietnam, type AuthUser } from '@tms/common';
import { createEvent, type EventData, type EventType } from '@tms/contracts';
import { PrismaService } from '../src/prisma/prisma.service';
import { addDays, toInstant } from '../src/schedules/calendar';
import { RosterService } from '../src/schedules/roster.service';
import { SchedulesService } from '../src/schedules/schedules.service';
import { SessionsService } from '../src/sessions/sessions.service';
import { as, createTestDb, type TestDb } from './support';

const HOUR = 3_600_000;

describe('Schedule: Session lifecycle, cancellations and Makeup sessions (#14)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fakeStudents: Server;
  /** `${studentId}:${userId}` → relation. */
  const relations = new Map<string, string>();
  let tutor = as('TUTOR');
  beforeEach(() => {
    tutor = as('TUTOR');
  });

  beforeAll(async () => {
    env = await createTestDb('schedule_sess_it');
    fakeStudents = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const [, , , id] = url.pathname.split('/'); // /internal/students/{id}/access
      const userId = url.searchParams.get('userId')!;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          studentId: id,
          userId,
          relation: relations.get(`${id}:${userId}`) ?? null,
        }),
      );
    });
    await new Promise<void>((r) => fakeStudents.listen(0, '127.0.0.1', r));
    process.env.STUDENT_SERVICE_URL = `http://127.0.0.1:${(fakeStudents.address() as AddressInfo).port}`;
    const { AppModule } = await import('../src/app.module');
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await env?.close();
    await new Promise((r) => fakeStudents?.close(r));
  });

  const http = () => request(app.getHttpServer());
  const sessions = () => app.get(SessionsService);
  async function deliver<T extends EventType>(
    type: T,
    data: EventData<T>,
    handler: (e: never, tx: never) => Promise<void>,
  ) {
    const event = createEvent(type, data, { correlationId: randomUUID() });
    await app.get(PrismaService).$transaction((tx) => handler(event as never, tx as never));
  }
  async function knownClass(owner = tutor) {
    const classId = randomUUID();
    await deliver(
      'ClassCreated',
      {
        classId,
        tutorId: owner['x-user-id'],
        feeType: 'PER_SESSION',
        feeAmount: 200000,
        chargeAbsent: true,
        effectiveFrom: '2026-11',
      },
      (e, tx) => app.get(RosterService).onClass(e, tx),
    );
    return classId;
  }
  async function enroll(classId: string, studentId = randomUUID(), joinedAt = todayInVietnam()) {
    await deliver(
      'StudentEnrolled',
      {
        enrollmentId: randomUUID(),
        classId,
        studentId,
        studentName: 'An',
        feeType: 'PER_SESSION',
        status: 'ACTIVE',
        joinedAt,
      },
      (e, tx) => app.get(RosterService).onEnrolled(e, tx),
    );
    return studentId;
  }
  /** A Session at any instant (past ones included), bypassing the API's future-only rule. */
  async function sessionAt(classId: string, startsAt: Date, minutes = 90, owner = tutor) {
    const vn = new Date(startsAt.getTime() + 7 * HOUR).toISOString();
    const end = new Date(startsAt.getTime() + minutes * 60_000 + 7 * HOUR).toISOString();
    const s = await app.get(PrismaService).$transaction((tx) =>
      app.get(SchedulesService).createSession(
        tx,
        { classId, tutorId: owner['x-user-id'] },
        {
          date: vn.slice(0, 10),
          startTime: vn.slice(11, 16),
          endTime: end.slice(11, 16),
          startsAt,
          endsAt: new Date(startsAt.getTime() + minutes * 60_000),
        },
      ),
    );
    return s.id;
  }
  const status = async (id: string) =>
    (await env.db.query('SELECT status FROM sessions WHERE id = $1', [id])).rows[0]?.status;
  const events = async (type: string, key: string, value: string) =>
    (
      await env.db.query(
        `SELECT payload->'data' AS data FROM outbox_events WHERE event_type = $1 AND payload->'data'->>$2 = $3`,
        [type, key, value],
      )
    ).rows.map((r) => r.data);
  const inDays = (n: number) => addDays(todayInVietnam(), n);
  const me = () => ({ id: tutor['x-user-id'], role: 'TUTOR' }) as AuthUser;

  it('creates a one-off Session with SessionScheduled + roster; refuses the past and overlaps', async () => {
    const classId = await knownClass();
    const studentId = await enroll(classId);
    const body = { classId, date: inDays(10), startTime: '18:00', endTime: '19:30' };
    const res = await http().post('/sessions').set(tutor).send(body).expect(201);
    expect(res.body).toMatchObject({ status: 'SCHEDULED', date: inDays(10), makeupOf: null });
    expect(res.body.startsAt).toBe(toInstant(inDays(10), '18:00').toISOString());
    const [scheduled] = await events('SessionScheduled', 'sessionId', res.body.id);
    expect(scheduled.studentIds).toEqual([studentId]);
    // The whole state for the catalog and the Tutor directory copies (docs/08 §4.1).
    expect(await events('SessionChanged', 'sessionId', res.body.id)).toEqual([
      {
        sessionId: res.body.id,
        classId,
        tutorId: tutor['x-user-id'],
        startAt: res.body.startsAt,
        endAt: res.body.endsAt,
        status: 'SCHEDULED',
        presentStudentIds: [],
      },
    ]);

    // BR-SC-01, also across the Tutor's other Classes; back-to-back is fine.
    const other = await knownClass();
    const clash = await http()
      .post('/sessions')
      .set(tutor)
      .send({ ...body, classId: other, startTime: '19:00', endTime: '20:00' })
      .expect(409);
    expect(clash.body.conflicts[0].conflictsWith.sessionId).toBe(res.body.id);
    await http()
      .post('/sessions')
      .set(tutor)
      .send({ ...body, classId: other, startTime: '19:30', endTime: '20:30' })
      .expect(201);

    await http()
      .post('/sessions')
      .set(tutor)
      .send({ ...body, date: inDays(-1) })
      .expect(422);
    await http()
      .post('/sessions')
      .set(tutor)
      .send({ ...body, startTime: '20:00', endTime: '19:00' })
      .expect(400);
    await http().post('/sessions').set(as('TUTOR')).send(body).expect(404); // not their class
    await http().post('/sessions').set(as('PARENT')).send(body).expect(403);
  });

  it('starts only from 15 minutes before the start until the end', async () => {
    const classId = await knownClass();
    const startsAt = new Date(Date.now() + 10 * 60_000);
    const id = await sessionAt(classId, startsAt);
    const svc = sessions();
    const at = (ms: number) => new Date(startsAt.getTime() + ms);
    await expect(svc.start(me(), id, at(-16 * 60_000))).rejects.toMatchObject({
      status: 422,
    });
    await expect(svc.start(me(), id, at(90 * 60_000))).rejects.toMatchObject({
      status: 422,
    });
    await http().post(`/sessions/${id}/start`).set(as('TUTOR')).expect(404); // someone else's
    const res = await http().post(`/sessions/${id}/start`).set(tutor).expect(200); // now = 10 min early
    expect(res.body.status).toBe('IN_PROGRESS');
    await http().post(`/sessions/${id}/start`).set(tutor).expect(409);
  });

  it('cancels with a reason: SessionCancelled, from SCHEDULED and IN_PROGRESS, not twice', async () => {
    const classId = await knownClass();
    const a = await sessionAt(classId, new Date(Date.now() + 5 * 24 * HOUR));
    await http().post(`/sessions/${a}/cancel`).set(tutor).send({ reason: ' ' }).expect(400);
    const res = await http()
      .post(`/sessions/${a}/cancel`)
      .set(tutor)
      .send({ reason: 'Giáo viên ốm' })
      .expect(200);
    expect(res.body).toMatchObject({ status: 'CANCELLED', cancelReason: 'Giáo viên ốm' });
    expect(await events('SessionCancelled', 'sessionId', a)).toEqual([
      { sessionId: a, reason: 'Giáo viên ốm', cancelledBy: tutor['x-user-id'] },
    ]);
    await http().post(`/sessions/${a}/cancel`).set(tutor).send({ reason: 'x' }).expect(409);
    expect(await events('SessionCancelled', 'sessionId', a)).toHaveLength(1);
    expect(
      (await events('SessionChanged', 'sessionId', a)).map((e: { status: string }) => e.status),
    ).toEqual(['CANCELLED']);

    const b = await sessionAt(classId, new Date(Date.now() - 5 * 60_000)); // under way
    await http().post(`/sessions/${b}/start`).set(tutor).expect(200);
    await http().post(`/sessions/${b}/cancel`).set(tutor).send({ reason: 'Mất điện' }).expect(200);
    expect(await status(b)).toBe('CANCELLED');
  });

  it('reschedules: old RESCHEDULED, new Session, exactly one SessionRescheduled and no SessionCancelled', async () => {
    const classId = await knownClass();
    const studentId = await enroll(classId);
    const old = await sessionAt(classId, toInstant(inDays(7), '19:00'));
    const res = await http()
      .post(`/sessions/${old}/reschedule`)
      .set(tutor)
      .send({ date: inDays(8), startTime: '19:15', endTime: '20:45' })
      .expect(200);
    expect(res.body.old).toMatchObject({ id: old, status: 'RESCHEDULED' });
    const moved = res.body.session;
    expect(moved).toMatchObject({ status: 'SCHEDULED', makeupOf: old, date: inDays(8) });
    expect(await status(old)).toBe('RESCHEDULED');

    expect(await events('SessionRescheduled', 'oldSessionId', old)).toEqual([
      {
        oldSessionId: old,
        newSessionId: moved.id,
        classId,
        newStartAt: toInstant(inDays(8), '19:15').toISOString(),
        studentIds: [studentId],
      },
    ]);
    expect(await events('SessionCancelled', 'sessionId', old)).toEqual([]);
    expect(await events('SessionScheduled', 'sessionId', moved.id)).toEqual([]);
    // The copies drop the old time and take the new one.
    expect(await events('SessionChanged', 'sessionId', old)).toMatchObject([
      { status: 'RESCHEDULED' },
    ]);
    expect(await events('SessionChanged', 'sessionId', moved.id)).toMatchObject([
      { status: 'SCHEDULED', startAt: toInstant(inDays(8), '19:15').toISOString() },
    ]);

    // Only a SCHEDULED Session moves; once moved it cannot move again.
    await http()
      .post(`/sessions/${old}/reschedule`)
      .set(tutor)
      .send({ date: inDays(9), startTime: '19:00', endTime: '20:00' })
      .expect(409);
  });

  it('reschedule passes the overlap check but may overlap the Session it replaces', async () => {
    const classId = await knownClass();
    const a = await sessionAt(classId, toInstant(inDays(7), '19:00'));
    const b = await sessionAt(classId, toInstant(inDays(7), '21:00'), 60);
    // Shift a by 30 minutes: overlaps only itself, which does not count.
    await http()
      .post(`/sessions/${a}/reschedule`)
      .set(tutor)
      .send({ date: inDays(7), startTime: '19:30', endTime: '21:00' })
      .expect(200);
    // Moving b onto the moved a is refused, and b is left untouched.
    const clash = await http()
      .post(`/sessions/${b}/reschedule`)
      .set(tutor)
      .send({ date: inDays(7), startTime: '20:00', endTime: '21:00' })
      .expect(409);
    expect(clash.body.conflicts).toHaveLength(1);
    expect(await status(b)).toBe('SCHEDULED');
    expect(await events('SessionRescheduled', 'oldSessionId', b)).toEqual([]);
    await http()
      .post(`/sessions/${b}/reschedule`)
      .set(tutor)
      .send({ date: inDays(7), startTime: '21:00', endTime: '22:00' })
      .expect(400); // same time
  });

  it('a Makeup session replaces a cancelled Session of the same Class, once', async () => {
    const classId = await knownClass();
    const original = await sessionAt(classId, toInstant(inDays(3), '19:00'));
    const makeup = {
      classId,
      date: inDays(4),
      startTime: '19:00',
      endTime: '20:30',
      makeupOf: original,
    };
    await http().post('/sessions').set(tutor).send(makeup).expect(422); // still SCHEDULED
    await http()
      .post(`/sessions/${original}/cancel`)
      .set(tutor)
      .send({ reason: 'Bận' })
      .expect(200);

    const otherClass = await knownClass();
    await http()
      .post('/sessions')
      .set(tutor)
      .send({ ...makeup, classId: otherClass })
      .expect(422);
    const res = await http().post('/sessions').set(tutor).send(makeup).expect(201);
    expect(res.body.makeupOf).toBe(original);
    expect(await events('SessionScheduled', 'sessionId', res.body.id)).toHaveLength(1);
    await http()
      .post('/sessions')
      .set(tutor)
      .send({ ...makeup, date: inDays(5) })
      .expect(409); // already made up

    // Cancelling the makeup frees the original for another one.
    await http()
      .post(`/sessions/${res.body.id}/cancel`)
      .set(tutor)
      .send({ reason: 'Bận' })
      .expect(200);
    await http()
      .post('/sessions')
      .set(tutor)
      .send({ ...makeup, date: inDays(5) })
      .expect(201);
  });

  it('marks Sessions MISSED 24h after their end without Attendance (BR-SC-06), and only those', async () => {
    const classId = await knownClass();
    const now = new Date();
    const stale = await sessionAt(classId, new Date(now.getTime() - 27 * HOUR)); // ended 25.5h ago
    const stuck = await sessionAt(classId, new Date(now.getTime() - 30 * HOUR));
    await env.db.query(`UPDATE sessions SET status = 'IN_PROGRESS' WHERE id = $1`, [stuck]);
    const recent = await sessionAt(classId, new Date(now.getTime() - 20 * HOUR)); // ended 18.5h ago
    const cancelled = await sessionAt(classId, new Date(now.getTime() - 50 * HOUR));
    await env.db.query(`UPDATE sessions SET status = 'CANCELLED' WHERE id = $1`, [cancelled]);

    expect(await sessions().markMissed(now)).toBeGreaterThanOrEqual(2);
    expect(await status(stale)).toBe('MISSED');
    expect(await status(stuck)).toBe('MISSED');
    expect(await status(recent)).toBe('SCHEDULED');
    expect(await status(cancelled)).toBe('CANCELLED');
    expect(await sessions().markMissed(now)).toBe(0); // idempotent

    // MISSED: cannot start or move; can be cancelled ("không dạy") within 48h of the end …
    await http().post(`/sessions/${stale}/start`).set(tutor).expect(409);
    await http()
      .post(`/sessions/${stale}/reschedule`)
      .set(tutor)
      .send({ date: inDays(2), startTime: '19:00', endTime: '20:00' })
      .expect(409);
    await http()
      .post(`/sessions/${stale}/cancel`)
      .set(tutor)
      .send({ reason: 'Không dạy' })
      .expect(200);
    // … and is locked after that (BR-SC-09).
    const old = await sessionAt(classId, new Date(now.getTime() - 60 * HOUR));
    await sessions().markMissed(now);
    await http()
      .post(`/sessions/${old}/cancel`)
      .set(tutor)
      .send({ reason: 'Không dạy' })
      .expect(422);
    // A MISSED Session can be made up.
    await http()
      .post('/sessions')
      .set(tutor)
      .send({ classId, date: inDays(2), startTime: '07:00', endTime: '08:00', makeupOf: old })
      .expect(201);
  });

  it('lists Sessions by role: Tutor own, Parent / Student only while the Student was enrolled', async () => {
    const classId = await knownClass();
    const mine = await sessionAt(classId, toInstant(inDays(2), '19:00'));
    const later = await sessionAt(classId, toInstant(inDays(20), '19:00'));
    const otherTutor = as('TUTOR');
    const theirs = await sessionAt(
      await knownClass(otherTutor),
      toInstant(inDays(2), '19:00'),
      90,
      otherTutor,
    );

    const own = await http()
      .get('/sessions')
      .query({ to: inDays(25) })
      .set(tutor)
      .expect(200);
    expect(own.body.map((s: { id: string }) => s.id)).toEqual([mine, later]);
    const filtered = await http()
      .get('/sessions')
      .query({ from: inDays(1), to: inDays(3), classId })
      .set(tutor)
      .expect(200);
    expect(filtered.body.map((s: { id: string }) => s.id)).toEqual([mine]);
    const admin = await http()
      .get('/sessions')
      .query({ to: inDays(25) })
      .set(as('ADMIN'))
      .expect(200);
    expect(admin.body.map((s: { id: string }) => s.id)).toEqual(
      expect.arrayContaining([mine, theirs]),
    );

    // The Student joined in 10 days: they see the later Session only.
    const studentId = await enroll(classId, randomUUID(), inDays(10));
    const parent = as('PARENT');
    relations.set(`${studentId}:${parent['x-user-id']}`, 'primary-parent');
    const seen = await http()
      .get('/sessions')
      .query({ studentId, to: inDays(25) })
      .set(parent)
      .expect(200);
    expect(seen.body.map((s: { id: string }) => s.id)).toEqual([later]);
    expect(JSON.stringify(seen.body)).not.toContain(studentId); // no roster data (BR-SC-10)

    await http().get('/sessions').set(parent).expect(400); // studentId required
    await http().get('/sessions').query({ studentId }).set(as('PARENT')).expect(404); // not theirs
    await http()
      .get('/sessions')
      .query({ from: inDays(0), to: inDays(120) })
      .set(tutor)
      .expect(400); // range cap
  });

  /** Change records of one entity (ADR-0005), oldest first. */
  const changeRecords = async (entityId: string) =>
    (
      await env.db.query(
        `SELECT actor_id, actor_role, correlation_id, action, changes
           FROM audit_log WHERE entity_id = $1 ORDER BY occurred_at, id`,
        [entityId],
      )
    ).rows;

  it('Change records for start and cancel; a refused cancel leaves none', async () => {
    const classId = await knownClass();
    const id = await sessionAt(classId, new Date(Date.now() - 5 * 60_000)); // under way
    await http().post(`/sessions/${id}/start`).set(tutor).expect(200);
    await http().post(`/sessions/${id}/cancel`).set(tutor).send({ reason: 'Mất điện' }).expect(200);
    await http().post(`/sessions/${id}/cancel`).set(tutor).send({ reason: 'again' }).expect(409);

    const records = await changeRecords(id);
    expect(records.map((r) => [r.action, r.actor_id, r.actor_role])).toEqual([
      ['session.start', tutor['x-user-id'], 'TUTOR'],
      ['session.cancel', tutor['x-user-id'], 'TUTOR'],
    ]);
    expect(records[1].changes).toEqual({
      status: { from: 'IN_PROGRESS', to: 'CANCELLED' },
      cancelReason: { to: 'Mất điện' },
    });
  });
  describe('Join / Start / End presses and who cancelled (docs/11 §4.2, #98)', () => {
    const row = async (id: string) =>
      (
        await env.db.query(
          `SELECT status, joined_at, started_at, ended_at, cancelled_at, cancelled_by, cancelled_by_role
             FROM sessions WHERE id = $1`,
          [id],
        )
      ).rows[0];

    it("join: only the Session's own Tutor, inside the window, first press kept, no event", async () => {
      const classId = await knownClass();
      const startsAt = new Date(Date.now() + 10 * 60_000);
      const id = await sessionAt(classId, startsAt);
      const svc = sessions();
      const at = (ms: number) => new Date(startsAt.getTime() + ms);
      await expect(svc.join(me(), id, at(-16 * 60_000))).rejects.toMatchObject({ status: 422 });
      await expect(svc.join(me(), id, at(90 * 60_000))).rejects.toMatchObject({ status: 422 });
      await http().post(`/sessions/${id}/join`).set(as('TUTOR')).expect(404); // someone else's
      await http().post(`/sessions/${id}/join`).set(as('STAFF')).expect(403); // never on their behalf
      await http().post(`/sessions/${id}/join`).set(as('ADMIN')).expect(404); // not their Session

      const first = await http().post(`/sessions/${id}/join`).set(tutor).expect(200);
      expect(first.body.status).toBe('SCHEDULED'); // joining does not start the Session
      expect(first.body.joinedAt).not.toBeNull();
      const again = await http().post(`/sessions/${id}/join`).set(tutor).expect(200);
      expect(again.body.joinedAt).toBe(first.body.joinedAt);
      expect((await changeRecords(id)).map((r) => r.action)).toEqual(['session.join']);
      expect(await events('SessionChanged', 'sessionId', id)).toEqual([]);
    });

    it('start records startedAt and publishes it; end records endedAt once, status unchanged', async () => {
      const classId = await knownClass();
      const startsAt = new Date(Date.now() - 20 * 60_000);
      const id = await sessionAt(classId, startsAt);
      await http().post(`/sessions/${id}/end`).set(tutor).expect(409); // not started
      const started = await http().post(`/sessions/${id}/start`).set(tutor).expect(200);
      expect(started.body).toMatchObject({ status: 'IN_PROGRESS', endedAt: null });
      expect(started.body.startedAt).not.toBeNull();
      await http().post(`/sessions/${id}/start`).set(tutor).expect(409);

      await http().post(`/sessions/${id}/end`).set(as('TUTOR')).expect(404);
      const ended = await http().post(`/sessions/${id}/end`).set(tutor).expect(200);
      expect(ended.body.status).toBe('IN_PROGRESS'); // Attendance still completes it
      expect(ended.body.startedAt).toBe(started.body.startedAt);
      expect(ended.body.endedAt).not.toBeNull();
      await http().post(`/sessions/${id}/end`).set(tutor).expect(409); // once

      const changed = await events('SessionChanged', 'sessionId', id);
      expect(changed).toMatchObject([
        { status: 'IN_PROGRESS', startedAt: started.body.startedAt },
        {
          status: 'IN_PROGRESS',
          startedAt: started.body.startedAt,
          endedAt: ended.body.endedAt,
        },
      ]);
      expect(changed[0]).not.toHaveProperty('endedAt');
      expect((await changeRecords(id)).map((r) => [r.action, r.changes])).toEqual([
        [
          'session.start',
          {
            status: { from: 'SCHEDULED', to: 'IN_PROGRESS' },
            startedAt: { to: started.body.startedAt },
          },
        ],
        ['session.end', { endedAt: { to: ended.body.endedAt } }],
      ]);
    });

    it('Attendance taken before Start: start only records the time, still inside the window', async () => {
      const classId = await knownClass();
      const startsAt = new Date(Date.now() - 30 * 60_000);
      const id = await sessionAt(classId, startsAt);
      const studentId = randomUUID();
      await env.db.query(`UPDATE sessions SET status = 'COMPLETED' WHERE id = $1`, [id]);
      await env.db.query(
        `INSERT INTO attendances (session_id, student_id, status, recorded_by, updated_at)
         VALUES ($1, $2, 'PRESENT', $3, now())`,
        [id, studentId, tutor['x-user-id']],
      );
      const res = await http().post(`/sessions/${id}/start`).set(tutor).expect(200);
      expect(res.body.status).toBe('COMPLETED');
      expect(res.body.startedAt).not.toBeNull();
      await http().post(`/sessions/${id}/start`).set(tutor).expect(409);
      await http().post(`/sessions/${id}/end`).set(tutor).expect(200);
      // The COMPLETED Session's SessionChanged keeps who was there.
      const changed = await events('SessionChanged', 'sessionId', id);
      expect(changed.map((e: { presentStudentIds: string[] }) => e.presentStudentIds)).toEqual([
        [studentId],
        [studentId],
      ]);

      // After the end, a forgotten Start can no longer be filled in.
      const late = await sessionAt(classId, new Date(Date.now() - 3 * HOUR));
      await env.db.query(`UPDATE sessions SET status = 'COMPLETED' WHERE id = $1`, [late]);
      await http().post(`/sessions/${late}/start`).set(tutor).expect(422);
    });

    it('end is refused more than 24 hours after the scheduled end', async () => {
      const classId = await knownClass();
      const startsAt = new Date(Date.now() - 10 * 60_000);
      const id = await sessionAt(classId, startsAt, 60);
      await http().post(`/sessions/${id}/start`).set(tutor).expect(200);
      await expect(
        sessions().end(me(), id, new Date(startsAt.getTime() + 60 * 60_000 + 25 * HOUR)),
      ).rejects.toMatchObject({ status: 422 });
      expect((await row(id)).ended_at).toBeNull();
    });

    it('cancel records when and by whom (role kept for LATE_CANCEL)', async () => {
      const classId = await knownClass();
      const a = await sessionAt(classId, new Date(Date.now() + 2 * HOUR));
      await http().post(`/sessions/${a}/cancel`).set(tutor).send({ reason: 'Ốm' }).expect(200);
      const r = await row(a);
      expect(r).toMatchObject({
        status: 'CANCELLED',
        cancelled_by: tutor['x-user-id'],
        cancelled_by_role: 'TUTOR',
      });
      expect(Math.abs(new Date(r.cancelled_at).getTime() - Date.now())).toBeLessThan(60_000);

      const staff = as('STAFF');
      const b = await sessionAt(classId, new Date(Date.now() + 5 * HOUR));
      await http()
        .post(`/sessions/${b}/cancel`)
        .set(staff)
        .send({ reason: 'Gia đình báo' })
        .expect(200);
      expect(await row(b)).toMatchObject({
        cancelled_by: staff['x-user-id'],
        cancelled_by_role: 'STAFF',
      });
      // tutor-service tells a leave from a late cancel with these (docs/11 §5).
      const changed = await events('SessionChanged', 'sessionId', a);
      expect(changed.at(-1)).toMatchObject({ status: 'CANCELLED', cancelledByRole: 'TUTOR' });
      expect(changed.at(-1).cancelledAt).toBe(new Date(r.cancelled_at).toISOString());
    });

    it('ClassTutorChanged moves future Sessions to the new Tutor, not taught ones (BR-CL-08)', async () => {
      const classId = await knownClass();
      const past = await sessionAt(classId, new Date(Date.now() - 5 * HOUR));
      const next = await sessionAt(classId, new Date(Date.now() + 30 * HOUR));
      const newTutor = randomUUID();
      await deliver(
        'ClassTutorChanged',
        { classId, fromTutorId: tutor['x-user-id'], toTutorId: newTutor, changedBy: randomUUID() },
        (e, tx) => app.get(RosterService).onTutorChanged(e, tx),
      );
      const { rows } = await env.db.query(
        `SELECT id::text, tutor_id::text FROM sessions WHERE id = ANY($1::uuid[])`,
        [[past, next]],
      );
      const byId = new Map(rows.map((x) => [x.id, x.tutor_id]));
      expect(byId.get(past)).toBe(tutor['x-user-id']);
      expect(byId.get(next)).toBe(newTutor);
      const changed = await events('SessionChanged', 'sessionId', next);
      expect(changed.at(-1)).toMatchObject({ tutorId: newTutor });
    });
  });
});
