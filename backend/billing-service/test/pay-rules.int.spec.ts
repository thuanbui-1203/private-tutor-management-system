/**
 * docs/08 P6: what the family is charged and what the Tutor is paid at the edges of C3–C6, with the
 * same calls the event consumers make (AttendanceRecorded / AttendanceCorrected: charge, then work;
 * SessionReviewChanged: whether the work may be paid).
 *   C3 trial: free for the family, full rate for the Tutor, nobody came → no pay.
 *   C4 late leave (ABSENT): charged per chargeAbsent, no pay for that Student; one Student there
 *      still makes the Session paid once (BR-PY-01).
 *   C5 leave in time (EXCUSED): not charged, not paid.
 *   C6 not paid until the family's confirmation is settled; a dispute holds it until resolved.
 *   docker compose up -d postgres && pnpm --filter @tms/billing-service test:int
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  createEvent,
  type AttendanceStatus,
  type EventData,
  type SessionReviewStatus,
} from '@tms/contracts';
import { BANK_POLICY_VERSION } from '../src/bank/bank-accounts.service';
import { ChargesService } from '../src/charges/charges.service';
import { CopiesService } from '../src/copies/copies.service';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { WorkService } from '../src/payroll/work.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, type TestDb } from './support';

/** A month in the past, so its Sessions are past the 48-hour edit window. */
const PERIOD = '2026-01';
const FEE = 200_000;
const RATE = 150_000;

