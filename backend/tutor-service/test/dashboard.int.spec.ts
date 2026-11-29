/**
 * The centre's console (docs/08 P7): GET /tutors/dashboard counts the profiles waiting for a review
 * (SUBMITTED, or VERIFIED with a new item to check) and the VERIFIED pool; Admin and Staff only.
 *   docker compose up -d postgres && pnpm emulators   # in another terminal
 *   pnpm --filter @tms/tutor-service test:int
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, type TestDb } from './support';

const RTDB = process.env.TEST_RTDB ?? '127.0.0.1:9002';
const NS = `tutor-dash-it-${randomUUID().slice(0, 8)}`;

describe('Tutor: the centre console (docs/08 P7)', () => {
  let env: TestDb;
  let app: INestApplication;

  beforeAll(async () => {
    env = await createTestDb('tutor_dash_it');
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
  const prisma = () => app.get(PrismaService);
  async function profile(
    status: 'DRAFT' | 'SUBMITTED' | 'VERIFIED' | 'REJECTED',
    name: string,
    submittedAt: string | null,
    pendingSubject = false,
  ) {
    const tutorId = randomUUID();
    await prisma().tutorProfile.create({
      data: {
        tutorId,
        displayName: name,
        status,
        submittedAt: submittedAt ? new Date(submittedAt) : null,
        subjects: {
          create: [{ subject: 'Toán', gradeFrom: 6, gradeTo: 9, status: 'VERIFIED' }],
        },
      },
    });
    if (pendingSubject)
      await prisma().tutorSubject.create({ data: { tutorId, subject: 'Lý', status: 'PENDING' } });
    return tutorId;
  }

  it('counts profiles waiting for a review, the oldest first, and the VERIFIED pool', async () => {
    const newer = await profile('SUBMITTED', 'Cô Hạnh', '2026-11-20T03:00:00Z');
    const older = await profile('VERIFIED', 'Thầy Dũng', '2026-11-02T03:00:00Z', true);
    await profile('VERIFIED', 'Cô Mai', '2026-10-01T03:00:00Z');
    await profile('DRAFT', 'Chưa gửi', null);
    await profile('REJECTED', 'Không đạt', '2026-10-05T03:00:00Z');

    for (const role of ['STAFF', 'ADMIN']) {
      const res = await http().get('/tutors/dashboard').set(as(role)).expect(200);
      expect(res.body).toMatchObject({ waitingReview: 2, verified: 2 });
      expect(res.body.waiting.map((t: { tutorId: string }) => t.tutorId)).toEqual([older, newer]);
      expect(res.body.waiting[0]).toMatchObject({ displayName: 'Thầy Dũng', status: 'VERIFIED' });
    }
  });

  it('is the centre’s only: Tutors and families get 403', async () => {
    for (const role of ['TUTOR', 'PARENT', 'STUDENT'])
      await http().get('/tutors/dashboard').set(as(role)).expect(403);
  });
});
