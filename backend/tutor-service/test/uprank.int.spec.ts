/**
 * The up-rank queue (docs/11 §6, S5): who is eligible, what each one lacks, and the Admin's
 * approval (rank + 1, only the code's prefix changes, the new rate from next month).
 *   docker compose up -d postgres && pnpm emulators   # in another terminal
 *   pnpm --filter @tms/tutor-service test:int
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { currentPeriod, nextPeriod } from '@tms/common';
import { configureApp } from '../src/app.setup';
import { as, createTestDb, type TestDb } from './support';

const RTDB = process.env.TEST_RTDB ?? '127.0.0.1:9002';
const NS = `tutor-uprank-${randomUUID().slice(0, 8)}`;
const DAY = 86_400_000;

describe('Up-rank queue (docs/11 §6)', () => {
  let env: TestDb;
  let app: INestApplication;
  const admin = as('ADMIN');

  beforeAll(async () => {
    env = await createTestDb('tutor_uprank_it');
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
  });

  afterAll(async () => {
    await app?.close();
    await env?.close();
  });

  const http = () => request(app.getHttpServer());
  let n = 0;

  /** A hired Tutor `months` ago at `rank`, with five 5-star ratings and one complete Session. */
  async function veteran(rank: 'C' | 'TC', months: number) {
    const id = randomUUID();
    const since = new Date(Date.now() - months * 31 * DAY);
    const code = `25${String(100 + n++).padStart(3, '0')}`;
    await env.db.query(
      `INSERT INTO tutor_profiles (tutor_id, display_name, phone, province_code, status, rank,
         code_number, hired_at, rank_changed_at, verified_at, updated_at)
       VALUES ($1, 'Đỗ Thị Mai', '0912345670', 1, 'VERIFIED', $2, $3, $4, $4, $4, now())`,
      [id, rank, code, since],
    );
    for (let i = 0; i < 5; i++) await rate(id, 5, i === 0 ? null : 'Cô dạy dễ hiểu');
    await session(id, true, true);
    return { id, code };
  }
  const rate = (tutorId: string, score: number, comment: string | null) =>
    env.db.query(
      `INSERT INTO tutor_ratings (rating_id, tutor_id, score, comment, month, approved_at)
       VALUES ($1, $2, $3, $4, '2026-11', now() - interval '1 day')`,
      [randomUUID(), tutorId, score, comment],
    );
  async function session(tutorId: string, attended: boolean, notes: boolean) {
    const sessionId = randomUUID();
    const start = new Date(Date.now() - 5 * DAY);
    await env.db.query(
      `INSERT INTO tutor_sessions (session_id, tutor_id, class_id, starts_at, ends_at, status,
         present_student_ids, changed_at)
       VALUES ($1, $2, $3, $4, $5, $6, '{}', now())`,
      [
        sessionId,
        tutorId,
        randomUUID(),
        start,
        new Date(start.getTime() + 90 * 60_000),
        attended ? 'COMPLETED' : 'SCHEDULED',
      ],
    );
    if (notes)
      await env.db.query(
        `INSERT INTO session_checks (session_id, notes_at, changed_at) VALUES ($1, now(), now())`,
        [sessionId],
      );
  }
  const row = async (tutorId: string) =>
    (await http().get('/tutors/up-rank').set(admin).expect(200)).body.find(
      (r: { tutorId: string }) => r.tutorId === tutorId,
    );

  it('lists an eligible Tutor with the numbers, the feedback and the next code; the Admin approves', async () => {
    const t = await veteran('C', 3);
    const r = await row(t.id);
    expect(r).toMatchObject({
      code: `GS.C.${t.code}`,
      nextCode: `GS.TC.${t.code}`,
      check: {
        eligible: true,
        to: 'TC',
        seniority: { required: 3, ok: true },
        rating: { average: 5, count: 5, ok: true },
        violations: { count: 0, ok: true },
        responsibility: { sessions: 1, ok: true },
      },
    });
    // Star-only ratings are listed too.
    expect(r.ratings).toHaveLength(5);
    expect(r.ratings.some((x: { comment: string | null }) => x.comment === null)).toBe(true);

    const { body } = await http().post(`/tutors/${t.id}/up-rank`).set(admin).expect(200);
    expect(body).toMatchObject({ rank: 'TC', code: `GS.TC.${t.code}` });
    expect(body.codeHistory.at(-1)).toMatchObject({
      change: 'RANK_UP',
      payFrom: nextPeriod(currentPeriod()),
      reason: 'Duyệt Up Rank',
    });
    // The window starts again: not eligible for TT now, and a second approval is refused.
    expect((await row(t.id)).check).toMatchObject({
      eligible: false,
      seniority: { months: 0, required: 4 },
    });
    await http().post(`/tutors/${t.id}/up-rank`).set(admin).expect(409);
  });

  it('each missing condition is shown and blocks the approval', async () => {
    const young = await veteran('TC', 3);
    expect((await row(young.id)).check.seniority).toEqual({ months: 3, required: 4, ok: false });
    await http().post(`/tutors/${young.id}/up-rank`).set(admin).expect(409);

    const lazy = await veteran('C', 4);
    await session(lazy.id, true, false);
    await session(lazy.id, false, true);
    expect((await row(lazy.id)).check.responsibility).toMatchObject({
      sessions: 3,
      noNotes: 1,
      noAttendance: 1,
      ok: false,
    });

    const late = await veteran('C', 4);
    const violation = (status: string, outcome: string) =>
      env.db.query(
        `INSERT INTO tutor_violations (id, tutor_id, type, severity, occurrence, outcome, penalty,
           status, occurred_at, period, detail, explain_by, updated_at)
         VALUES ($4, $1, 'LATE_START', 'LIGHT', 1, $3, 0, $2, now() - interval '2 days', '2026-11',
           'Bắt đầu muộn 20 phút', now(), now())`,
        [late.id, status, outcome, randomUUID()],
      );
    // An accepted explanation does not count; a warning does.
    await violation('ACCEPTED', 'WARNING');
    expect((await row(late.id)).check.eligible).toBe(true);
    await violation('AUTO_PENALIZED', 'WARNING');
    expect((await row(late.id)).check.violations).toEqual({ count: 1, ok: false });
  });

  it('only the Admin sees the queue and approves', async () => {
    await http().get('/tutors/up-rank').set(as('STAFF')).expect(403);
    await http().post(`/tutors/${randomUUID()}/up-rank`).set(as('STAFF')).expect(403);
  });
});