describe('Billing: charges and pay at the edges of docs/08 C3–C6', () => {
  let env: TestDb;
  let app: INestApplication;
  const admin = as('ADMIN');
  const legacySession = randomUUID();

  beforeAll(async () => {
    env = await createTestDb('billing_p6_it', {
      // Work from before P6, twice for one Session (a WORK and its ADJUSTMENT).
      '20261129400000_session_reviews': async (db) => {
        for (const kind of ['WORK', 'ADJUSTMENT']) {
          await db.query(
            `INSERT INTO work_items (id, kind, session_id, class_id, tutor_id, date, period, attended, rate, amount, updated_at)
             VALUES ($1, $2, $3, $4, $5, '2025-12-10', '2025-12', true, 100000, 100000, now())`,
            [randomUUID(), kind, legacySession, randomUUID(), randomUUID()],
          );
        }
      },
    });
    process.env.BANK_DATA_KEY = randomBytes(32).toString('base64');
    process.env.PAYOUT_MODE = 'sandbox';
    process.env.PAYOUT_WEBHOOK_SECRET = randomBytes(32).toString('hex');
    const { AppModule } = await import('../src/app.module');
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await env?.close();
    delete process.env.PAYOUT_MODE;
    delete process.env.PAYOUT_WEBHOOK_SECRET;
  });

  beforeEach(async () => {
    // One Tutor's work at a time in the preview totals.
    await env.db.query('TRUNCATE work_items CASCADE');
    await env.db.query('DELETE FROM session_reviews WHERE session_id <> $1', [legacySession]);
  });

  const prisma = () => app.get(PrismaService);
  const http = () => request(app.getHttpServer());
  let seq = 0;
  const tick = () => new Date(Date.UTC(2026, 0, 31) + seq++ * 1000).toISOString();

  /** A Tutor with a consented bank account and a Class with a fee and a rate. */
  async function tutorClass(over: Partial<EventData<'ClassCreated'>> = {}) {
    const tutor = as('TUTOR');
    const classId = randomUUID();
    const event = createEvent(
      'ClassCreated',
      {
        classId,
        tutorId: tutor['x-user-id'],
        feeType: 'PER_SESSION',
        feeAmount: FEE,
        chargeAbsent: true,
        effectiveFrom: '2025-01',
        ...over,
      },
      { correlationId: randomUUID() },
    );
    await prisma().$transaction((tx) =>
      app.get(CopiesService).onClass(event as never, tx as never),
    );
    await http()
      .put('/billing/bank-account')
      .set(tutor)
      .send({
        bankBin: '970436',
        accountNumber: '12345678',
        accountName: 'NGUYEN VAN A',
        consent: true,
        policyVersion: BANK_POLICY_VERSION,
      })
      .expect(200);
    // The Class's own hourly rate (ClassPayRateSet, docs/11 §1); a trial is paid by the rank.
    if (over.kind !== 'TRIAL') {
      await prisma().$transaction((tx) =>
        app.get(WorkService).onClassRate(tx, {
          data: {
            classId,
            tutorId: tutor['x-user-id'],
            ratePerHour: RATE,
            setBy: randomUUID(),
            effectiveFrom: '2025-01-01',
          },
        }),
      );
    }
    return { tutor, classId };
  }

  async function student(classId: string, classKind: 'REGULAR' | 'TRIAL' = 'REGULAR') {
    const studentId = randomUUID();
    const created = createEvent(
      'StudentCreated',
      {
        studentId,
        fullName: 'Lê Minh Châu',
        payerContact: { name: 'Lan', email: 'lan@example.com' },
      },
      { correlationId: randomUUID() },
    );
    await prisma().$transaction((tx) =>
      app.get(CopiesService).onStudent(created as never, tx as never),
    );
    const enrolled = createEvent(
      'StudentEnrolled',
      {
        enrollmentId: randomUUID(),
        classId,
        studentId,
        studentName: 'Lê Minh Châu',
        feeType: 'PER_SESSION',
        status: 'ACTIVE',
        joinedAt: '2025-12-01',
        classKind,
      },
      { correlationId: randomUUID() },
    );
    await prisma().$transaction((tx) =>
      app.get(EnrollmentsService).onEnrolled(enrolled as never, tx as never),
    );
    return studentId;
  }

  const session = (classId: string) => ({ sessionId: randomUUID(), classId, date: `${PERIOD}-15` });
  type S = ReturnType<typeof session>;

  /** What the AttendanceRecorded / AttendanceCorrected consumer does; Sessions last 1 hour. */
  const attend = (s: S, studentId: string, status: AttendanceStatus) =>
    prisma().$transaction(async (tx) => {
      const policy = await tx.feePolicy.findFirst({ where: { classId: s.classId } });
      await app.get(WorkService).onSessionTimes(tx, {
        occurredAt: '2026-01-01T00:00:00.000Z',
        data: {
          sessionId: s.sessionId,
          classId: s.classId,
          tutorId: policy!.tutorId,
          startAt: `${s.date}T03:00:00.000Z`,
          endAt: `${s.date}T04:00:00.000Z`,
          status: 'COMPLETED',
          presentStudentIds: [],
        },
      });
      await app.get(ChargesService).reconcile(tx, { ...s, studentId, status });
      await app.get(WorkService).onAttendance(tx, { ...s, studentId, status, occurredAt: tick() });
    });
  const review = (s: S, status: SessionReviewStatus, occurredAt = tick()) =>
    prisma().$transaction((tx) => app.get(WorkService).onReview(tx, { ...s, status, occurredAt }));

  const charged = async (s: S, studentId: string) =>
    (
      await prisma().invoiceItem.findMany({
        where: { sessionId: s.sessionId, studentId, superseded: false },
      })
    ).reduce((sum, i) => sum + i.amount, 0);
  const work = async (t: { tutor: Record<string, string> }, s: S) =>
    (
      await http().get('/billing/payroll/work').query({ period: PERIOD }).set(t.tutor).expect(200)
    ).body.find((w: { sessionId: string }) => w.sessionId === s.sessionId);
  const preview = async () =>
    (await http().get('/billing/payroll/preview').query({ period: PERIOD }).set(admin).expect(200))
      .body;

  // ---------------------------------------------------------------- C5

  it('C5: leave in time (EXCUSED) → not charged, not paid', async () => {
    const t = await tutorClass();
    const an = await student(t.classId);
    const s = session(t.classId);
    await attend(s, an, 'EXCUSED');
    await review(s, 'CLEARED');
    expect(await charged(s, an)).toBe(0);
    expect(await work(t, s)).toMatchObject({ attended: false, amount: 0, status: 'NOT_PAYABLE' });
    expect((await preview()).total).toBe(0);
  });

  // ---------------------------------------------------------------- C4

  it('C4: late leave (ABSENT) → charged per chargeAbsent, the Tutor not paid', async () => {
    const t = await tutorClass();
    const an = await student(t.classId);
    const s = session(t.classId);
    await attend(s, an, 'ABSENT');
    await review(s, 'CLEARED');
    expect(await charged(s, an)).toBe(FEE);
    expect(await work(t, s)).toMatchObject({ attended: false, amount: 0, status: 'NOT_PAYABLE' });
    expect((await preview()).total).toBe(0);
  });

  it('C4 with chargeAbsent off: late leave is neither charged nor paid', async () => {
    const t = await tutorClass({ chargeAbsent: false });
    const an = await student(t.classId);
    const s = session(t.classId);
    await attend(s, an, 'ABSENT');
    await review(s, 'CLEARED');
    expect(await charged(s, an)).toBe(0);
    expect(await work(t, s)).toMatchObject({ amount: 0, status: 'NOT_PAYABLE' });
  });

  it('C4 in a group: the absent Student is charged, the Session is paid once for the one who came', async () => {
    const t = await tutorClass();
    const [an, binh, chi] = [
      await student(t.classId),
      await student(t.classId),
      await student(t.classId),
    ];
    const s = session(t.classId);
    await attend(s, an, 'ABSENT'); // late leave
    await attend(s, binh, 'EXCUSED'); // leave in time
    await attend(s, chi, 'PRESENT');
    await review(s, 'CLEARED');
    expect([await charged(s, an), await charged(s, binh), await charged(s, chi)]).toEqual([
      FEE,
      0,
      FEE,
    ]);
    expect(await work(t, s)).toMatchObject({ attended: true, amount: RATE, status: 'ELIGIBLE' });
    expect((await preview()).total).toBe(RATE);
  });

  // ---------------------------------------------------------------- C3

  it('C3: a trial Session is free and paid rank × hours; with the Student absent, still free and unpaid', async () => {
    const t = await tutorClass({ feeAmount: 0, chargeAbsent: false, kind: 'TRIAL' });
    const an = await student(t.classId, 'TRIAL');
    const held = session(t.classId);
    await attend(held, an, 'PRESENT');
    await review(held, 'CLEARED');
    expect(await charged(held, an)).toBe(0);
    // "Phí học thử": rank C, 50.000 VND / h × 1 h (docs/11 §1).
    expect(await work(t, held)).toMatchObject({ amount: 50_000, status: 'ELIGIBLE' });

    const missed = session(t.classId);
    await attend(missed, an, 'ABSENT'); // late leave from a trial
    await review(missed, 'CLEARED');
    expect(await charged(missed, an)).toBe(0);
    expect(await work(t, missed)).toMatchObject({ amount: 0, status: 'NOT_PAYABLE' });
    expect((await preview()).total).toBe(50_000);
  });

  // ---------------------------------------------------------------- C6

  it('C6: taught but not confirmed yet → AWAITING_CONFIRMATION, left out of the run', async () => {
    const t = await tutorClass();
    const an = await student(t.classId);
    const s = session(t.classId);
    await attend(s, an, 'PRESENT');
    expect(await work(t, s)).toMatchObject({ amount: RATE, status: 'AWAITING_CONFIRMATION' });
    await review(s, 'AWAITING');
    const p = await preview();
    expect(p.total).toBe(0);
    expect(p.unsettled).toEqual({ awaitingConfirmation: 1, disputed: 0 });
    await http().post('/billing/payroll/runs').set(admin).send({ period: PERIOD }).expect(422);

    await review(s, 'CLEARED');
    expect(await work(t, s)).toMatchObject({ status: 'ELIGIBLE' });
    expect((await preview()).total).toBe(RATE);
  });

  it('C6: a dispute holds the pay until Staff resolve it; an older event never reopens it', async () => {
    const t = await tutorClass();
    const an = await student(t.classId);
    const s = session(t.classId);
    await attend(s, an, 'PRESENT');
    const disputedAt = tick();
    await review(s, 'DISPUTED', disputedAt);
    expect(await work(t, s)).toMatchObject({ status: 'DISPUTED' });
    expect((await preview()).unsettled).toEqual({ awaitingConfirmation: 0, disputed: 1 });

    // Dismissed: the Session stands and is paid.
    await review(s, 'CLEARED');
    await review(s, 'DISPUTED', disputedAt); // redelivered late: ignored
    expect(await work(t, s)).toMatchObject({ status: 'ELIGIBLE' });
    expect((await preview()).total).toBe(RATE);
  });

  it('C6 upheld: the corrected Attendance changes the charge and the pay, then the Session is paid as corrected', async () => {
    const t = await tutorClass();
    const an = await student(t.classId);
    const s = session(t.classId);
    await attend(s, an, 'PRESENT');
    await review(s, 'DISPUTED');
    expect(await charged(s, an)).toBe(FEE);

    // Staff uphold "my child was not there, we had told the centre in time": EXCUSED.
    await attend(s, an, 'EXCUSED');
    await review(s, 'CLEARED');
    expect(await charged(s, an)).toBe(0);
    expect(await work(t, s)).toMatchObject({ attended: false, amount: 0, status: 'NOT_PAYABLE' });
    expect((await preview()).total).toBe(0);
  });

  it('C6 after a run: an adjustment of a disputed Session waits too', async () => {
    const t = await tutorClass();
    const an = await student(t.classId);
    const s = session(t.classId);
    await attend(s, an, 'PRESENT');
    await review(s, 'CLEARED');
    const run = await http()
      .post('/billing/payroll/runs')
      .set(admin)
      .send({ period: PERIOD })
      .expect(201);
    expect(run.body.total).toBe(RATE);
    await http().post(`/billing/payroll/runs/${run.body.id}/cancel`).set(admin).expect(200);
    // Taken again after the cancel, then corrected while disputed.
    const again = await http()
      .post('/billing/payroll/runs')
      .set(admin)
      .send({ period: PERIOD })
      .expect(201);
    const approved = await http()
      .post(`/billing/payroll/runs/${again.body.id}/approve`)
      .set(admin)
      .expect(200);
    const token = (approved.body.payUrl as string).split('/').pop();
    await http()
      .post(`/billing/sandbox/payments/${token}`)
      .send({ outcome: 'SUCCESS' })
      .expect(200);

    await review(s, 'DISPUTED');
    await attend(s, an, 'ABSENT');
    const items = await http()
      .get('/billing/payroll/work')
      .query({ period: PERIOD })
      .set(t.tutor)
      .expect(200);
    expect(items.body.map((w: { kind: string; status: string }) => [w.kind, w.status])).toEqual([
      ['WORK', 'PAID'],
      ['ADJUSTMENT', 'DISPUTED'],
    ]);
    expect((await preview()).unsettled.disputed).toBe(1);
    await review(s, 'CLEARED');
    expect((await preview()).held).toEqual([
      expect.objectContaining({
        tutorId: t.tutor['x-user-id'],
        amount: -RATE,
        reason: 'NOTHING_TO_PAY',
      }),
    ]);
  });

  it('a Session with work from before P6 is CLEARED by the migration, and any real event wins', async () => {
    const reviews = () => prisma().sessionReview.findMany({ where: { sessionId: legacySession } });
    expect(await reviews()).toEqual([
      expect.objectContaining({ status: 'CLEARED', occurredAt: new Date(0) }),
    ]);
    await prisma().$transaction((tx) =>
      app.get(WorkService).onReview(tx, {
        sessionId: legacySession,
        classId: randomUUID(),
        status: 'DISPUTED',
        occurredAt: tick(),
      }),
    );
    expect((await reviews())[0].status).toBe('DISPUTED');
  });
});
