/**
 * Tutor violations (docs/11 §5, S4): detection from SessionChanged and the notes job, counting per
 * type, the paid-leave ladder, the 3-day explanation, the Admin's decision, the penalty event and
 * the dismissal alert.
 *   docker compose up -d postgres && pnpm emulators   # in another terminal
 *   pnpm --filter @tms/tutor-service test:int
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { SqlExecutor } from '@tms/common';
import { createEvent } from '@tms/contracts';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { ViolationsService } from '../src/violations/violations.service';
import { as, createTestDb, type TestDb } from './support';

const RTDB = process.env.TEST_RTDB ?? '127.0.0.1:9002';
const NS = `tutor-viol-${randomUUID().slice(0, 8)}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('Tutor violations (docs/11 §5)', () => {
  let env: TestDb;
  let app: INestApplication;
  let violations: ViolationsService;
  let prisma: PrismaService;
  const admin = as('ADMIN');
  const staff = as('STAFF');

  beforeAll(async () => {
    env = await createTestDb('tutor_viol_it');
    process.env.FIREBASE_PROJECT_ID = 'demo-tms';
    process.env.FIREBASE_DATABASE_EMULATOR_HOST = RTDB;
    process.env.FIREBASE_DATABASE_URL = `http://${RTDB}?ns=${NS}`;
    process.env.FILE_DATA_KEY = randomBytes(32).toString('base64');
    const { AppModule } = await import('../src/app.module');
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    configureApp(app);
    await app.init();
    violations = app.get(ViolationsService);
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
    await env?.close();
  });

  const http = () => request(app.getHttpServer());

  /** A hired Tutor (rank C, a code), straight in the database. */
  async function hiredTutor(): Promise<string> {
    const id = randomUUID();
    const code = String(Math.floor(Math.random() * 100_000)).padStart(5, '0');
    await env.db.query(
      `INSERT INTO tutor_profiles (tutor_id, display_name, phone, province_code, status, rank,
         code_number, hired_at, verified_at, updated_at)
       VALUES ($1, 'Đỗ Văn Nam', '0912345678', 1, 'VERIFIED', 'C', $2, now(), now(), now())`,
      [id, code],
    );
    return id;
  }

  /** Delivers a SessionChanged as the consumer would, in its own transaction. */
  async function session(
    tutorId: string,
    data: {
      startAt: Date;
      minutes?: number;
      status?: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
      startedAt?: Date;
      endedAt?: Date;
      cancelledAt?: Date;
      cancelledByRole?: 'TUTOR' | 'STAFF';
      notesAt?: Date;
    },
    sessionId = randomUUID(),
  ) {
    const endAt = new Date(data.startAt.getTime() + (data.minutes ?? 90) * 60_000);
    const event = createEvent(
      'SessionChanged',
      {
        sessionId,
        classId: randomUUID(),
        tutorId,
        startAt: data.startAt.toISOString(),
        endAt: endAt.toISOString(),
        status: data.status ?? 'COMPLETED',
        presentStudentIds: [],
        ...(data.startedAt && { startedAt: data.startedAt.toISOString() }),
        ...(data.endedAt && { endedAt: data.endedAt.toISOString() }),
        ...(data.cancelledAt && { cancelledAt: data.cancelledAt.toISOString() }),
        ...(data.cancelledByRole && { cancelledByRole: data.cancelledByRole }),
        ...(data.notesAt && { notesAt: data.notesAt.toISOString() }),
      },
      { correlationId: randomUUID() },
    );
    await prisma.$transaction(async (tx) => {
      const sql = tx as unknown as SqlExecutor;
      await sql.$executeRawUnsafe(
        `INSERT INTO tutor_sessions (session_id, tutor_id, class_id, starts_at, ends_at, status,
           present_student_ids, changed_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::timestamptz, $5::timestamptz, $6, '{}', now())
         ON CONFLICT (session_id) DO UPDATE SET status = EXCLUDED.status`,
        sessionId,
        tutorId,
        event.data.classId,
        event.data.startAt,
        event.data.endAt,
        event.data.status,
      );
      await violations.onSessionChanged(event, sql);
    });
    return sessionId;
  }

  const mine = async (tutorId: string) =>
    (await http().get('/tutors/me/violations').set(as('TUTOR', tutorId)).expect(200)).body
      .violations as {
      id: string;
      type: string;
      occurrence: number;
      outcome: string;
      penalty: number;
      status: string;
      dismissalAlert: boolean;
    }[];

  const penalties = async (tutorId: string) =>
    (
      await env.db.query(
        `SELECT payload->'data' AS d FROM outbox_events WHERE event_type = 'TutorPenaltyApplied'
          AND payload->'data'->>'tutorId' = $1 ORDER BY created_at`,
        [tutorId],
      )
    ).rows.map((r) => r.d);

  it('a late start: 1st a warning, 2nd 25.000; the same Session never counts twice', async () => {
    const tutor = await hiredTutor();
    const start = new Date(Date.now() - 2 * DAY);
    const first = await session(tutor, {
      startAt: start,
      startedAt: new Date(start.getTime() + 20 * 60_000),
    });
    // A replay of the same event (or a later SessionChanged of the Session) adds nothing.
    await session(
      tutor,
      { startAt: start, startedAt: new Date(start.getTime() + 20 * 60_000) },
      first,
    );
    // 14 minutes late is not late.
    await session(tutor, {
      startAt: new Date(start.getTime() - DAY),
      startedAt: new Date(start.getTime() - DAY + 14 * 60_000),
    });
    await session(tutor, {
      startAt: new Date(start.getTime() + HOUR * 3),
      startedAt: new Date(start.getTime() + HOUR * 3 + 15 * 60_000),
    });
    const list = await mine(tutor);
    expect(list.map((v) => [v.type, v.occurrence, v.outcome, v.penalty])).toEqual([
      ['LATE_START', 2, 'FINE', 25_000],
      ['LATE_START', 1, 'WARNING', 0],
    ]);
  });

  it('an early end and a Session older than the look-back are handled', async () => {
    const tutor = await hiredTutor();
    const start = new Date(Date.now() - DAY);
    await session(tutor, {
      startAt: start,
      startedAt: start,
      endedAt: new Date(start.getTime() + 80 * 60_000),
    });
    // Ended late enough ago: a replay from a backfill records nothing.
    const old = new Date(Date.now() - 10 * DAY);
    await session(tutor, { startAt: old, startedAt: new Date(old.getTime() + 40 * 60_000) });
    const list = await mine(tutor);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ type: 'EARLY_END', outcome: 'WARNING' });
  });

  it('leaves: 0 / 50.000 / 100.000 in a month, the 4th is an unexcused absence; a late cancel is light', async () => {
    const tutor = await hiredTutor();
    // Four Sessions of the same (Vietnam) month, all cancelled in time by the Tutor.
    const base = new Date(Date.now() + 2 * DAY);
    const month = (d: Date) => new Date(d.getTime() + 7 * HOUR).toISOString().slice(0, 7);
    const starts = [0, 1, 2, 3].map((i) => new Date(base.getTime() + i * HOUR * 2));
    expect(new Set(starts.map(month)).size).toBe(1);
    for (const s of starts) {
      await session(tutor, {
        startAt: s,
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelledByRole: 'TUTOR',
      });
    }
    // Cancelled by Staff: never the Tutor's leave.
    await session(tutor, {
      startAt: new Date(base.getTime() + 20 * HOUR),
      status: 'CANCELLED',
      cancelledAt: new Date(),
      cancelledByRole: 'STAFF',
    });
    // Cancelled 2 hours before: LATE_CANCEL.
    const soon = new Date(Date.now() + 2 * HOUR);
    await session(tutor, {
      startAt: soon,
      status: 'CANCELLED',
      cancelledAt: new Date(),
      cancelledByRole: 'TUTOR',
    });
    const list = (await mine(tutor)).reverse();
    expect(list.map((v) => [v.type, v.occurrence, v.penalty])).toEqual(
      expect.arrayContaining([
        ['PAID_LEAVE', 1, 0],
        ['PAID_LEAVE', 2, 50_000],
        ['PAID_LEAVE', 3, 100_000],
        ['UNEXCUSED_ABSENCE', 1, 200_000],
        ['LATE_CANCEL', 1, 0],
      ]),
    );
    expect(list).toHaveLength(5);
  });

  it('notes missing 24h after a taught Session; notes in time are fine', async () => {
    const tutor = await hiredTutor();
    const start = new Date(Date.now() - 2 * DAY);
    const late = await session(tutor, { startAt: start });
    await session(tutor, {
      startAt: new Date(start.getTime() - HOUR * 3),
      notesAt: new Date(start.getTime()),
    });
    // Not 24 hours yet.
    await session(tutor, { startAt: new Date(Date.now() - 3 * HOUR) });
    await violations.detectMissingNotes();
    await violations.detectMissingNotes();
    const list = await mine(tutor);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ type: 'NOTES_MISSING', occurrence: 1 });
    const row = await prisma.tutorViolation.findFirstOrThrow({ where: { tutorId: tutor } });
    expect(row.sessionId).toBe(late);
  });

  it('explanation within 3 days; only the Admin decides; a rejection applies the penalty once', async () => {
    const tutor = await hiredTutor();
    const who = as('TUTOR', tutor);
    for (let i = 0; i < 2; i++) {
      await http()
        .post(`/tutors/${tutor}/violations`)
        .set(staff)
        .send({ type: 'NOTES_MISSING', detail: 'Ghi tay' })
        .expect(201);
    }
    const [second, first] = await mine(tutor);
    expect(second).toMatchObject({ occurrence: 2, penalty: 25_000 });
    // Another Tutor cannot explain it.
    await http()
      .post(`/tutors/me/violations/${second.id}/explanation`)
      .set(as('TUTOR'))
      .send({ explanation: 'x' })
      .expect(404);
    await http()
      .post(`/tutors/me/violations/${second.id}/explanation`)
      .set(who)
      .send({ explanation: 'Mạng mất cả buổi tối' })
      .expect(200);
    await http()
      .post(`/tutors/me/violations/${second.id}/explanation`)
      .set(who)
      .send({ explanation: 'Lần nữa' })
      .expect(409);
    // Staff may record and list, never decide.
    await http()
      .post(`/tutors/violations/${second.id}/decision`)
      .set(staff)
      .send({ accept: false, note: 'Không đủ lý do' })
      .expect(403);
    await http()
      .post(`/tutors/violations/${second.id}/decision`)
      .set(admin)
      .send({ accept: false })
      .expect(422);
    const { body } = await http()
      .post(`/tutors/violations/${second.id}/decision`)
      .set(admin)
      .send({ accept: false, note: 'Không đủ lý do' })
      .expect(200);
    expect(body).toMatchObject({ status: 'REJECTED', penaltyApplied: true });
    expect(await penalties(tutor)).toEqual([
      expect.objectContaining({ violationId: second.id, amount: 25_000, type: 'NOTES_MISSING' }),
    ]);
    // The first (a warning, 0 VND) expires without explanation: AUTO_PENALIZED, nothing to take.
    expect(await violations.expire(new Date(Date.now() + 3 * DAY + HOUR))).toBeGreaterThan(0);
    const after = await mine(tutor);
    expect(after.find((v) => v.id === first.id)).toMatchObject({ status: 'AUTO_PENALIZED' });
    expect(await penalties(tutor)).toHaveLength(1);
    // Too late to explain now.
    await http()
      .post(`/tutors/me/violations/${first.id}/explanation`)
      .set(who)
      .send({ explanation: 'Muộn' })
      .expect(409);
  });

  it('no explanation within 3 days: the fine is taken automatically', async () => {
    const tutor = await hiredTutor();
    await http()
      .post(`/tutors/${tutor}/violations`)
      .set(admin)
      .send({ type: 'UNEXCUSED_ABSENCE', detail: 'Không đến buổi 15/11, không báo' })
      .expect(201);
    expect(await violations.expire(new Date(Date.now() + 2 * DAY))).toBe(0);
    await violations.expire(new Date(Date.now() + 3 * DAY + 60_000));
    const [v] = await mine(tutor);
    expect(v).toMatchObject({ status: 'AUTO_PENALIZED', penalty: 200_000 });
    expect(await penalties(tutor)).toEqual([expect.objectContaining({ amount: 200_000 })]);
  });

  it('an accepted explanation does not count; the 4th light one raises the dismissal alert', async () => {
    const tutor = await hiredTutor();
    const who = as('TUTOR', tutor);
    const record = () =>
      http()
        .post(`/tutors/${tutor}/violations`)
        .set(staff)
        .send({ type: 'LATE_START', detail: 'Ghi tay' })
        .expect(201);
    const { body: v1 } = await record();
    await http()
      .post(`/tutors/me/violations/${v1.id}/explanation`)
      .set(who)
      .send({ explanation: 'Kẹt xe do tai nạn' })
      .expect(200);
    await http()
      .post(`/tutors/violations/${v1.id}/decision`)
      .set(admin)
      .send({ accept: true })
      .expect(200);
    const { body: again } = await record();
    expect(again.occurrence).toBe(1);
    await record();
    await record();
    const { body: fourth } = await record();
    expect(fourth).toMatchObject({ occurrence: 4, outcome: 'DISMISSAL', dismissalAlert: true });
    const { body: listed } = await http()
      .get('/tutors/violations')
      .query({ tutorId: tutor })
      .set(staff)
      .expect(200);
    expect(listed.alerts).toHaveLength(1);
    expect(listed.violations[0].tutor).toMatchObject({ code: expect.stringMatching(/^GS\.C\./) });
    // A search together with one Tutor: that Tutor only when the search matches them.
    const search = (q: string) =>
      http().get('/tutors/violations').query({ tutorId: tutor, q }).set(staff).expect(200);
    expect((await search('Nam')).body.violations).toHaveLength(listed.violations.length);
    expect((await search('Không Ai Tên Này')).body.violations).toEqual([]);
    // Only the Admin decides; keeping the Tutor closes the alert, nothing is disabled.
    await http()
      .post(`/tutors/violations/${fourth.id}/dismissal`)
      .set(staff)
      .send({ dismiss: false, note: 'Giữ lại' })
      .expect(403);
    const { body: kept } = await http()
      .post(`/tutors/violations/${fourth.id}/dismissal`)
      .set(admin)
      .send({ dismiss: false, note: 'Giữ lại, cảnh cáo miệng' })
      .expect(200);
    expect(kept).toMatchObject({ dismissal: 'KEPT', dismissalAlert: false });
    const profile = await prisma.tutorProfile.findUniqueOrThrow({ where: { tutorId: tutor } });
    expect(profile.status).toBe('VERIFIED');
  });

  it('a dismissal suspends the profile and closes every alert of the Tutor', async () => {
    const tutor = await hiredTutor();
    const { body: v } = await http()
      .post(`/tutors/${tutor}/violations`)
      .set(admin)
      .send({ type: 'ATTITUDE', detail: 'Lời lẽ xúc phạm học sinh' })
      .expect(201);
    expect(v).toMatchObject({ severity: 'HEAVY', outcome: 'ADMIN_DECIDES', dismissalAlert: true });
    await http()
      .post(`/tutors/${tutor}/violations`)
      .set(admin)
      .send({ type: 'QUIT', detail: 'Báo nghỉ việc' })
      .expect(201);
    await http()
      .post(`/tutors/violations/${v.id}/dismissal`)
      .set(admin)
      .send({ dismiss: true, note: 'Vi phạm đạo đức' })
      .expect(200);
    const profile = await prisma.tutorProfile.findUniqueOrThrow({ where: { tutorId: tutor } });
    expect(profile.status).toBe('SUSPENDED');
    expect((await mine(tutor)).every((x) => !x.dismissalAlert)).toBe(true);
  });

  it('a Tutor not hired gets nothing recorded; recording by hand is refused', async () => {
    const id = randomUUID();
    await env.db.query(
      `INSERT INTO tutor_profiles (tutor_id, status, updated_at) VALUES ($1, 'SUBMITTED', now())`,
      [id],
    );
    await session(id, {
      startAt: new Date(Date.now() - DAY),
      startedAt: new Date(Date.now() - DAY + 30 * 60_000),
    });
    expect(await prisma.tutorViolation.count({ where: { tutorId: id } })).toBe(0);
    await http()
      .post(`/tutors/${id}/violations`)
      .set(admin)
      .send({ type: 'ATTITUDE', detail: 'x' })
      .expect(409);
    // A Tutor cannot record, and a parent cannot list.
    await http()
      .post(`/tutors/${id}/violations`)
      .set(as('TUTOR'))
      .send({ type: 'ATTITUDE', detail: 'x' })
      .expect(403);
    await http().get('/tutors/violations').set(as('PARENT')).expect(403);
  });
});
