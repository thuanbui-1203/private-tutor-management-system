/**
 * A free trial (docs/08 P4, C3): the family is never billed for a TRIAL Class's Sessions and the
 * Tutor is paid their rank's rate × the scheduled hours, shown as "Phí học thử" (docs/11 §1). The
 * usual WorkItem rules still apply: nobody came, no pay.
 *   docker compose up -d postgres && pnpm --filter @tms/billing-service test:int
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createEvent, type AttendanceStatus, type EventData } from '@tms/contracts';
import { ChargesService } from '../src/charges/charges.service';
import { CopiesService } from '../src/copies/copies.service';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { WorkService } from '../src/payroll/work.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, type TestDb } from './support';

const PERIOD = '2026-01';

describe('Billing: free trial, full pay (docs/08 C3)', () => {
  let env: TestDb;
  let app: INestApplication;
  const admin = as('ADMIN');

  beforeAll(async () => {
    env = await createTestDb('billing_trial_it');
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
  const http = () => request(app.getHttpServer());
  let seq = 0;

  async function classCreated(data: EventData<'ClassCreated'>) {
    const event = createEvent('ClassCreated', data, { correlationId: randomUUID() });
    const copies = app.get(CopiesService);
    await prisma().$transaction((tx) => copies.onClass(event as never, tx as never));
  }
  async function trialClass(tutorId: string) {
    const classId = randomUUID();
    await classCreated({
      classId,
      tutorId,
      feeType: 'PER_SESSION',
      feeAmount: 0,
      chargeAbsent: false,
      effectiveFrom: PERIOD,
      kind: 'TRIAL',
    });
    return classId;
  }
  async function student() {
    const studentId = randomUUID();
    const event = createEvent(
      'StudentCreated',
      {
        studentId,
        fullName: 'Lê Minh Châu',
        payerContact: { name: 'Lan', email: 'lan@example.com' },
      },
      { correlationId: randomUUID() },
    );
    const copies = app.get(CopiesService);
    await prisma().$transaction((tx) => copies.onStudent(event as never, tx as never));
    return studentId;
  }
  /** The trial Student joins (PER_SESSION: billing only copies it) and attends one Session. */
  async function trialSession(classId: string, tutorId: string, status: AttendanceStatus) {
    const studentId = await student();
    const enrolled = createEvent(
      'StudentEnrolled',
      {
        enrollmentId: randomUUID(),
        classId,
        tutorId,
        studentId,
        studentName: 'Lê Minh Châu',
        feeType: 'PER_SESSION',
        status: 'ACTIVE',
        joinedAt: `${PERIOD}-05`,
        classKind: 'TRIAL',
      },
      { correlationId: randomUUID() },
    );
    const enrollments = app.get(EnrollmentsService);
    await prisma().$transaction((tx) => enrollments.onEnrolled(enrolled as never, tx as never));
    const fact = { sessionId: randomUUID(), classId, studentId, date: `${PERIOD}-10`, status };
    // A 90-minute trial Session (SessionChanged), then what the AttendanceRecorded consumer does:
    // charges, then the Tutor's work.
    await prisma().$transaction(async (tx) => {
      await app.get(WorkService).onSessionTimes(tx, {
        occurredAt: '2026-01-01T00:00:00.000Z',
        data: {
          sessionId: fact.sessionId,
          classId,
          tutorId,
          startAt: `${PERIOD}-10T10:00:00.000Z`,
          endAt: `${PERIOD}-10T11:30:00.000Z`,
          status: 'COMPLETED',
          presentStudentIds: [],
        },
      });
      await app.get(ChargesService).reconcile(tx, fact);
      await app.get(WorkService).onAttendance(tx, {
        ...fact,
        occurredAt: new Date(Date.UTC(2026, 0, 10) + seq++ * 1000).toISOString(),
      });
    });
    return { studentId, sessionId: fact.sessionId };
  }

  it('a trial Session: no invoice for the family, rank × hours for the Tutor, "Phí học thử"', async () => {
    const tutorId = randomUUID();
    const classId = await trialClass(tutorId);
    expect(await prisma().payRate.count({ where: { classId } })).toBe(0);

    const { studentId, sessionId } = await trialSession(classId, tutorId, 'PRESENT');
    expect(await prisma().invoice.count({ where: { studentId } })).toBe(0);
    expect(await prisma().invoiceItem.count({ where: { studentId } })).toBe(0);
    const work = await prisma().workItem.findMany({ where: { sessionId } });
    // Rank C: 50.000 VND / h × 1,5 h.
    expect(work).toEqual([
      expect.objectContaining({
        kind: 'WORK',
        tutorId,
        attended: true,
        hourly: true,
        minutes: 90,
        rate: 50_000,
        rateSource: 'RANK',
        amount: 75_000,
      }),
    ]);

    // The Tutor sees it in their work.
    const seen = await http()
      .get('/billing/payroll/work')
      .query({ period: PERIOD })
      .set(as('TUTOR', tutorId))
      .expect(200);
    expect(seen.body).toEqual([expect.objectContaining({ sessionId, amount: 75_000 })]);

    // The payroll page labels it a trial.
    const page = await http()
      .get('/billing/payroll/classes')
      .query({ period: PERIOD })
      .set(admin)
      .expect(200);
    expect(page.body.rows).toContainEqual(
      expect.objectContaining({ classId, kind: 'TRIAL', pay: 75_000, revenueIssued: 0 }),
    );
  });

  it('nobody came to the trial: no pay, still no invoice', async () => {
    const tutorId = randomUUID();
    const classId = await trialClass(tutorId);
    const { studentId, sessionId } = await trialSession(classId, tutorId, 'ABSENT');
    expect(await prisma().invoiceItem.count({ where: { studentId } })).toBe(0);
    const [work] = await prisma().workItem.findMany({ where: { sessionId } });
    expect(work).toMatchObject({ attended: false, amount: 0 });
  });

  it('a trialPay on an older ClassCreated is ignored: no per-Session rate any more', async () => {
    const tutorId = randomUUID();
    const classId = randomUUID();
    const copies = app.get(CopiesService);
    const old = {
      eventId: randomUUID(),
      eventType: 'ClassCreated',
      occurredAt: new Date().toISOString(),
      correlationId: randomUUID(),
      version: 1,
      data: {
        classId,
        tutorId,
        feeType: 'PER_SESSION',
        feeAmount: 0,
        chargeAbsent: false,
        effectiveFrom: PERIOD,
        kind: 'TRIAL',
        trialPay: { amount: 999_000, setBy: randomUUID() },
      },
    };
    await prisma().$transaction((tx) => copies.onClass(old as never, tx as never));
    expect(await prisma().payRate.count({ where: { classId } })).toBe(0);
    expect(await prisma().feePolicy.findFirst({ where: { classId } })).toMatchObject({
      kind: 'TRIAL',
    });
  });
});
