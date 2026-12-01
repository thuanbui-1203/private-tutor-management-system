/**
 * Rank and code of a Tutor (docs/11 §1–§2, S2): hired at the first VERIFY with rank C and a code
 * GS.C.<YY><XXX>, raised by an Admin one rank at a time (only the prefix changes), and the
 * backfill of the Tutors verified before codes existed.
 *   docker compose up -d postgres && pnpm emulators   # in another terminal
 *   pnpm --filter @tms/tutor-service test:int
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { currentPeriod, nextPeriod } from '@tms/common';
import { yearDigits } from '@tms/contracts';
import { configureApp } from '../src/app.setup';
import { as, createTestDb, cvCredential, recruit, type TestDb } from './support';

const RTDB = process.env.TEST_RTDB ?? '127.0.0.1:9002';
const NS = `tutor-rank-${randomUUID().slice(0, 8)}`;
const OLD_TUTOR = randomUUID();
const OLD_DRAFT = randomUUID();

describe('Tutor rank and code (docs/11 §1–§2)', () => {
  let env: TestDb;
  let app: INestApplication;
  const admin = as('ADMIN');

  beforeAll(async () => {
    env = await createTestDb('tutor_rank_it', {
      // Two profiles from before S2: one VERIFIED in 2025, one still a DRAFT.
      '20261202000000_rank_code': async (db) => {
        await db.query(
          `INSERT INTO tutor_profiles (tutor_id, display_name, phone, province_code, status,
             verified_at, updated_at)
           VALUES ($1, 'Lê Văn Cũ', '0912000111', 79, 'VERIFIED', '2025-06-01T03:00:00Z', now()),
                  ($2, NULL, NULL, NULL, 'DRAFT', NULL, now())`,
          [OLD_TUTOR, OLD_DRAFT],
        );
      },
    });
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
    await fetch(`http://${RTDB}/.json?ns=${NS}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer owner' },
    });
  });

  const http = () => request(app.getHttpServer());
  const events = async (type: string, tutorId: string) =>
    (
      await env.db.query(
        `SELECT payload->'data' AS d FROM outbox_events WHERE event_type = $1
          AND payload->'data'->>'tutorId' = $2 ORDER BY created_at`,
        [type, tutorId],
      )
    ).rows.map((r) => r.d);

  /** A complete profile, submitted and verified by an Admin. */
  async function hired() {
    const who = as('TUTOR');
    await http()
      .put('/tutors/me')
      .set(who)
      .send({
        kind: 'GRADUATE',
        displayName: 'Phạm Thu Hà',
        phone: '0987654321',
        provinceCode: 1,
        school: 'Đại học Sư phạm Hà Nội',
        schoolCountry: 'VN',
        subjects: [{ subject: 'Toán', gradeFrom: 6, gradeTo: 9 }],
        areas: [{ kind: 'ONLINE' }],
        availability: [],
      })
      .expect(200);
    await http().post('/tutors/me/credentials').set(who).send(cvCredential()).expect(201);
    const { body: p } = await http()
      .post('/tutors/me/credentials')
      .set(who)
      .send({
        kind: 'DEGREE',
        title: 'Cử nhân Sư phạm Toán',
        issuer: 'Đại học Sư phạm Hà Nội',
        country: 'VN',
        file: {
          name: 'bang.pdf',
          contentBase64: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'),
        },
      })
      .expect(201);
    await http().post('/tutors/me/submit').set(who).expect(200);
    await recruit((path, b) => http().post(path).set(admin).send(b).expect(200), who['x-user-id']);
    const { body } = await http()
      .post(`/tutors/${who['x-user-id']}/review`)
      .set(admin)
      .send({
        decision: 'VERIFY',
        credentials: p.credentials.map((c: { id: string }) => ({ id: c.id, status: 'VERIFIED' })),
        subjects: p.subjects.map((s: { id: string }) => ({ id: s.id, status: 'VERIFIED' })),
      })
      .expect(200);
    return { who, id: who['x-user-id'] as string, body };
  }

  it('the first VERIFY hires: rank C, a code of this year, one history row', async () => {
    const t = await hired();
    expect(t.body.rank).toBe('C');
    expect(t.body.code).toMatch(new RegExp(`^GS\\.C\\.${yearDigits(new Date())}\\d{3}$`));
    expect(t.body.codeHistory).toEqual([
      expect.objectContaining({ code: t.body.code, rank: 'C', change: 'HIRED' }),
    ]);
    // identity-service gets the code with the contact card.
    expect((await events('TutorContactChanged', t.id)).at(-1)).toMatchObject({
      code: t.body.code,
    });
    // The Tutor sees their own code; a later VERIFY never draws another one.
    const mine = await http().get('/tutors/me').set(t.who).expect(200);
    expect(mine.body).toMatchObject({ rank: 'C', code: t.body.code });
    expect(mine.body).not.toHaveProperty('codeHistory');
  });

  it('an Admin raises the rank: same digits, new prefix, pay from next month', async () => {
    const t = await hired();
    const digits = (t.body.code as string).slice(-5);
    await http().post(`/tutors/${t.id}/rank-up`).set(as('STAFF')).send({}).expect(403);
    await http().post(`/tutors/${t.id}/rank-up`).set(t.who).send({}).expect(403);

    const up = await http()
      .post(`/tutors/${t.id}/rank-up`)
      .set(admin)
      .send({ reason: 'Đánh giá tốt' })
      .expect(200);
    expect(up.body).toMatchObject({ rank: 'TC', code: `GS.TC.${digits}` });
    expect(up.body.codeHistory.map((c: { code: string }) => c.code)).toEqual([
      `GS.TC.${digits}`,
      `GS.C.${digits}`,
    ]);
    const payFrom = nextPeriod(currentPeriod());
    expect(await events('TutorRankChanged', t.id)).toEqual([
      { tutorId: t.id, from: 'C', to: 'TC', code: `GS.TC.${digits}`, effectiveFrom: payFrom },
    ]);

    await http().post(`/tutors/${t.id}/rank-up`).set(admin).send({}).expect(200);
    const top = await http().post(`/tutors/${t.id}/rank-up`).set(admin).send({}).expect(409);
    expect(top.body.code).toBe('TOP_RANK');
  });

  it('a Tutor not hired yet has no rank to raise', async () => {
    const res = await http().post(`/tutors/${OLD_DRAFT}/rank-up`).set(admin).send({}).expect(409);
    expect(res.body.code).toBe('NOT_HIRED');
  });

  it('the backfill hired the Tutors already verified, with the year they were verified', async () => {
    const { body } = await http().get(`/tutors/${OLD_TUTOR}`).set(admin).expect(200);
    expect(body).toMatchObject({ rank: 'C', hiredAt: '2025-06-01T03:00:00.000Z' });
    expect(body.code).toMatch(/^GS\.C\.25\d{3}$/);
    expect(body.codeHistory).toEqual([
      expect.objectContaining({ change: 'HIRED', payFrom: '2025-06' }),
    ]);
    expect(await events('TutorContactChanged', OLD_TUTOR)).toEqual([
      expect.objectContaining({ code: body.code, fullName: 'Lê Văn Cũ' }),
    ]);
    const draft = await http().get(`/tutors/${OLD_DRAFT}`).set(admin).expect(200);
    expect(draft.body).toMatchObject({ rank: null, code: null });
  });

  it('the list shows the code and finds a Tutor by it', async () => {
    const { body: old } = await http().get(`/tutors/${OLD_TUTOR}`).set(admin).expect(200);
    const digits = (old.code as string).slice(-5);
    for (const q of [old.code, digits]) {
      const { body } = await http().get('/tutors').query({ q }).set(admin).expect(200);
      expect(body).toEqual(
        expect.arrayContaining([expect.objectContaining({ tutorId: OLD_TUTOR, code: old.code })]),
      );
    }
  });
});
