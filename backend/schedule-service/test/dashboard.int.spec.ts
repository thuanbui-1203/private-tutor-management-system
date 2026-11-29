/**
 * The centre's console (docs/08 P7): GET /sessions/dashboard counts open disputes, Tutor ratings to
 * moderate, minors' leave requests waiting for the primary Parent and upcoming trial Sessions;
 * Admin and Staff only.
 *   docker compose up -d postgres && pnpm --filter @tms/schedule-service test:int
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { todayInVietnam } from '@tms/common';
import type { Prisma } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, type TestDb } from './support';

const HOUR = 3_600_000;

describe('Schedule: the centre console (docs/08 P7)', () => {
  let env: TestDb;
  let app: INestApplication;

  beforeAll(async () => {
    env = await createTestDb('schedule_dash_it');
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
  async function session(
    hoursFromNow: number,
    data: Partial<Prisma.SessionUncheckedCreateInput> = {},
  ) {
    const startsAt = new Date(Date.now() + hoursFromNow * HOUR);
    return prisma().session.create({
      data: {
        classId: randomUUID(),
        tutorId: randomUUID(),
        date: new Date(`${todayInVietnam(startsAt)}T00:00:00Z`),
        startTime: '18:00',
        endTime: '19:00',
        startsAt,
        endsAt: new Date(startsAt.getTime() + HOUR),
        ...data,
      },
    });
  }
  async function confirmation(sessionId: string, status: 'PENDING' | 'DISPUTED' | 'UPHELD') {
    const s = await prisma().session.findUniqueOrThrow({ where: { id: sessionId } });
    return prisma().sessionConfirmation.create({
      data: {
        sessionId,
        classId: s.classId,
        tutorId: s.tutorId,
        studentId: randomUUID(),
        status,
        openedAt: new Date(),
        dueAt: new Date(Date.now() + 48 * HOUR),
      },
    });
  }

  it('counts what waits for the centre; trials not taught yet, nearest first', async () => {
    const past = await session(-3);
    await confirmation(past.id, 'DISPUTED');
    await confirmation(past.id, 'DISPUTED');
    await confirmation(past.id, 'PENDING');
    await confirmation(past.id, 'UPHELD');
    const rated = await confirmation(past.id, 'PENDING');
    for (const [status, month] of [
      ['PENDING', '2026-10'],
      ['APPROVED', '2026-11'],
    ] as const) {
      await prisma().tutorRating.create({
        data: {
          confirmationId: status === 'PENDING' ? rated.id : randomUUID(),
          sessionId: past.id,
          tutorId: past.tutorId,
          studentId: randomUUID(),
          month,
          score: 5,
          status,
          submittedBy: randomUUID(),
        },
      });
    }
    const later = await session(30);
    for (const status of ['PENDING_PARENT', 'ACCEPTED'] as const) {
      await prisma().leaveRequest.create({
        data: {
          sessionId: later.id,
          classId: later.classId,
          studentId: randomUUID(),
          reason: 'Em đi khám răng',
          status,
          late: false,
          submittedBy: randomUUID(),
          submittedRole: 'STUDENT',
        },
      });
    }
    const soon = await session(5, { kind: 'TRIAL' });
    const sooner = await session(2, { kind: 'TRIAL' });
    await session(-5, { kind: 'TRIAL', status: 'COMPLETED' }); // taught already
    await session(8, { kind: 'TRIAL', status: 'CANCELLED' });
    await session(6); // a regular Session is not a trial

    for (const role of ['STAFF', 'ADMIN']) {
      const res = await http().get('/sessions/dashboard').set(as(role)).expect(200);
      expect(res.body).toMatchObject({
        openDisputes: 2,
        pendingRatings: 1,
        leaveAwaitingParent: 1,
        upcomingTrials: 2,
      });
      expect(res.body.nextTrials.map((s: { id: string }) => s.id)).toEqual([sooner.id, soon.id]);
      expect(res.body.nextTrials[0]).toMatchObject({ kind: 'TRIAL', classId: sooner.classId });
    }
  });

  it('is the centre’s only: Tutors and families get 403', async () => {
    for (const role of ['TUTOR', 'PARENT', 'STUDENT'])
      await http().get('/sessions/dashboard').set(as(role)).expect(403);
  });
});
