/**
 * Session.kind (docs/08 P4, §4.2, C3): a trial Class has one-off TRIAL Sessions only, at most 2;
 * a Makeup session is MAKEUP and a moved Session keeps its kind. The migration fills in the kind
 * of Sessions that existed before it.
 *   docker compose up -d postgres && pnpm --filter @tms/schedule-service test:int
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { todayInVietnam } from '@tms/common';
import { createEvent } from '@tms/contracts';
import type { Pool } from 'pg';
import { PrismaService } from '../src/prisma/prisma.service';
import { addDays } from '../src/schedules/calendar';
import { RosterService } from '../src/schedules/roster.service';
import { as, createTestDb, type TestDb } from './support';

const HOUR = 3_600_000;
const KIND = '20261129200000_session_kind';

describe('Schedule: trial Sessions and Session.kind (docs/08 P4)', () => {
  let env: TestDb;
  let app: INestApplication;
  const staff = as('STAFF');
  const tutor = as('TUTOR');
  /** Sessions seeded before the kind migration. */
  const old = {
    regular: randomUUID(),
    cancelled: randomUUID(),
    makeup: randomUUID(),
    moved: randomUUID(),
    movedTo: randomUUID(),
    movedMakeup: randomUUID(),
  };

  async function seed(db: Pool, id: string, status: string, makeupOf: string | null = null) {
    const startsAt = new Date(Date.now() + 5 * 24 * HOUR);
    await db.query(
      `INSERT INTO sessions (id, class_id, tutor_id, date, start_time, end_time, starts_at, ends_at,
         status, makeup_of, updated_at)
       VALUES ($1, $2, $3, $4, '18:00', '19:00', $5, $6, $7, $8, now())`,
      [
        id,
        randomUUID(),
        randomUUID(),
        todayInVietnam(startsAt),
        startsAt,
        new Date(startsAt.getTime() + HOUR),
        status,
        makeupOf,
      ],
    );
  }

  beforeAll(async () => {
    env = await createTestDb('schedule_trial_it', {
      [KIND]: async (db) => {
        await seed(db, old.regular, 'SCHEDULED');
        await seed(db, old.cancelled, 'CANCELLED');
        await seed(db, old.makeup, 'RESCHEDULED', old.cancelled); // a makeup, then moved
        await seed(db, old.movedMakeup, 'SCHEDULED', old.makeup); // … so still a makeup
        await seed(db, old.moved, 'RESCHEDULED');
        await seed(db, old.movedTo, 'SCHEDULED', old.moved); // a plain move
      },
    });
    process.env.STUDENT_SERVICE_URL = 'http://127.0.0.1:9';
    const { AppModule } = await import('../src/app.module');
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await env?.close();
  });

  const http = () => request(app.getHttpServer());
  async function knownClass(kind?: 'REGULAR' | 'TRIAL') {
    const classId = randomUUID();
    const trial = kind === 'TRIAL';
    const event = createEvent(
      'ClassCreated',
      {
        classId,
        tutorId: tutor['x-user-id'],
        feeType: 'PER_SESSION',
        feeAmount: trial ? 0 : 200000,
        chargeAbsent: !trial,
        effectiveFrom: '2026-11',
        ...(kind && { kind }),
        ...(trial && { trialPay: { amount: 180000, setBy: staff['x-user-id'] } }),
      },
      { correlationId: randomUUID() },
    );
    await app
      .get(PrismaService)
      .$transaction((tx) => app.get(RosterService).onClass(event as never, tx as never));
    return classId;
  }
  const day = (n: number) => addDays(todayInVietnam(), n);
  const oneOff = (classId: string, n: number, extra: object = {}) =>
    http()
      .post('/sessions')
      .set(staff)
      .send({ classId, date: day(n), startTime: '18:00', endTime: '19:30', ...extra });

  it('the migration sets MAKEUP on makeups (also once moved) and REGULAR on the rest', async () => {
    const { rows } = await env.db.query('SELECT id::text, kind FROM sessions WHERE id = ANY($1)', [
      Object.values(old),
    ]);
    const kinds = Object.fromEntries(rows.map((r) => [r.id, r.kind]));
    expect(kinds).toEqual({
      [old.regular]: 'REGULAR',
      [old.cancelled]: 'REGULAR',
      [old.makeup]: 'MAKEUP',
      [old.movedMakeup]: 'MAKEUP',
      [old.moved]: 'REGULAR',
      [old.movedTo]: 'REGULAR',
    });
  });

  it('a trial Class: one-off TRIAL Sessions, at most 2, no recurring Schedule', async () => {
    const classId = await knownClass('TRIAL');
    const weekly = await http()
      .post('/schedules')
      .set(staff)
      .send({ classId, weekday: 3, startTime: '18:00', endTime: '19:30', fromDate: day(1) })
      .expect(422);
    expect(weekly.body.code).toBe('TRIAL_SESSION_LIMIT');

    const first = await oneOff(classId, 2).expect(201);
    expect(first.body.kind).toBe('TRIAL');
    const second = await oneOff(classId, 4).expect(201);
    const third = await oneOff(classId, 6).expect(422);
    expect(third.body.code).toBe('TRIAL_SESSION_LIMIT');

    // Moving one keeps it a TRIAL Session and does not count twice.
    const moved = await http()
      .post(`/sessions/${second.body.id}/reschedule`)
      .set(staff)
      .send({ date: day(5), startTime: '18:00', endTime: '19:30' })
      .expect(200);
    expect(moved.body.session.kind).toBe('TRIAL');
    await oneOff(classId, 7).expect(422);
    // A cancelled one frees its place.
    await http()
      .post(`/sessions/${first.body.id}/cancel`)
      .set(staff)
      .send({ reason: 'Học sinh ốm' })
      .expect(200);
    expect((await oneOff(classId, 8).expect(201)).body.kind).toBe('TRIAL');

    const listed = await http()
      .get('/sessions')
      .query({ classId, to: day(30) })
      .set(staff);
    expect(listed.body.every((s: { kind: string }) => s.kind === 'TRIAL')).toBe(true);
  });

  it('a regular Class: REGULAR Sessions, MAKEUP for a makeup; old events without kind still work', async () => {
    const classId = await knownClass(); // no kind: an event from before P4
    const plain = await oneOff(classId, 3).expect(201);
    expect(plain.body.kind).toBe('REGULAR');
    await http()
      .post(`/sessions/${plain.body.id}/cancel`)
      .set(staff)
      .send({ reason: 'Giáo viên bận' })
      .expect(200);
    const makeup = await oneOff(classId, 9, { makeupOf: plain.body.id }).expect(201);
    expect(makeup.body.kind).toBe('MAKEUP');
    const view = await app.get(PrismaService).classView.findUniqueOrThrow({ where: { classId } });
    expect(view.kind).toBe('REGULAR');
  });
});
