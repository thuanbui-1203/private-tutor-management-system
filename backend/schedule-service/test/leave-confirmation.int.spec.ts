/**
 * docs/08 P6 (§5.2, C4–C6) against a throwaway database and a fake student-service: leave requests
 * decide EXCUSED / ABSENT at the start, a minor's own request needs the primary Parent, and a taught
 * Session is confirmed or disputed by the family within 48 hours (SessionReviewChanged for billing),
 * with the Tutor's rating moderated by Staff.
 *   docker compose up -d postgres && pnpm --filter @tms/schedule-service test:int
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { AuthUser } from '@tms/common';
import { createEvent, type EventData, type EventType } from '@tms/contracts';
import { AttendanceService } from '../src/attendance/attendance.service';
import { ConfirmationsService } from '../src/family/confirmations.service';
import { ReviewsService } from '../src/family/reviews.service';
import { LeaveService } from '../src/family/leave.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { addDays } from '../src/schedules/calendar';
import { RosterService } from '../src/schedules/roster.service';
import { SchedulesService } from '../src/schedules/schedules.service';
import { as, createTestDb, type TestDb } from './support';

const HOUR = 3_600_000;
const local = (d: Date) => new Date(d.getTime() + 7 * HOUR).toISOString();

describe('Schedule: leave requests and session confirmation (docs/08 P6)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fakeStudents: Server;
  /** `${studentId}:${userId}` → relation. */
  const relations = new Map<string, string>();
  const minors = new Set<string>();
  const tutor = as('TUTOR');
  const staff = as('STAFF');
  const legacySession = randomUUID();
  /** A leave request and a confirmation made before the activity events (docs/10). */
  const old = { leave: randomUUID(), confirmation: randomUUID(), session: randomUUID() };

  beforeAll(async () => {
    env = await createTestDb('schedule_p6_it', {
      // docs/10: existing leave requests and confirmations are published once by the migration.
      '20261130100000_activity_events': async (db) => {
        await db.query(
          `INSERT INTO sessions (id, class_id, tutor_id, date, start_time, end_time, starts_at, ends_at, status, updated_at)
           VALUES ($1, $2, $3, '2026-11-02', '18:00', '19:30', '2026-11-02T11:00:00Z', '2026-11-02T12:30:00Z', 'COMPLETED', now())`,
          [old.session, randomUUID(), randomUUID()],
        );
        const studentId = randomUUID();
        await db.query(
          `INSERT INTO leave_requests (id, session_id, class_id, student_id, reason, status, late, submitted_by, submitted_role, submitted_at, updated_at)
           SELECT $1, id, class_id, $2, 'Ốm', 'ACCEPTED', false, $3, 'PARENT', '2026-10-30T02:00:00Z', now()
             FROM sessions WHERE id = $4`,
          [old.leave, studentId, randomUUID(), old.session],
        );
        await db.query(
          `INSERT INTO session_confirmations (id, session_id, class_id, tutor_id, student_id, status, opened_at, due_at, updated_at)
           SELECT $1, id, class_id, tutor_id, $2, 'DISPUTED', '2026-11-02T13:00:00Z', '2026-11-04T13:00:00Z', now()
             FROM sessions WHERE id = $3`,
          [old.confirmation, studentId, old.session],
        );
      },
      // A Session taught before P6: CLEARED by the migration, with an event for billing.
      '20261129400000_leave_confirmation': async (db) => {
        await db.query(
          `INSERT INTO sessions (id, class_id, tutor_id, date, start_time, end_time, starts_at, ends_at, status, updated_at)
           VALUES ($1, $2, $3, '2026-10-01', '18:00', '19:30', '2026-10-01T11:00:00Z', '2026-10-01T12:30:00Z', 'COMPLETED', now())`,
          [legacySession, randomUUID(), randomUUID()],
        );
        await db.query(
          `INSERT INTO attendances (session_id, student_id, status, recorded_by, updated_at)
           VALUES ($1, $2, 'PRESENT', $3, now())`,
          [legacySession, randomUUID(), randomUUID()],
        );
      },
    });
    fakeStudents = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const [, , , id, what] = url.pathname.split('/'); // /internal/students/{id}[/access]
      res.writeHead(200, { 'content-type': 'application/json' });
      if (what === 'access') {
        const userId = url.searchParams.get('userId')!;
        res.end(
          JSON.stringify({
            studentId: id,
            userId,
            relation: relations.get(`${id}:${userId}`) ?? null,
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          id,
          fullName: 'Học sinh',
          status: 'ACTIVE',
          payerContact: { name: 'Lan', email: 'lan@example.com' },
          minor: minors.has(id),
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
  const prisma = () => app.get(PrismaService);
  const me = (h: Record<string, string>) =>
    ({ id: h['x-user-id'], role: h['x-user-role'] }) as AuthUser;

  async function deliver<T extends EventType>(
    type: T,
    data: EventData<T>,
    handler: (e: never, tx: never) => Promise<void>,
    occurredAt?: Date,
  ) {
    const event = createEvent(type, data, { correlationId: randomUUID(), occurredAt });
    await prisma().$transaction((tx) => handler(event as never, tx as never));
  }

  /** A Class with one Student (and their family) on the Roster, and a Session at `startsAt`. */
  async function setup(startsAt: Date, { minor = true } = {}) {
    const classId = randomUUID();
    await deliver(
      'ClassCreated',
      {
        classId,
        tutorId: tutor['x-user-id'],
        feeType: 'PER_SESSION',
        feeAmount: 200000,
        chargeAbsent: true,
        effectiveFrom: '2026-11',
      },
      (e, tx) => app.get(RosterService).onClass(e, tx),
    );
    const endsAt = new Date(startsAt.getTime() + 90 * 60_000);
    const s = await prisma().$transaction((tx) =>
      app.get(SchedulesService).createSession(
        tx,
        { classId, tutorId: tutor['x-user-id'] },
        {
          date: local(startsAt).slice(0, 10),
          startTime: local(startsAt).slice(11, 16),
          endTime: local(endsAt).slice(11, 16),
          startsAt,
          endsAt,
        },
      ),
    );
    const studentId = randomUUID();
    await deliver(
      'StudentEnrolled',
      {
        enrollmentId: randomUUID(),
        classId,
        studentId,
        studentName: 'Nguyễn An',
        feeType: 'PER_SESSION',
        status: 'ACTIVE',
        joinedAt: addDays(local(startsAt).slice(0, 10), -30),
      },
      (e, tx) => app.get(RosterService).onEnrolled(e, tx),
    );
    const student = as('STUDENT');
    const parent = as('PARENT');
    const second = as('PARENT');
    relations.set(`${studentId}:${student['x-user-id']}`, 'self');
    relations.set(`${studentId}:${parent['x-user-id']}`, 'primary-parent');
    relations.set(`${studentId}:${second['x-user-id']}`, 'secondary-parent');
    if (minor) minors.add(studentId);
    return { classId, sessionId: s.id, studentId, student, parent, second, startsAt, endsAt };
  }
  type Setup = Awaited<ReturnType<typeof setup>>;

  const leave = (who: Record<string, string>, f: Setup, reason = 'Ốm') =>
    http()
      .post('/leave-requests')
      .set(who)
      .send({ sessionId: f.sessionId, studentId: f.studentId, reason });

  /** The Tutor records `status` after the start (the API only knows "now"). */
  const record = (f: Setup, status: string, actor = tutor) =>
    app
      .get(AttendanceService)
      .record(
        me(actor),
        f.sessionId,
        { records: [{ studentId: f.studentId, status: status as 'PRESENT' }] },
        new Date(f.startsAt.getTime() + 60_000),
      );
  const notes = (f: Setup, at = new Date()) =>
    deliver(
      'SessionNotesRecorded',
      { sessionId: f.sessionId, classId: f.classId },
      (e, tx) => app.get(ReviewsService).onNotes(e, tx),
      at,
    );
  const events = async (type: string, sessionId: string) =>
    (
      await env.db.query(
        `SELECT payload->'data' AS data FROM outbox_events WHERE event_type = $1 AND payload->'data'->>'sessionId' = $2 ORDER BY created_at`,
        [type, sessionId],
      )
    ).rows.map((r) => r.data);
  const confirmationOf = async (f: Setup) =>
    await prisma().sessionConfirmation.findFirstOrThrow({ where: { sessionId: f.sessionId } });

  // ---------------------------------------------------------------- leave requests

  it('C5: 24 hours or more ahead → EXCUSED, whatever the Tutor marks absent', async () => {
    const f = await setup(new Date(Date.now() + 30 * HOUR));
    const { body } = await leave(f.parent, f).expect(201);
    expect(body).toMatchObject({ status: 'ACCEPTED', late: false, attendance: 'EXCUSED' });
    await leave(f.second, f).expect(409); // one live request per Session and Student

    const sheet = await http().get(`/sessions/${f.sessionId}/attendance`).set(tutor).expect(200);
    expect(sheet.body.students[0].leave).toMatchObject({
      status: 'ACCEPTED',
      attendance: 'EXCUSED',
    });

    const saved = await record(f, 'ABSENT');
    expect(saved.records[0].status).toBe('EXCUSED');
    expect(await events('AttendanceRecorded', f.sessionId)).toEqual([
      expect.objectContaining({ studentId: f.studentId, status: 'EXCUSED' }),
    ]);
  });

  it('C4: less than 24 hours ahead → accepted but ABSENT (charged, not paid)', async () => {
    const f = await setup(new Date(Date.now() + 5 * HOUR));
    const { body } = await leave(f.second, f).expect(201); // a secondary Parent may send one
    expect(body).toMatchObject({ status: 'ACCEPTED', late: true, attendance: 'ABSENT' });
    const saved = await record(f, 'EXCUSED');
    expect(saved.records[0].status).toBe('ABSENT');
  });

  it('the Student came after all: the Tutor marks them PRESENT', async () => {
    const f = await setup(new Date(Date.now() + 5 * HOUR));
    await leave(f.parent, f).expect(201);
    expect((await record(f, 'PRESENT')).records[0].status).toBe('PRESENT');
  });

  it("a minor's own request waits for the primary Parent; confirmed in time it counts by when it was sent", async () => {
    const f = await setup(new Date(Date.now() + 30 * HOUR));
    const { body } = await leave(f.student, f).expect(201);
    expect(body).toMatchObject({ status: 'PENDING_PARENT', late: false, attendance: 'ABSENT' });
    await http().post(`/leave-requests/${body.id}/approve`).set(f.second).send({}).expect(403);
    await http().post(`/leave-requests/${body.id}/approve`).set(f.student).send({}).expect(403);
    const listed = await http()
      .get('/leave-requests')
      .query({ studentId: f.studentId })
      .set(f.parent)
      .expect(200);
    expect(listed.body).toEqual([
      expect.objectContaining({ id: body.id, status: 'PENDING_PARENT' }),
    ]);
    const ok = await http()
      .post(`/leave-requests/${body.id}/approve`)
      .set(f.parent)
      .send({ note: 'Đồng ý' })
      .expect(200);
    expect(ok.body).toMatchObject({ status: 'ACCEPTED', attendance: 'EXCUSED' });
    expect((await record(f, 'ABSENT')).records[0].status).toBe('EXCUSED');
  });

  it('C4: not confirmed by the start → ABSENT; the Parent cannot answer after the start', async () => {
    const f = await setup(new Date(Date.now() + 30 * HOUR));
    const { body } = await leave(f.student, f).expect(201);
    const after = new Date(f.startsAt.getTime() + 60_000);
    await expect(
      app.get(LeaveService).approve(me(f.parent), body.id, {}, after),
    ).rejects.toMatchObject({ status: 422 });
    expect((await record(f, 'EXCUSED')).records[0].status).toBe('ABSENT');
  });

  it('a rejected request leaves the Tutor to mark; an adult Student is accepted at once', async () => {
    const f = await setup(new Date(Date.now() + 30 * HOUR));
    const { body } = await leave(f.student, f).expect(201);
    await http()
      .post(`/leave-requests/${body.id}/reject`)
      .set(f.parent)
      .send({ note: 'Không' })
      .expect(200);
    expect((await record(f, 'PRESENT')).records[0].status).toBe('PRESENT');

    const adult = await setup(new Date(Date.now() + 30 * HOUR), { minor: false });
    const own = await leave(adult.student, adult).expect(201);
    expect(own.body).toMatchObject({ status: 'ACCEPTED', late: false });
    await http().post(`/leave-requests/${own.body.id}/cancel`).set(adult.student).expect(200);
    expect((await record(adult, 'ABSENT')).records[0].status).toBe('ABSENT');
  });

  it('refuses a request after the start, from outside the family, or for a Student not in the Class', async () => {
    const f = await setup(new Date(Date.now() - 10 * 60_000));
    await leave(f.parent, f).expect(422);
    const g = await setup(new Date(Date.now() + 30 * HOUR));
    await leave(as('PARENT'), g).expect(404);
    await leave(tutor, g).expect(403);
    await http()
      .post('/leave-requests')
      .set(g.parent)
      .send({ sessionId: f.sessionId, studentId: g.studentId, reason: 'x' })
      .expect(404);
    // The centre may note a family's call.
    await leave(staff, g).expect(201);
  });

  // ---------------------------------------------------------------- confirmation (C6)

  it('the window opens with both Attendance and notes; an adult Student confirms → CLEARED', async () => {
    const f = await setup(new Date(Date.now() - 2 * HOUR), { minor: false });
    await record(f, 'PRESENT');
    expect(await prisma().sessionConfirmation.count({ where: { sessionId: f.sessionId } })).toBe(0);
    await notes(f);
    await notes(f); // a redelivery changes nothing
    expect(await events('SessionReviewChanged', f.sessionId)).toEqual([
      expect.objectContaining({ status: 'AWAITING' }),
    ]);
    const list = await http()
      .get('/session-confirmations')
      .query({ studentId: f.studentId })
      .set(f.student)
      .expect(200);
    expect(list.body).toEqual([
      expect.objectContaining({
        status: 'PENDING',
        canRespond: true,
        canRate: true,
        attendance: 'PRESENT',
      }),
    ]);
    // The secondary Parent sees it but may not answer.
    const second = await http()
      .get('/session-confirmations')
      .query({ studentId: f.studentId })
      .set(f.second)
      .expect(200);
    expect(second.body[0]).toMatchObject({ canRespond: false });
    await http()
      .post(`/session-confirmations/${list.body[0].id}/confirm`)
      .set(f.second)
      .send({})
      .expect(403);

    await http()
      .post(`/session-confirmations/${list.body[0].id}/confirm`)
      .set(f.student)
      .send({})
      .expect(200);
    await http()
      .post(`/session-confirmations/${list.body[0].id}/dispute`)
      .set(f.student)
      .send({ reason: 'x' })
      .expect(409);
    expect((await events('SessionReviewChanged', f.sessionId)).map((e) => e.status)).toEqual([
      'AWAITING',
      'CLEARED',
    ]);
  });

  it('notes first, then Attendance, also opens it; a minor confirms only through the primary Parent', async () => {
    const f = await setup(new Date(Date.now() - 2 * HOUR));
    await notes(f);
    expect(await prisma().sessionConfirmation.count({ where: { sessionId: f.sessionId } })).toBe(0);
    await record(f, 'LATE');
    const c = await confirmationOf(f);
    await http().post(`/session-confirmations/${c.id}/confirm`).set(f.student).send({}).expect(403);
    await http().post(`/session-confirmations/${c.id}/confirm`).set(f.parent).send({}).expect(200);
  });

  it('a dispute holds the Session until Staff resolve it; upheld, the Attendance is corrected', async () => {
    const f = await setup(new Date(Date.now() - 2 * HOUR));
    await record(f, 'PRESENT');
    await notes(f);
    const c = await confirmationOf(f);
    await http()
      .post(`/session-confirmations/${c.id}/dispute`)
      .set(f.parent)
      .send({ reason: 'Con không đi học hôm đó' })
      .expect(200);
    expect((await events('SessionReviewChanged', f.sessionId)).at(-1).status).toBe('DISPUTED');
    // Auto-confirmation never settles a dispute.
    await app.get(ReviewsService).autoConfirm(new Date(Date.now() + 100 * HOUR));
    expect((await confirmationOf(f)).status).toBe('DISPUTED');

    const queue = await http()
      .get('/session-confirmations')
      .query({ status: 'DISPUTED' })
      .set(staff)
      .expect(200);
    expect(queue.body).toContainEqual(
      expect.objectContaining({
        id: c.id,
        studentName: 'Nguyễn An',
        disputeReason: 'Con không đi học hôm đó',
      }),
    );
    await http()
      .post(`/session-confirmations/${c.id}/resolve`)
      .set(tutor)
      .send({ decision: 'DISMISS', note: 'x' })
      .expect(403);
    await http()
      .post(`/session-confirmations/${c.id}/resolve`)
      .set(f.parent)
      .send({ decision: 'DISMISS', note: 'x' })
      .expect(403);
    const done = await http()
      .post(`/session-confirmations/${c.id}/resolve`)
      .set(staff)
      .send({ decision: 'UPHOLD', note: 'Đã kiểm tra với gia sư', attendance: 'ABSENT' })
      .expect(200);
    expect(done.body).toMatchObject({
      status: 'UPHELD',
      attendanceCorrected: { from: 'PRESENT', to: 'ABSENT' },
    });
    expect(await events('AttendanceCorrected', f.sessionId)).toEqual([
      expect.objectContaining({ oldStatus: 'PRESENT', newStatus: 'ABSENT' }),
    ]);
    expect((await events('SessionReviewChanged', f.sessionId)).at(-1).status).toBe('CLEARED');
    await http()
      .post(`/session-confirmations/${c.id}/resolve`)
      .set(staff)
      .send({ decision: 'DISMISS', note: 'x' })
      .expect(409);
  });

  it('48 hours without an answer → AUTO_CONFIRMED; answering afterwards is refused', async () => {
    const g = await setup(new Date(Date.now() - 2 * HOUR));
    await record(g, 'PRESENT');
    await notes(g);
    await app.get(ReviewsService).autoConfirm(new Date(Date.now() + 47 * HOUR));
    expect((await confirmationOf(g)).status).toBe('PENDING');
    expect(
      await app.get(ReviewsService).autoConfirm(new Date(Date.now() + 49 * HOUR)),
    ).toBeGreaterThanOrEqual(1);
    const gc = await confirmationOf(g);
    expect(gc.status).toBe('AUTO_CONFIRMED');
    expect((await events('SessionReviewChanged', g.sessionId)).at(-1).status).toBe('CLEARED');
    await http()
      .post(`/session-confirmations/${gc.id}/dispute`)
      .set(g.parent)
      .send({ reason: 'x' })
      .expect(409);
  });

  /** A later save of the sheet, inside the 48-hour edit window. */
  const correct = (f: Setup, status: string, actor = tutor, note?: string) =>
    app
      .get(AttendanceService)
      .record(
        me(actor),
        f.sessionId,
        { records: [{ studentId: f.studentId, status: status as 'PRESENT', note }] },
        new Date(f.startsAt.getTime() + 3 * HOUR),
      );

  it('C6: a Tutor correction after the family confirmed goes back to the family with a fresh 48 hours', async () => {
    const f = await setup(new Date(Date.now() - 2 * HOUR));
    await record(f, 'ABSENT');
    await notes(f);
    const c = await confirmationOf(f);
    await http().post(`/session-confirmations/${c.id}/confirm`).set(f.parent).send({}).expect(200);
    expect(
      (await prisma().session.findUniqueOrThrow({ where: { id: f.sessionId } })).reviewStatus,
    ).toBe('CLEARED');

    // A note alone changes nothing for the family.
    await correct(f, 'ABSENT', tutor, 'Báo muộn');
    expect((await confirmationOf(f)).status).toBe('CONFIRMED');

    const at = new Date(f.startsAt.getTime() + 3 * HOUR);
    const saved = await correct(f, 'PRESENT');
    expect(saved).toMatchObject({ corrected: true, records: [{ status: 'PRESENT' }] });
    const again = await confirmationOf(f);
    expect(again).toMatchObject({ status: 'PENDING', respondedAt: null, respondedBy: null });
    expect(again.dueAt.getTime()).toBe(at.getTime() + 48 * HOUR);
    expect(
      (await prisma().session.findUniqueOrThrow({ where: { id: f.sessionId } })).reviewStatus,
    ).toBe('AWAITING');
    expect((await events('SessionReviewChanged', f.sessionId)).map((e) => e.status)).toEqual([
      'AWAITING',
      'CLEARED',
      'AWAITING',
    ]);
    const audit = (
      await env.db.query(
        `SELECT changes FROM audit_log WHERE entity_id = $1 AND action = 'attendance.correct' ORDER BY occurred_at DESC, id DESC LIMIT 1`,
        [f.sessionId],
      )
    ).rows[0];
    expect(audit.changes.confirmationsReopened).toEqual({ to: [f.studentId] });

    // The family checks the change: here they dispute it, and the pay keeps waiting.
    await app
      .get(ConfirmationsService)
      .dispute(me(f.parent), c.id, { reason: 'Con nghỉ buổi đó' }, new Date(at.getTime() + HOUR));
    expect((await events('SessionReviewChanged', f.sessionId)).at(-1).status).toBe('DISPUTED');
  });

  it('an auto-confirmed Session also reopens when the Tutor changes a status', async () => {
    const f = await setup(new Date(Date.now() - 2 * HOUR));
    await record(f, 'PRESENT');
    await notes(f, new Date(Date.now() - 49 * HOUR));
    await app.get(ReviewsService).autoConfirm();
    expect((await confirmationOf(f)).status).toBe('AUTO_CONFIRMED');
    await correct(f, 'LATE');
    expect((await confirmationOf(f)).status).toBe('PENDING');
  });

  it('while Staff judge a dispute, and after they decide, only the centre changes that Attendance', async () => {
    const f = await setup(new Date(Date.now() - 2 * HOUR));
    await record(f, 'PRESENT');
    await notes(f);
    const c = await confirmationOf(f);
    await http()
      .post(`/session-confirmations/${c.id}/dispute`)
      .set(f.parent)
      .send({ reason: 'Con đến muộn 30 phút' })
      .expect(200);
    await expect(correct(f, 'LATE')).rejects.toMatchObject({
      status: 409,
      response: { code: 'ATTENDANCE_UNDER_REVIEW', studentIds: [f.studentId] },
    });
    await expect(correct(f, 'PRESENT', tutor, 'Đổi ghi chú')).rejects.toMatchObject({
      status: 409,
    });
    // Saving the sheet unchanged is fine (other Students on it may change).
    await expect(correct(f, 'PRESENT')).resolves.toMatchObject({ corrected: true });
    expect(
      (await prisma().attendance.findFirstOrThrow({ where: { sessionId: f.sessionId } })).status,
    ).toBe('PRESENT');
    expect((await confirmationOf(f)).status).toBe('DISPUTED');

    await http()
      .post(`/session-confirmations/${c.id}/resolve`)
      .set(staff)
      .send({ decision: 'UPHOLD', note: 'Đúng là muộn', attendance: 'LATE' })
      .expect(200);
    await expect(correct(f, 'PRESENT')).rejects.toMatchObject({ status: 409 });
    // The centre still may (it does not reopen the family's confirmation).
    await expect(correct(f, 'ABSENT', staff)).resolves.toMatchObject({ corrected: true });
    expect((await confirmationOf(f)).status).toBe('UPHELD');
  });

  it('a late leave the centre upheld as EXCUSED: the Tutor re-saves the group sheet unchanged and still marks the others', async () => {
    const f = await setup(new Date(Date.now() + 5 * HOUR));
    const other = randomUUID();
    await deliver(
      'StudentEnrolled',
      {
        enrollmentId: randomUUID(),
        classId: f.classId,
        studentId: other,
        studentName: 'Trần Bình',
        feeType: 'PER_SESSION',
        status: 'ACTIVE',
        joinedAt: addDays(local(f.startsAt).slice(0, 10), -30),
      },
      (e, tx) => app.get(RosterService).onEnrolled(e, tx),
    );
    const save = (mine: string, theirs: string, at: Date, actor = tutor) =>
      app.get(AttendanceService).record(
        me(actor),
        f.sessionId,
        {
          records: [
            { studentId: f.studentId, status: mine as 'PRESENT' },
            { studentId: other, status: theirs as 'PRESENT' },
          ],
        },
        at,
      );
    const statusOf = async (studentId: string) =>
      (
        await prisma().attendance.findUniqueOrThrow({
          where: { sessionId_studentId: { sessionId: f.sessionId, studentId } },
        })
      ).status;

    await leave(f.parent, f).expect(201); // late: ABSENT
    await save('EXCUSED', 'PRESENT', new Date(f.startsAt.getTime() + 60_000));
    expect(await statusOf(f.studentId)).toBe('ABSENT');
    await notes(f);
    const c = await prisma().sessionConfirmation.findFirstOrThrow({
      where: { sessionId: f.sessionId, studentId: f.studentId },
    });
    await http()
      .post(`/session-confirmations/${c.id}/dispute`)
      .set(f.parent)
      .send({ reason: 'Con ốm, đã báo nghỉ' })
      .expect(200);
    await http()
      .post(`/session-confirmations/${c.id}/resolve`)
      .set(staff)
      .send({ decision: 'UPHOLD', note: 'Có giấy khám bệnh', attendance: 'EXCUSED' })
      .expect(200);
    const sheet = await http().get(`/sessions/${f.sessionId}/attendance`).set(tutor).expect(200);
    expect(
      sheet.body.students.find((s: { studentId: string }) => s.studentId === f.studentId),
    ).toMatchObject({ status: 'EXCUSED', confirmation: { status: 'UPHELD' } });

    const later = new Date(f.startsAt.getTime() + 3 * HOUR);
    // The sheet as shown, saved unchanged: the leave does not turn Staff's EXCUSED into ABSENT.
    await expect(save('EXCUSED', 'PRESENT', later)).resolves.toBeDefined();
    expect(await statusOf(f.studentId)).toBe('EXCUSED');
    // The other Student on the same sheet can still be corrected.
    await expect(save('EXCUSED', 'LATE', later)).resolves.toMatchObject({ corrected: true });
    expect(await statusOf(other)).toBe('LATE');
    expect(await statusOf(f.studentId)).toBe('EXCUSED');
    expect(
      (await prisma().sessionConfirmation.findUniqueOrThrow({ where: { id: c.id } })).status,
    ).toBe('UPHELD');
    // A real change to the Student the centre decided is still refused.
    await expect(save('ABSENT', 'LATE', later)).rejects.toMatchObject({
      status: 409,
      response: { code: 'ATTENDANCE_UNDER_REVIEW', studentIds: [f.studentId] },
    });
    await expect(save('PRESENT', 'LATE', later)).rejects.toMatchObject({ status: 409 });
    expect(await statusOf(f.studentId)).toBe('EXCUSED');
    // The centre may still change it.
    await save('ABSENT', 'LATE', later, staff);
    expect(await statusOf(f.studentId)).toBe('ABSENT');
  });

  it("the class's own Tutor sees the family's reasons (leave, dispute); another Tutor gets 404", async () => {
    const f = await setup(new Date(Date.now() + 5 * HOUR));
    await leave(f.parent, f, 'Con đi khám bệnh').expect(201);
    const asTutor = await http().get(`/sessions/${f.sessionId}/attendance`).set(tutor).expect(200);
    expect(asTutor.body.students[0].leave).toMatchObject({
      late: true,
      reason: 'Con đi khám bệnh',
    });
    await http().get(`/sessions/${f.sessionId}/attendance`).set(as('TUTOR')).expect(404);
    const asStaff = await http().get(`/sessions/${f.sessionId}/attendance`).set(staff).expect(200);
    expect(asStaff.body.students[0].leave.reason).toBe('Con đi khám bệnh');

    const g = await setup(new Date(Date.now() - 2 * HOUR));
    await record(g, 'PRESENT');
    await notes(g);
    const c = await confirmationOf(g);
    await http()
      .post(`/session-confirmations/${c.id}/dispute`)
      .set(g.parent)
      .send({ reason: 'Gia sư dạy không đủ giờ' })
      .expect(200);
    const sheet = await http().get(`/sessions/${g.sessionId}/attendance`).set(tutor).expect(200);
    expect(sheet.body.students[0].confirmation).toMatchObject({
      status: 'DISPUTED',
      disputeReason: 'Gia sư dạy không đủ giờ',
    });
    await http().get(`/sessions/${g.sessionId}/attendance`).set(as('TUTOR')).expect(404);
    const forStaff = await http().get(`/sessions/${g.sessionId}/attendance`).set(staff).expect(200);
    expect(forStaff.body.students[0].confirmation.disputeReason).toBe('Gia sư dạy không đủ giờ');
  });

  it("a secondary Parent or the Student cannot withdraw someone else's leave request; the primary Parent can", async () => {
    const f = await setup(new Date(Date.now() + 30 * HOUR));
    const { body } = await leave(f.parent, f).expect(201);
    const seen = await http()
      .get('/leave-requests')
      .query({ studentId: f.studentId })
      .set(f.second)
      .expect(200);
    expect(seen.body[0]).toMatchObject({ id: body.id, canCancel: false });
    await http().post(`/leave-requests/${body.id}/cancel`).set(f.second).expect(403);
    await http().post(`/leave-requests/${body.id}/cancel`).set(f.student).expect(403);
    expect((await prisma().leaveRequest.findUniqueOrThrow({ where: { id: body.id } })).status).toBe(
      'ACCEPTED',
    );

    // The secondary Parent withdraws their own; the primary Parent any in the family.
    await http().post(`/leave-requests/${body.id}/cancel`).set(f.parent).expect(200);
    const own = await leave(f.second, f).expect(201);
    await http().post(`/leave-requests/${own.body.id}/cancel`).set(f.second).expect(200);
    const theirs = await leave(f.second, f).expect(201);
    const forPrimary = await http()
      .get('/leave-requests')
      .query({ studentId: f.studentId })
      .set(f.parent)
      .expect(200);
    expect(forPrimary.body.find((l: { id: string }) => l.id === theirs.body.id)).toMatchObject({
      canCancel: true,
    });
    await http().post(`/leave-requests/${theirs.body.id}/cancel`).set(f.parent).expect(200);
  });

  // ---------------------------------------------------------------- ratings (BR-TU-05)

  it('a rating comes with a confirmation, once a month per Student and Tutor, public only once approved', async () => {
    const f = await setup(new Date(Date.now() - 2 * HOUR), { minor: false });
    await record(f, 'PRESENT');
    await notes(f);
    const c = await confirmationOf(f);
    await http()
      .post(`/session-confirmations/${c.id}/confirm`)
      .set(f.student)
      .send({ rating: { score: 9 } })
      .expect(400);
    const ok = await http()
      .post(`/session-confirmations/${c.id}/confirm`)
      .set(f.student)
      .send({ rating: { score: 5, comment: 'Thầy giảng rất dễ hiểu' } })
      .expect(200);
    expect(ok.body.rating).toMatchObject({ score: 5, status: 'PENDING' });

    // Another Session of the same Tutor, same Student, same month: no second rating.
    const sessionAgain = await prisma().$transaction((tx) =>
      app.get(SchedulesService).createSession(
        tx,
        { classId: f.classId, tutorId: tutor['x-user-id'] },
        {
          date: local(f.startsAt).slice(0, 10),
          startTime: '23:00',
          endTime: '23:30',
          startsAt: new Date(f.startsAt.getTime() + 60_000),
          endsAt: new Date(f.startsAt.getTime() + 30 * 60_000),
        },
      ),
    );
    const again = { ...f, sessionId: sessionAgain.id };
    await record(again, 'PRESENT');
    await notes(again);
    const c2 = await confirmationOf(again);
    const listed = await http()
      .get('/session-confirmations')
      .query({ studentId: f.studentId })
      .set(f.student)
      .expect(200);
    expect(listed.body.find((x: { id: string }) => x.id === c2.id)).toMatchObject({
      canRate: false,
    });
    const limited = await http()
      .post(`/session-confirmations/${c2.id}/confirm`)
      .set(f.student)
      .send({ rating: { score: 1 } })
      .expect(409);
    expect(limited.body.code).toBe('RATING_LIMIT');
    expect(
      (await prisma().sessionConfirmation.findUniqueOrThrow({ where: { id: c2.id } })).status,
    ).toBe('PENDING');

    // Staff moderate; families and Tutors cannot.
    await http().get('/tutor-ratings').set(tutor).expect(403);
    await http().get('/tutor-ratings').set(f.student).expect(403);
    const queue = await http().get('/tutor-ratings').set(staff).expect(200);
    const mine = queue.body.find((r: { id: string }) => r.id === ok.body.rating.id);
    expect(mine).toMatchObject({ studentName: 'Nguyễn An', score: 5 });
    await http().post(`/tutor-ratings/${mine.id}/approve`).set(staff).send({}).expect(200);
    await http().post(`/tutor-ratings/${mine.id}/reject`).set(staff).send({}).expect(409);
    const published = (
      await env.db.query(
        `SELECT payload->'data' AS data FROM outbox_events WHERE event_type = 'TutorRatingApproved' AND payload->'data'->>'ratingId' = $1`,
        [mine.id],
      )
    ).rows.map((r) => r.data);
    expect(published).toEqual([
      {
        ratingId: mine.id,
        tutorId: tutor['x-user-id'],
        score: 5,
        comment: 'Thầy giảng rất dễ hiểu',
        month: local(f.startsAt).slice(0, 7),
      },
    ]);
    expect(JSON.stringify(published)).not.toContain(f.studentId);
  });

  it('BR-TU-05: a Student who was absent confirms without rating the Tutor', async () => {
    const f = await setup(new Date(Date.now() - 2 * HOUR), { minor: false });
    await record(f, 'ABSENT');
    await notes(f);
    const c = await confirmationOf(f);
    const listed = await http()
      .get('/session-confirmations')
      .query({ studentId: f.studentId })
      .set(f.student)
      .expect(200);
    expect(listed.body[0]).toMatchObject({ canRespond: true, canRate: false });
    const refused = await http()
      .post(`/session-confirmations/${c.id}/confirm`)
      .set(f.student)
      .send({ rating: { score: 1 } })
      .expect(422);
    expect(refused.body.code).toBe('RATING_NOT_ATTENDED');
    await http().post(`/session-confirmations/${c.id}/confirm`).set(f.student).send({}).expect(200);
  });

  // ---------------------------------------------------------------- data already there

  it('a Session taught before P6 is CLEARED and announced to billing', async () => {
    const row = (
      await env.db.query('SELECT review_status FROM sessions WHERE id = $1', [legacySession])
    ).rows[0];
    expect(row.review_status).toBe('CLEARED');
    const outbox = (
      await env.db.query(
        `SELECT payload, created_at > now() AS later FROM outbox_events WHERE event_type = 'SessionReviewChanged' AND payload->'data'->>'sessionId' = $1`,
        [legacySession],
      )
    ).rows;
    expect(outbox).toHaveLength(1);
    expect(outbox[0].payload.data.status).toBe('CLEARED');
    // Notes arriving later do not ask the family about an old Session.
    await deliver(
      'SessionNotesRecorded',
      { sessionId: legacySession, classId: outbox[0].payload.data.classId },
      (e, tx) => app.get(ReviewsService).onNotes(e, tx),
    );
    expect(await prisma().sessionConfirmation.count({ where: { sessionId: legacySession } })).toBe(
      0,
    );
  });
  // ---------------------------------------------------------------- activity events (docs/10)

  it('publishes every leave request change, without the reason (LeaveRequestChanged)', async () => {
    const f = await setup(new Date(Date.now() + 72 * HOUR));
    const sent = await leave(f.student, f, 'Đi khám răng').expect(201);
    await http().post(`/leave-requests/${sent.body.id}/approve`).set(f.parent).send({}).expect(200);
    await http().post(`/leave-requests/${sent.body.id}/cancel`).set(f.parent).send({}).expect(200);
    const changes = await events('LeaveRequestChanged', f.sessionId);
    expect(changes.map((e) => e.status)).toEqual(['PENDING_PARENT', 'ACCEPTED', 'CANCELLED']);
    expect(changes[0]).toEqual({
      leaveRequestId: sent.body.id,
      sessionId: f.sessionId,
      classId: f.classId,
      studentId: f.studentId,
      status: 'PENDING_PARENT',
      late: false,
      sessionStartAt: f.startsAt.toISOString(),
      changedAt: expect.any(String),
    });
    expect(JSON.stringify(changes)).not.toContain('Đi khám răng');
  });

  it('publishes each confirmation once per status or deadline change (SessionConfirmationChanged)', async () => {
    const f = await setup(new Date(Date.now() - 2 * HOUR));
    await record(f, 'PRESENT');
    await notes(f);
    const c = await confirmationOf(f);
    await http()
      .post(`/session-confirmations/${c.id}/dispute`)
      .set(f.parent)
      .send({ reason: 'Lý do riêng của gia đình' })
      .expect(200);
    await http()
      .post(`/session-confirmations/${c.id}/resolve`)
      .set(staff)
      .send({ decision: 'DISMISS', note: 'Đã kiểm tra' })
      .expect(200);
    const changes = await events('SessionConfirmationChanged', f.sessionId);
    expect(changes.map((e) => e.status)).toEqual(['PENDING', 'DISPUTED', 'DISMISSED']);
    expect(changes[0]).toMatchObject({
      confirmationId: c.id,
      classId: f.classId,
      studentId: f.studentId,
      dueAt: c.dueAt.toISOString(),
    });
    expect(JSON.stringify(changes)).not.toContain('Lý do riêng');

    // A Tutor's correction reopens it with a new deadline: published again.
    const g = await setup(new Date(Date.now() - 2 * HOUR));
    await record(g, 'PRESENT');
    await notes(g);
    await record(g, 'LATE');
    const again = await events('SessionConfirmationChanged', g.sessionId);
    expect(again.map((e) => e.status)).toEqual(['PENDING', 'PENDING']);
    expect(again[1].dueAt).not.toBe(again[0].dueAt);
  });

  it('the migration published the leave requests and confirmations already there', async () => {
    const rows = (
      await env.db.query(
        `SELECT event_type, payload, created_at > now() AS later FROM outbox_events
          WHERE payload->'data'->>'sessionId' = $1 AND event_type <> 'SessionChanged'
          ORDER BY event_type`,
        [old.session],
      )
    ).rows;
    expect(rows.map((r) => r.event_type)).toEqual([
      'LeaveRequestChanged',
      'SessionConfirmationChanged',
    ]);
    expect(rows.every((r) => r.later)).toBe(true);
    expect(rows[0].payload.data).toMatchObject({
      leaveRequestId: old.leave,
      status: 'ACCEPTED',
      changedAt: '2026-10-30T02:00:00.000Z',
    });
    expect(rows[1].payload.data).toMatchObject({
      confirmationId: old.confirmation,
      status: 'DISPUTED',
      changedAt: '2026-11-02T13:00:00.000Z',
    });
    const { parseEvent } = await import('@tms/contracts');
    for (const r of rows) expect(() => parseEvent(r.payload)).not.toThrow();
    // Counted as announced: the next change publishes only what changed.
    const c = await prisma().sessionConfirmation.findUniqueOrThrow({
      where: { id: old.confirmation },
    });
    expect(c.announcedStatus).toBe('DISPUTED');
  });
});
