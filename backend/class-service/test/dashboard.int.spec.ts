/**
 * The centre's console (docs/08 P7): GET /learning-requests/dashboard counts the requests at each
 * open step, lists the oldest waiting for a Tutor and the requests whose trial is scheduled (with
 * their TRIAL Class); Admin and Staff only.
 *   docker compose up -d postgres && pnpm --filter @tms/class-service test:int
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { LearningRequestStatus } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, type TestDb } from './support';

describe('Class: the centre console (docs/08 P7)', () => {
  let env: TestDb;
  let app: INestApplication;

  beforeAll(async () => {
    env = await createTestDb('class_dash_it');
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
  const prisma = () => app.get(PrismaService);
  const request_ = (status: LearningRequestStatus, createdAt: string, studentName = 'Lê An') =>
    prisma().learningRequest.create({
      data: {
        studentId: randomUUID(),
        studentName,
        subject: 'Toán',
        grade: 8,
        status,
        createdBy: randomUUID(),
        createdAt: new Date(createdAt),
      },
    });

  it('counts each open step, the oldest waiting first, and the scheduled trials', async () => {
    const second = await request_('MATCHING', '2026-11-20T03:00:00Z', 'Trần Bảo');
    const first = await request_('SUBMITTED', '2026-11-10T03:00:00Z', 'Phạm Chi');
    const third = await request_('SUBMITTED', '2026-11-25T03:00:00Z');
    await request_('PROPOSED', '2026-11-01T03:00:00Z');
    const trial = await request_('TRIAL_SCHEDULED', '2026-11-02T03:00:00Z', 'Đỗ Linh');
    await request_('TRIAL_DONE', '2026-11-03T03:00:00Z');
    await request_('ENROLLED', '2026-10-01T03:00:00Z');
    await request_('CANCELLED', '2026-10-02T03:00:00Z');
    const tutorId = randomUUID();
    const trialClassId = randomUUID();
    await prisma().learningMatch.create({
      data: {
        requestId: trial.id,
        tutorId,
        payRate: 180_000,
        payRateSetBy: randomUUID(),
        status: 'CHOSEN',
        proposedBy: randomUUID(),
        trialClassId,
      },
    });
    await prisma().learningMatch.create({
      data: {
        requestId: trial.id,
        tutorId: randomUUID(),
        status: 'NOT_CHOSEN',
        proposedBy: tutorId,
      },
    });

    for (const role of ['STAFF', 'ADMIN']) {
      const res = await http().get('/learning-requests/dashboard').set(as(role)).expect(200);
      expect(res.body.counts).toEqual({
        SUBMITTED: 2,
        MATCHING: 1,
        PROPOSED: 1,
        TRIAL_SCHEDULED: 1,
        TRIAL_DONE: 1,
      });
      expect(res.body.waitingForMatch).toBe(3);
      expect(res.body.waiting.map((r: { id: string }) => r.id)).toEqual([
        first.id,
        second.id,
        third.id,
      ]);
      expect(res.body.waiting[0]).toMatchObject({ studentName: 'Phạm Chi', status: 'SUBMITTED' });
      expect(res.body.trials).toEqual([
        { requestId: trial.id, trialClassId, tutorId, studentName: 'Đỗ Linh', subject: 'Toán' },
      ]);
    }
  });

  it('is the centre’s only: Tutors and families get 403', async () => {
    for (const role of ['TUTOR', 'PARENT', 'STUDENT'])
      await http().get('/learning-requests/dashboard').set(as(role)).expect(403);
  });
});
