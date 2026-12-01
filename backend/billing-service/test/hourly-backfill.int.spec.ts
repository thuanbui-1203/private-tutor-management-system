/**
 * The move to hourly pay (docs/11 §1, S2) on data from before it: work already valued keeps its
 * per-Session amount, work still without a rate becomes rank C by the hour and is valued once
 * the Session's length arrives (SessionChanged), and trial Classes are recognised.
 *   docker compose up -d postgres && pnpm --filter @tms/billing-service test:int
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { WorkService } from '../src/payroll/work.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestDb, type TestDb } from './support';

const tutorId = randomUUID();
const regular = randomUUID();
const trial = randomUUID();
const valued = randomUUID();
const waiting = randomUUID();

describe('Billing: hourly pay on the data from before it (docs/11 §1)', () => {
  let env: TestDb;
  let app: INestApplication;

  beforeAll(async () => {
    env = await createTestDb('billing_hourly_it', {
      '20261202000000_hourly_pay': async (db) => {
        await db.query(
          `INSERT INTO fee_policies (class_id, effective_from, tutor_id, fee_type, fee_amount,
             charge_absent, updated_at)
           VALUES ($1, '2026-01', $3, 'PER_SESSION', 200000, true, now()),
                  ($2, '2026-01', $3, 'PER_SESSION', 0, false, now())`,
          [regular, trial, tutorId],
        );
        await db.query(
          `INSERT INTO pay_rates (class_id, effective_from, amount, set_by, updated_at)
           VALUES ($1, '2000-01', 180000, $2, now())`,
          [trial, randomUUID()],
        );
        await db.query(
          `INSERT INTO work_items (id, kind, session_id, class_id, tutor_id, date, period,
             attended, rate, amount, updated_at)
           VALUES (gen_random_uuid(), 'WORK', $1, $3, $4, '2026-01-10', '2026-01', true, 180000, 180000, now()),
                  (gen_random_uuid(), 'WORK', $2, $5, $4, '2026-01-12', '2026-01', true, NULL, NULL, now())`,
          [valued, waiting, trial, tutorId, regular],
        );
      },
    });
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

  const prisma = () => app.get(PrismaService);
  const item = (sessionId: string) => prisma().workItem.findFirst({ where: { sessionId } });

  it('keeps earned pay, makes the rest hourly at rank C, and knows the trial Classes', async () => {
    expect(await item(valued)).toMatchObject({ hourly: false, rate: 180_000, amount: 180_000 });
    expect(await item(waiting)).toMatchObject({
      hourly: true,
      rate: 50_000,
      rank: 'C',
      rateSource: 'RANK',
      amount: null,
    });
    const kinds = await prisma().feePolicy.findMany({
      where: { classId: { in: [regular, trial] } },
    });
    expect(Object.fromEntries(kinds.map((k) => [k.classId, k.kind]))).toEqual({
      [regular]: 'REGULAR',
      [trial]: 'TRIAL',
    });
  });

  it("the Session's length arrives: the waiting work is valued, the earned one is not touched", async () => {
    const times = (sessionId: string, classId: string, minutes: number) =>
      prisma().$transaction((tx) =>
        app.get(WorkService).onSessionTimes(tx, {
          occurredAt: new Date().toISOString(),
          data: {
            sessionId,
            classId,
            tutorId,
            startAt: '2026-01-12T03:00:00.000Z',
            endAt: new Date(
              Date.parse('2026-01-12T03:00:00.000Z') + minutes * 60_000,
            ).toISOString(),
            status: 'COMPLETED',
            presentStudentIds: [],
          },
        }),
      );
    await times(waiting, regular, 120);
    await times(valued, trial, 90);
    expect(await item(waiting)).toMatchObject({ minutes: 120, amount: 100_000 });
    expect(await item(valued)).toMatchObject({ hourly: false, minutes: null, amount: 180_000 });
    // An older event never overwrites a newer length.
    await prisma().$transaction((tx) =>
      app.get(WorkService).onSessionTimes(tx, {
        occurredAt: '2020-01-01T00:00:00.000Z',
        data: {
          sessionId: waiting,
          classId: regular,
          tutorId,
          startAt: '2026-01-12T03:00:00.000Z',
          endAt: '2026-01-12T03:30:00.000Z',
          status: 'SCHEDULED',
          presentStudentIds: [],
        },
      }),
    );
    expect(await item(waiting)).toMatchObject({ minutes: 120, amount: 100_000 });
  });
});
