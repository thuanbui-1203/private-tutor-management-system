/**
 * Recruitment of Tutors (docs/11 §4, S3): a CV, the CV round, one invitation to the interview and
 * the trial teaching, the two results, then hired (VERIFY) or rejected, with the events
 * identity-service e-mails from; and the backfill of the profiles from before S3.
 *   docker compose up -d postgres && pnpm emulators   # in another terminal
 *   pnpm --filter @tms/tutor-service test:int
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../src/app.setup';
import { as, createTestDb, cvCredential, type TestDb } from './support';

const RTDB = process.env.TEST_RTDB ?? '127.0.0.1:9002';
const NS = `tutor-recruit-${randomUUID().slice(0, 8)}`;
const OLD_VERIFIED = randomUUID();
const OLD_SUBMITTED = randomUUID();
const OLD_DRAFT = randomUUID();
const DAY = 86_400_000;

describe('Tutor recruitment (docs/11 §4)', () => {
  let env: TestDb;
  let app: INestApplication;
  const admin = as('ADMIN');
  const staff = as('STAFF');

  beforeAll(async () => {
    env = await createTestDb('tutor_recruit_it', {
      '20261203000000_recruitment': async (db) => {
        await db.query(
          `INSERT INTO tutor_profiles (tutor_id, display_name, status, verified_at, submitted_at,
             updated_at)
           VALUES ($1, 'Cũ đã nhận', 'VERIFIED', now() - interval '1 year', NULL, now()),
                  ($2, 'Cũ chờ duyệt', 'SUBMITTED', NULL, now() - interval '1 day', now()),
                  ($3, NULL, 'DRAFT', NULL, NULL, now())`,
          [OLD_VERIFIED, OLD_SUBMITTED, OLD_DRAFT],
        );
      },
    });
    process.env.FIREBASE_PROJECT_ID = 'demo-tms';
    process.env.FIREBASE_DATABASE_EMULATOR_HOST = RTDB;
    process.env.FIREBASE_DATABASE_URL = `http://${RTDB}?ns=${NS}`;
    process.env.FILE_DATA_KEY = randomBytes(32).toString('base64');
    process.env.CENTRE_ADDRESS = '12 Lê Lợi, Quận 1, TP Hồ Chí Minh';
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
  const events = async (tutorId: string) =>
    (
      await env.db.query(
        `SELECT payload->'data' AS d FROM outbox_events
          WHERE event_type = 'TutorRecruitmentChanged' AND payload->'data'->>'tutorId' = $1
          ORDER BY created_at`,
        [tutorId],
      )
    ).rows.map((r) => r.d);
  const post = (path: string, body: object, who = admin) => http().post(path).set(who).send(body);
  const inviteBody = (over: object = {}) => ({
    interviewAt: new Date(Date.now() + DAY).toISOString(),
    trialAt: new Date(Date.now() + 2 * DAY).toISOString(),
    trialSubject: 'Toán',
    note: 'Mang theo bằng gốc',
    ...over,
  });

  /** A GRADUATE applicant with a degree and (unless `cv` is false) a CV, submitted. */
  async function applicant({ cv = true } = {}) {
    const who = as('TUTOR');
    await http()
      .put('/tutors/me')
      .set(who)
      .send({
        kind: 'GRADUATE',
        displayName: 'Đỗ Minh Khoa',
        phone: '0987000111',
        provinceCode: 79,
        school: 'Đại học Sư phạm TP.HCM',
        schoolCountry: 'VN',
        subjects: [{ subject: 'Toán', gradeFrom: 6, gradeTo: 9 }],
        areas: [{ kind: 'ONLINE' }],
      })
      .expect(200);
    if (cv) await http().post('/tutors/me/credentials').set(who).send(cvCredential()).expect(201);
    const { body: p } = await http()
      .post('/tutors/me/credentials')
      .set(who)
      .send({
        kind: 'DEGREE',
        title: 'Cử nhân Sư phạm Toán',
        issuer: 'Đại học Sư phạm TP.HCM',
        country: 'VN',
        file: {
          name: 'bang.pdf',
          contentBase64: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'),
        },
      })
      .expect(201);
    return { who, id: who['x-user-id'] as string, p };
  }
  const decideAll = (p: { credentials: { id: string }[]; subjects: { id: string }[] }) => ({
    credentials: p.credentials.map((c) => ({ id: c.id, status: 'VERIFIED' })),
    subjects: p.subjects.map((s) => ({ id: s.id, status: 'VERIFIED' })),
  });

  it('backfills: a Tutor verified before S3 is hired, a waiting profile is at the CV round', async () => {
    const { rows } = await env.db.query(
      'SELECT tutor_id, stage FROM recruitments WHERE tutor_id = ANY($1::uuid[])',
      [[OLD_VERIFIED, OLD_SUBMITTED, OLD_DRAFT]],
    );
    const stage = new Map(rows.map((r) => [r.tutor_id, r.stage]));
    expect(stage.get(OLD_VERIFIED)).toBe('HIRED');
    expect(stage.get(OLD_SUBMITTED)).toBe('APPLIED');
    expect(stage.has(OLD_DRAFT)).toBe(false);
  });

  it('an applicant needs a CV to apply; the first submit opens the CV round', async () => {
    const { who } = await applicant({ cv: false });
    const { body } = await http().post('/tutors/me/submit').set(who).expect(422);
    expect(body.missing).toEqual(['a CV credential']);
    await http().post('/tutors/me/credentials').set(who).send(cvCredential()).expect(201);
    const { body: sent } = await http().post('/tutors/me/submit').set(who).expect(200);
    expect(sent.recruitment).toMatchObject({ stage: 'APPLIED', invitation: null });
    expect((await events(who['x-user-id'])).map((e) => e.stage)).toEqual(['APPLIED']);
  });

  it('CV round → one invitation → two results → hired with rank C and a code', async () => {
    const { who, id } = await applicant();
    await http().post('/tutors/me/submit').set(who).expect(200);

    // No skipping: no invitation, result or hire before the CV round.
    expect(
      (await post(`/tutors/${id}/recruitment/invite`, inviteBody()).expect(409)).body.code,
    ).toBe('RECRUITMENT_STAGE');
    await post(`/tutors/${id}/review`, { decision: 'VERIFY' }).expect(409);
    const { body: cv } = await post(`/tutors/${id}/recruitment/cv`, { note: 'CV tốt' }).expect(200);
    expect(cv.recruitment).toMatchObject({ stage: 'CV_PASSED', cvNote: 'CV tốt' });
    await post(`/tutors/${id}/recruitment/cv`, {}).expect(409); // once

    // The centre's address is the default place; dates must be ahead.
    await post(
      `/tutors/${id}/recruitment/invite`,
      inviteBody({ interviewAt: new Date(Date.now() - DAY).toISOString() }),
    ).expect(422);
    await post(`/tutors/${id}/recruitment/invite`, inviteBody({ online: true })).expect(422);
    await post(
      `/tutors/${id}/recruitment/invite`,
      inviteBody({ online: true, place: 'phòng 3' }),
    ).expect(422);
    const { body: invited } = await post(`/tutors/${id}/recruitment/invite`, inviteBody()).expect(
      200,
    );
    expect(invited.recruitment.invitation).toMatchObject({
      online: false,
      place: '12 Lê Lợi, Quận 1, TP Hồ Chí Minh',
      trialSubject: 'Toán',
      note: 'Mang theo bằng gốc',
    });
    // A new date before any result: a second e-mail.
    await post(
      `/tutors/${id}/recruitment/invite`,
      inviteBody({ online: true, place: 'https://meet.example.com/abc' }),
    ).expect(200);

    // The Tutor sees the invitation, not the Admin's notes.
    const { body: mine } = await http().get('/tutors/me').set(who).expect(200);
    expect(mine.recruitment).toMatchObject({
      stage: 'INVITED',
      invitation: { online: true, place: 'https://meet.example.com/abc' },
    });
    expect(mine.recruitment).not.toHaveProperty('cvNote');

    // Results, separately; the hire waits for both PASSED.
    await post(`/tutors/${id}/recruitment/results`, {
      round: 'INTERVIEW',
      result: 'PASSED',
      note: 'Tự tin',
    }).expect(200);
    const { body: p } = await http().get(`/tutors/${id}`).set(admin).expect(200);
    const { body: waiting } = await post(`/tutors/${id}/review`, {
      decision: 'VERIFY',
      ...decideAll(p),
    }).expect(409);
    expect(waiting.code).toBe('RECRUITMENT_NOT_DONE');
    // No new date once a result is recorded.
    await post(`/tutors/${id}/recruitment/invite`, inviteBody()).expect(409);
    await post(`/tutors/${id}/recruitment/results`, { round: 'TRIAL', result: 'PASSED' }).expect(
      200,
    );
    const { body: hired } = await post(`/tutors/${id}/review`, {
      decision: 'VERIFY',
      ...decideAll(p),
    }).expect(200);
    expect(hired).toMatchObject({ status: 'VERIFIED', rank: 'C' });
    expect(hired.recruitment).toMatchObject({
      stage: 'HIRED',
      interviewResult: 'PASSED',
      trialResult: 'PASSED',
      interviewNote: 'Tự tin',
    });

    const sent = await events(id);
    expect(sent.map((e) => e.stage)).toEqual([
      'APPLIED',
      'CV_PASSED',
      'INVITED',
      'INVITED',
      'HIRED',
    ]);
    expect(sent[3].invitation).toMatchObject({ online: true, trialSubject: 'Toán' });
    expect(sent[4]).toMatchObject({ code: hired.code, invitation: null });
    // Hired: recruitment is over.
    await post(`/tutors/${id}/recruitment/results`, { round: 'TRIAL', result: 'FAILED' }).expect(
      409,
    );
  });

  it('rejects at any round with a reason and an e-mail; only an Admin recruits', async () => {
    const { who, id } = await applicant();
    await http().post('/tutors/me/submit').set(who).expect(200);
    // Staff review items, but never recruit (docs/11 §4).
    await post(`/tutors/${id}/recruitment/cv`, {}, staff).expect(403);
    await post(`/tutors/${id}/recruitment/invite`, inviteBody(), staff).expect(403);
    await post(
      `/tutors/${id}/recruitment/results`,
      { round: 'TRIAL', result: 'PASSED' },
      staff,
    ).expect(403);
    await post(`/tutors/${id}/review`, { decision: 'REJECT', reason: 'x' }, staff).expect(403);
    await http().get('/tutors/recruitment/defaults').set(staff).expect(403);
    expect((await http().get('/tutors/recruitment/defaults').set(admin).expect(200)).body).toEqual({
      centreAddress: '12 Lê Lợi, Quận 1, TP Hồ Chí Minh',
    });
    await post(`/tutors/${id}/recruitment/cv`, {}, as('ADMIN', id)).expect(403); // themselves

    await post(`/tutors/${id}/recruitment/cv`, {}).expect(200);
    await post(`/tutors/${id}/recruitment/invite`, inviteBody()).expect(200);
    await post(`/tutors/${id}/recruitment/results`, { round: 'TRIAL', result: 'FAILED' }).expect(
      200,
    );
    const { body } = await post(`/tutors/${id}/review`, {
      decision: 'REJECT',
      reason: 'Chưa đạt dạy thử',
    }).expect(200);
    expect(body).toMatchObject({ status: 'REJECTED', recruitment: { stage: 'REJECTED' } });
    expect((await events(id)).at(-1)).toMatchObject({
      stage: 'REJECTED',
      reason: 'Chưa đạt dạy thử',
      code: null,
    });
  });
});
