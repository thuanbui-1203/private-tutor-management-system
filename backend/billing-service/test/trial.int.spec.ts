/**
 * A free trial (docs/08 P4, C3): the family is never billed for a TRIAL Class's Sessions and the
 * Tutor is paid the match's full rate, set by an Admin and carried on ClassCreated (`trialPay`). The usual WorkItem
 * rules still apply: nobody came, no pay.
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
  /** The Admin who set the match's rate in class-service (Staff never set pay, P0). */
  const rateAdminId = randomUUID();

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
  async function trialClass(tutorId: string, payRate = 180_000) {
    const classId = randomUUID();
    await classCreated({
      classId,
      tutorId,
      feeType: 'PER_SESSION',
      feeAmount: 0,
      chargeAbsent: false,
      effectiveFrom: PERIOD,
      kind: 'TRIAL',
      trialPay: { amount: payRate, setBy: rateAdminId },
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
    // What the AttendanceRecorded consumer does: charges, then the Tutor's work.
    await prisma().$transaction(async (tx) => {
      await app.get(ChargesService).reconcile(tx, fact);
      await app.get(WorkService).onAttendance(tx, {
        ...fact,
        occurredAt: new Date(Date.UTC(2026, 0, 10) + seq++ * 1000).toISOString(),
      });
    });
    return { studentId, sessionId: fact.sessionId };
  }

  it('a trial Session: no invoice for the family, the full match rate for the Tutor', async () => {
    const tutorId = randomUUID();
    const classId = await trialClass(tutorId);
    expect(
      await prisma().payRate.findMany({
        where: { classId },
        select: { amount: true, setBy: true },
      }),
    ).toEqual([{ amount: 180_000, setBy: rateAdminId }]);

    const { studentId, sessionId } = await trialSession(classId, tutorId, 'PRESENT');
    expect(await prisma().invoice.count({ where: { studentId } })).toBe(0);
    expect(await prisma().invoiceItem.count({ where: { studentId } })).toBe(0);
    const work = await prisma().workItem.findMany({ where: { sessionId } });
    expect(work).toEqual([
      expect.objectContaining({
        kind: 'WORK',
        tutorId,
        attended: true,
        rate: 180_000,
        amount: 180_000,
      }),
    ]);

    // The Tutor sees it in their work at the full rate.
    const seen = await http()
      .get('/billing/payroll/work')
      .query({ period: PERIOD })
      .set(as('TUTOR', tutorId))
      .expect(200);
    expect(seen.body).toEqual([expect.objectContaining({ sessionId, amount: 180_000 })]);
  });

  it('nobody came to the trial: no pay, still no invoice', async () => {
    const tutorId = randomUUID();
    const classId = await trialClass(tutorId);
    const { studentId, sessionId } = await trialSession(classId, tutorId, 'ABSENT');
    expect(await prisma().invoiceItem.count({ where: { studentId } })).toBe(0);
    const [work] = await prisma().workItem.findMany({ where: { sessionId } });
    expect(work).toMatchObject({ attended: false, amount: 0 });
  });

  it('a redelivered ClassCreated changes no rate (an Admin may still set the next one)', async () => {
    const tutorId = randomUUID();
    const classId = await trialClass(tutorId, 150_000);
    await http()
      .put(`/billing/payroll/rates/${classId}`)
      .set(admin)
      .send({ amount: 160_000 })
      .expect(200);
    const rates = () =>
      prisma().payRate.findMany({
        where: { classId },
        orderBy: { effectiveFrom: 'asc' },
        select: { effectiveFrom: true, amount: true },
      });
    const before = await rates();
    expect(before.map((r) => r.amount)).toEqual([150_000, 160_000]);
    await classCreated({
      classId,
      tutorId,
      feeType: 'PER_SESSION',
      feeAmount: 0,
      chargeAbsent: false,
      effectiveFrom: PERIOD,
      kind: 'TRIAL',
      trialPay: { amount: 999_000, setBy: rateAdminId },
    });
    expect(await rates()).toEqual(before);
  });

  it('a regular Class gets no rate from its ClassCreated', async () => {
    const classId = randomUUID();
    await classCreated({
      classId,
      tutorId: randomUUID(),
      feeType: 'PER_SESSION',
      feeAmount: 200_000,
      chargeAbsent: true,
      effectiveFrom: PERIOD,
      kind: 'REGULAR',
    });
    expect(await prisma().payRate.count({ where: { classId } })).toBe(0);
  });
});
