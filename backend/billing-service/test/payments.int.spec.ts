/**
 * Integration tests for #20: Payments, Reversals, balances, revenue, VietQR and the internal
 * open-invoices check, with a fake student-service for the Payer check.
 *   docker compose up -d postgres && pnpm --filter @tms/billing-service test:int
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { AuthUser } from '@tms/common';
import { createEvent, type AttendanceStatus, type EventData, type EventType } from '@tms/contracts';
import { ChargesService } from '../src/charges/charges.service';
import { CopiesService } from '../src/copies/copies.service';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { LifecycleService } from '../src/invoices/lifecycle.service';
import { PaymentsService } from '../src/payments/payments.service';
import { crc16 } from '../src/payments/vietqr';
import { BANK_POLICY_VERSION } from '../src/bank/bank-accounts.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, type TestDb } from './support';

const vn = (local: string) => new Date(`${local}+07:00`);

describe('Billing: Payments, Reversals and reports (#20)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fakeStudents: Server;
  const access = new Map<string, [string, boolean]>();

  beforeAll(async () => {
    env = await createTestDb('billing_pay_it');
    fakeStudents = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const [, , , id] = url.pathname.split('/');
      const userId = url.searchParams.get('userId')!;
      const [relation, isPayer] = access.get(`${id}:${userId}`) ?? [null, false];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ studentId: id, userId, relation, isPayer }));
    });
    await new Promise<void>((r) => fakeStudents.listen(0, '127.0.0.1', r));
    process.env.STUDENT_SERVICE_URL = `http://127.0.0.1:${(fakeStudents.address() as AddressInfo).port}`;
    process.env.BANK_DATA_KEY = Buffer.alloc(32, 7).toString('base64');
    const { AppModule } = await import('../src/app.module');
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await env?.close();
    await new Promise((r) => fakeStudents?.close(r));
  });

  const http = () => request(app.getHttpServer());
  const prisma = () => app.get(PrismaService);
  const payments = () => app.get(PaymentsService);
  type Handler = (e: never, tx: never) => Promise<void>;
  function handlerFor(type: EventType): Handler {
    const c = app.get(CopiesService);
    const ch = app.get(ChargesService);
    const en = app.get(EnrollmentsService);
    const map: Partial<Record<EventType, Handler>> = {
      ClassCreated: c.onClass.bind(c) as Handler,
      StudentCreated: c.onStudent.bind(c) as Handler,
      AttendanceRecorded: ((e: { data: EventData<'AttendanceRecorded'> }, tx: never) =>
        ch.reconcile(tx, e.data)) as Handler,
      StudentEnrolled: en.onEnrolled.bind(en) as Handler,
    };
    return map[type]!;
  }
  async function deliver<T extends EventType>(type: T, data: EventData<T>, occurredAt?: Date) {
    const event = createEvent(type, data, { correlationId: randomUUID(), occurredAt });
    await prisma().$transaction((tx) => handlerFor(type)(event as never, tx as never));
  }

  // The Class's Tutor: sees no tuition (docs/08 C10). Staff collect the money.
  const tutor = as('TUTOR');
  const tutorId = tutor['x-user-id'];
  const staff = as('STAFF');
  const me = { id: staff['x-user-id'], role: 'STAFF' } as AuthUser;
  let classId: string;
  beforeAll(async () => {
    classId = randomUUID();
    await deliver('ClassCreated', {
      classId,
      tutorId,
      feeType: 'PER_SESSION',
      feeAmount: 200_000,
      chargeAbsent: true,
      effectiveFrom: '2026-01',
    });
  });
  /** A centre Student that `teacher` teaches (student-service answers 'tutor' for them). */
  async function student(teacher = tutorId) {
    const studentId = randomUUID();
    await deliver('StudentCreated', {
      studentId,
      fullName: 'Nguyễn An',
      payerContact: { name: 'Lan', email: 'lan@example.com' },
    });
    access.set(`${studentId}:${teacher}`, ['tutor', false]);
    return studentId;
  }
  const attend = (
    studentId: string,
    date: string,
    status: AttendanceStatus = 'PRESENT',
    cls = classId,
  ) =>
    deliver('AttendanceRecorded', {
      sessionId: randomUUID(),
      studentId,
      classId: cls,
      date,
      status,
    });
  /** An ISSUED Monthly invoice of `sessions × 200,000` for `period`, due the 10th of the next month. */
  async function issued(period: string, sessions = 2, studentId?: string) {
    const s = studentId ?? (await student());
    for (let i = 1; i <= sessions; i++)
      await attend(s, `${period}-${String(i + 1).padStart(2, '0')}`);
    const [y, m] = period.split('-').map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    await app.get(LifecycleService).closeMonth(vn(`${next}-01T00:01:00`));
    const invoice = await prisma().invoice.findFirstOrThrow({
      where: { studentId: s, period, kind: 'MONTHLY' },
    });
    return { studentId: s, invoice };
  }
  const pay = (invoiceId: string, amount: number, who: Record<string, string> = staff) =>
    http()
      .post(`/billing/invoices/${invoiceId}/payments`)
      .set(who)
      .send({ amount, method: 'BANK_TRANSFER' });
  const status = async (id: string) =>
    (await prisma().invoice.findUniqueOrThrow({ where: { id } })).status;
  const received = async (invoiceId: string) =>
    (
      await env.db.query(
        `SELECT payload->'data' AS data FROM outbox_events WHERE event_type = 'PaymentReceived' AND payload->'data'->>'invoiceId' = $1 ORDER BY created_at`,
        [invoiceId],
      )
    ).rows.map((r) => r.data);

  it('rejects an overpayment; partial then full payment; PaymentReceived each time', async () => {
    const { invoice } = await issued('2028-03'); // 400,000
    const over = await pay(invoice.id, 400_001).expect(422);
    expect(over.body.outstanding).toBe(400_000);
    await pay(invoice.id, 0).expect(400);
    const first = await pay(invoice.id, 150_000).expect(201);
    expect(first.body).toMatchObject({ invoiceStatus: 'PARTIALLY_PAID', outstanding: 250_000 });
    await pay(invoice.id, 250_001).expect(422);
    const second = await pay(invoice.id, 250_000).expect(201);
    expect(second.body).toMatchObject({ invoiceStatus: 'PAID', outstanding: 0 });
    expect(await status(invoice.id)).toBe('PAID');
    await pay(invoice.id, 1).expect(409); // nothing left to take
    expect(await received(invoice.id)).toEqual([
      {
        invoiceId: invoice.id,
        invoiceKind: 'MONTHLY',
        amount: 150_000,
        method: 'BANK_TRANSFER',
        invoiceStatus: 'PARTIALLY_PAID',
      },
      {
        invoiceId: invoice.id,
        invoiceKind: 'MONTHLY',
        amount: 250_000,
        method: 'BANK_TRANSFER',
        invoiceStatus: 'PAID',
      },
    ]);
    // Only the centre records money, never a Tutor (docs/08 C10); never on a draft.
    await pay(invoice.id, 1, tutor).expect(403);
    await pay(invoice.id, 1, as('PARENT')).expect(403);
    const draftOwner = await student();
    await attend(draftOwner, '2028-09-02');
    const draft = await prisma().invoice.findFirstOrThrow({ where: { studentId: draftOwner } });
    await pay(draft.id, 1).expect(409);
    await http()
      .post(`/billing/invoices/${invoice.id}/payments`)
      .set(staff)
      .send({ amount: 1, method: 'CASH', paidAt: '2099-01-01T00:00:00Z' })
      .expect(422);
  });

  it('a Reversal of a full payment returns the Invoice to ISSUED, or OVERDUE once past due', async () => {
    const { invoice } = await issued('2028-04'); // due 2028-05-10
    const p = await payments().record(
      me,
      invoice.id,
      { amount: 400_000, method: 'CASH' },
      vn('2028-05-05T10:00:00'),
    );
    expect(p.invoiceStatus).toBe('PAID');
    const r = await payments().reverse(
      me,
      p.payment.id,
      { reason: 'Ghi nhầm hóa đơn' },
      vn('2028-05-06T10:00:00'),
    );
    expect(r.invoiceStatus).toBe('ISSUED');
    await expect(
      payments().reverse(me, p.payment.id, { reason: 'again' }, vn('2028-05-06T11:00:00')),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      payments().reverse(me, r.reversal.id, { reason: 'undo' }, vn('2028-05-06T11:00:00')),
    ).rejects.toMatchObject({ status: 409 });

    const late = await issued('2028-05'); // due 2028-06-10
    const lp = await payments().record(
      me,
      late.invoice.id,
      { amount: 400_000, method: 'MOMO' },
      vn('2028-06-09T10:00:00'),
    );
    const lr = await payments().reverse(
      me,
      lp.payment.id,
      { reason: 'Chuyển khoản bị hoàn' },
      vn('2028-06-15T10:00:00'),
    );
    expect(lr.invoiceStatus).toBe('OVERDUE');

    // Two payments, one reversed: back to PARTIALLY_PAID; paying while overdue stays OVERDUE.
    const two = await issued('2028-06'); // due 2028-07-10
    const a = await payments().record(
      me,
      two.invoice.id,
      { amount: 100_000, method: 'CASH' },
      vn('2028-07-01T10:00:00'),
    );
    await payments().record(
      me,
      two.invoice.id,
      { amount: 300_000, method: 'CASH' },
      vn('2028-07-02T10:00:00'),
    );
    expect(
      (await payments().reverse(me, a.payment.id, { reason: 'x' }, vn('2028-07-03T10:00:00')))
        .invoiceStatus,
    ).toBe('PARTIALLY_PAID');
    const stillLate = await payments().record(
      me,
      late.invoice.id,
      { amount: 100_000, method: 'CASH' },
      vn('2028-06-20T10:00:00'),
    );
    expect(stillLate.invoiceStatus).toBe('OVERDUE');
    expect((await received(late.invoice.id)).at(-1).invoiceStatus).toBe('PARTIALLY_PAID');
  });

  it('invoice detail lists the payment history with what is paid and still owed', async () => {
    const { invoice } = await issued('2028-02'); // 400,000
    const first = await pay(invoice.id, 150_000).expect(201);
    await http()
      .post(`/billing/payments/${first.body.payment.id}/reversal`)
      .set(staff)
      .send({ reason: 'Ghi nhầm' })
      .expect(201);
    await pay(invoice.id, 100_000).expect(201);
    const res = await http().get(`/billing/invoices/${invoice.id}`).set(staff).expect(200);
    expect(res.body).toMatchObject({ total: 400_000, paid: 100_000, outstanding: 300_000 });
    await http().get(`/billing/invoices/${invoice.id}`).set(tutor).expect(403);
    expect(
      res.body.payments.map((p: { kind: string; amount: number }) => [p.kind, p.amount]),
    ).toEqual([
      ['PAYMENT', 150_000],
      ['REVERSAL', 150_000],
      ['PAYMENT', 100_000],
    ]);
    expect(res.body.payments[1]).toMatchObject({
      reversesPaymentId: first.body.payment.id,
      note: 'Ghi nhầm',
    });
  });

  it('payments cannot be updated or deleted, only reversed', async () => {
    const { invoice } = await issued('2028-07');
    const p = await pay(invoice.id, 100_000).expect(201);
    await expect(
      env.db.query('UPDATE payments SET amount = 1 WHERE id = $1', [p.body.payment.id]),
    ).rejects.toThrow(/insert-only/);
    await expect(
      env.db.query('DELETE FROM payments WHERE id = $1', [p.body.payment.id]),
    ).rejects.toThrow(/insert-only/);
    const { rows } = await env.db.query('SELECT amount FROM payments WHERE id = $1', [
      p.body.payment.id,
    ]);
    expect(rows[0].amount).toBe(100_000);
  });

  it('paying an Enrollment invoice in full publishes PaymentReceived PAID with the enrollmentId', async () => {
    const monthly = randomUUID();
    await deliver('ClassCreated', {
      classId: monthly,
      tutorId,
      feeType: 'MONTHLY',
      feeAmount: 1_000_000,
      chargeAbsent: true,
      effectiveFrom: '2026-01',
    });
    const studentId = await student();
    const enrollmentId = randomUUID();
    await deliver(
      'StudentEnrolled',
      {
        enrollmentId,
        classId: monthly,
        studentId,
        studentName: 'An',
        feeType: 'MONTHLY',
        status: 'AWAITING_PAYMENT',
        joinedAt: '2028-08-01',
      },
      vn('2028-08-01T10:00:00'),
    );
    const invoice = await prisma().invoice.findFirstOrThrow({ where: { enrollmentId } });
    await pay(invoice.id, 400_000).expect(201);
    await pay(invoice.id, 600_000).expect(201);
    expect((await received(invoice.id)).at(-1)).toEqual({
      invoiceId: invoice.id,
      invoiceKind: 'ENROLLMENT',
      enrollmentId,
      amount: 600_000,
      method: 'BANK_TRANSFER',
      invoiceStatus: 'PAID',
    });
  });

  it('balance: what is still owed, for the centre and the Payer only', async () => {
    const studentId = await student();
    const a = await issued('2028-10', 2, studentId); // 400,000
    const b = await issued('2028-11', 1, studentId); // 200,000
    await pay(a.invoice.id, 150_000).expect(201);
    await pay(b.invoice.id, 200_000).expect(201); // paid off: no longer listed
    await attend(studentId, '2028-12-03'); // a draft, not owed yet
    const payer = as('PARENT');
    const secondary = as('PARENT');
    access.set(`${studentId}:${payer['x-user-id']}`, ['primary-parent', true]);
    access.set(`${studentId}:${secondary['x-user-id']}`, ['secondary-parent', false]);
    const res = await http().get(`/billing/students/${studentId}/balance`).set(payer).expect(200);
    expect(res.body).toMatchObject({ studentId, outstanding: 250_000 });
    expect(res.body.invoices).toEqual([
      expect.objectContaining({
        invoiceId: a.invoice.id,
        total: 400_000,
        paid: 150_000,
        outstanding: 250_000,
      }),
    ]);
    await http().get(`/billing/students/${studentId}/balance`).set(staff).expect(200);
    await http().get(`/billing/students/${studentId}/balance`).set(secondary).expect(404);
    await http().get(`/billing/students/${studentId}/balance`).set(tutor).expect(403);
    await http().get(`/billing/students/${randomUUID()}/balance`).set(staff).expect(404);
  });

  it("the Payer lists their child's issued invoices, paid ones included; others get 404", async () => {
    const studentId = await student();
    const paid = await issued('2029-10', 1, studentId);
    await pay(paid.invoice.id, 200_000).expect(201);
    const open = await issued('2029-11', 1, studentId);
    await attend(studentId, '2029-12-03'); // a draft: not listed
    const payer = as('PARENT');
    const secondary = as('PARENT');
    access.set(`${studentId}:${payer['x-user-id']}`, ['primary-parent', true]);
    access.set(`${studentId}:${secondary['x-user-id']}`, ['secondary-parent', false]);
    const res = await http().get(`/billing/students/${studentId}/invoices`).set(payer).expect(200);
    expect(res.body.map((i: { id: string; status: string }) => [i.id, i.status])).toEqual([
      [open.invoice.id, 'ISSUED'],
      [paid.invoice.id, 'PAID'],
    ]);
    // Paid / still owed and the payment history come with the list (docs/10 2.11).
    const [openRow, paidRow] = res.body;
    expect(openRow).toMatchObject({ paid: 0, outstanding: openRow.total, payments: [] });
    expect(paidRow).toMatchObject({ paid: 200_000, outstanding: 0 });
    expect(paidRow.payments).toEqual([
      expect.objectContaining({ kind: 'PAYMENT', amount: 200_000 }),
    ]);
    expect(paidRow.items).toBeUndefined();
    await http().get(`/billing/students/${studentId}/invoices`).set(staff).expect(200);
    await http().get(`/billing/students/${studentId}/invoices`).set(secondary).expect(404);
    await http().get(`/billing/students/${studentId}/invoices`).set(tutor).expect(403);
  });

  it("revenue: billed by month of service, collected by month received; the Admin's only", async () => {
    // The Admin sees the whole centre, other tests' Invoices included: compare before / after.
    const report = async () =>
      (
        await http()
          .get('/billing/reports/revenue')
          .query({ from: '2029-01', to: '2029-03' })
          .set(as('ADMIN'))
          .expect(200)
      ).body.months as { period: string; billed: number; collected: number }[];
    const cls = randomUUID();
    await deliver('ClassCreated', {
      classId: cls,
      tutorId: randomUUID(),
      feeType: 'PER_SESSION',
      feeAmount: 200_000,
      chargeAbsent: true,
      effectiveFrom: '2026-01',
    });
    const s = await student();
    for (const d of ['2029-01-05', '2029-01-12']) await attend(s, d, 'PRESENT', cls); // 400,000
    await app.get(LifecycleService).closeMonth(vn('2029-02-01T00:01:00'));
    const invoice = await prisma().invoice.findFirstOrThrow({
      where: { studentId: s, period: '2029-01' },
    });
    expect(invoice.total).toBe(400_000);
    const before = await report();
    const p = await payments().record(
      me,
      invoice.id,
      { amount: 300_000, method: 'CASH' },
      vn('2029-02-03T10:00:00'),
    );
    await payments().reverse(me, p.payment.id, { reason: 'x' }, vn('2029-03-01T09:00:00'));
    await payments().record(
      me,
      invoice.id,
      { amount: 100_000, method: 'CASH' },
      vn('2029-03-01T10:00:00'),
    );

    expect(before[0].billed).toBeGreaterThanOrEqual(400_000);
    const after = await report();
    expect(
      after.map((m, i) => [
        m.period,
        m.billed - before[i].billed,
        m.collected - before[i].collected,
      ]),
    ).toEqual([
      ['2029-01', 0, 0],
      ['2029-02', 0, 300_000],
      ['2029-03', 0, -300_000 + 100_000],
    ]);
    // Not a Tutor's (docs/08 C10), not Staff work (C2).
    for (const who of [tutor, staff]) {
      await http()
        .get('/billing/reports/revenue')
        .query({ from: '2029-01', to: '2029-03' })
        .set(who)
        .expect(403);
    }
    await http()
      .get('/billing/reports/revenue')
      .query({ from: '2029-03', to: '2029-01' })
      .set(as('ADMIN'))
      .expect(400);
  });

  it('VietQR payload for what is still owed', async () => {
    const { invoice } = await issued('2029-05');
    await pay(invoice.id, 100_000).expect(201);
    delete process.env.BILLING_BANK_BIN;
    await http().get(`/billing/invoices/${invoice.id}/qr`).set(staff).expect(503);
    process.env.BILLING_BANK_BIN = '970436';
    process.env.BILLING_BANK_ACCOUNT = '0011001234567';
    process.env.BILLING_BANK_ACCOUNT_NAME = 'NGUYEN VAN GIAO';
    const res = await http().get(`/billing/invoices/${invoice.id}/qr`).set(staff).expect(200);
    const code = `TMS ${invoice.id.slice(0, 8).toUpperCase()}`;
    expect(res.body).toMatchObject({ amount: 300_000, bankBin: '970436', description: code });
    const payload: string = res.body.payload;
    expect(payload).toContain('0010A000000727');
    expect(payload).toContain('0006970436');
    expect(payload).toContain('01130011001234567');
    expect(payload).toContain('5303704');
    expect(payload).toContain('5406300000');
    expect(payload).toContain('5802VN');
    expect(payload).toContain(`08${String(code.length).padStart(2, '0')}${code}`);
    expect(payload.slice(-8, -4)).toBe('6304');
    expect(payload.slice(-4)).toBe(crc16(payload.slice(0, -4)));
    expect(crc16('123456789')).toBe('29B1'); // CRC-16/CCITT-FALSE check value
    await pay(invoice.id, 300_000).expect(201);
    await http().get(`/billing/invoices/${invoice.id}/qr`).set(staff).expect(409); // paid
  });

  it('GET /internal/students/{id}/open-invoices lists what is not yet PAID or VOID', async () => {
    const studentId = await student();
    const paid = await issued('2029-07', 1, studentId);
    await pay(paid.invoice.id, 200_000).expect(201);
    const open = await issued('2029-08', 1, studentId);
    await attend(studentId, '2029-09-04'); // a non-empty draft
    const res = await http().get(`/internal/students/${studentId}/open-invoices`).expect(200);
    const draft = await prisma().invoice.findFirstOrThrow({
      where: { studentId, period: '2029-09' },
    });
    expect(res.body).toEqual({ studentId, invoiceIds: [open.invoice.id, draft.id] });
    expect(
      (await http().get(`/internal/students/${randomUUID()}/open-invoices`).expect(200)).body
        .invoiceIds,
    ).toEqual([]);
  });

  /** Change records of one entity (ADR-0005), oldest first. */
  const changeRecords = async (entityId: string) =>
    (
      await env.db.query(
        `SELECT actor_id, actor_role, correlation_id, action, changes
           FROM audit_log WHERE entity_id = $1 ORDER BY occurred_at, id`,
        [entityId],
      )
    ).rows;

  it('Change records for a payment and its Reversal; a refused overpayment leaves none', async () => {
    const { invoice } = await issued('2030-03');
    await pay(invoice.id, 9_999_999).expect(422);
    const { body } = await pay(invoice.id, 100_000).expect(201);
    await http()
      .post(`/billing/payments/${body.payment.id}/reversal`)
      .set(staff)
      .send({ reason: 'Ghi nhầm' })
      .expect(201);

    const [paid] = await changeRecords(body.payment.id);
    expect(paid).toMatchObject({
      action: 'payment.record',
      actor_id: staff['x-user-id'],
      actor_role: 'STAFF',
    });
    expect(paid.changes).toMatchObject({
      amount: { to: 100000 },
      kind: { to: 'PAYMENT' },
      invoiceStatus: { to: 'PARTIALLY_PAID' },
    });
    const all = (
      await env.db.query(
        `SELECT action FROM audit_log WHERE changes->'invoiceId'->>'to' = $1 ORDER BY occurred_at`,
        [invoice.id],
      )
    ).rows;
    expect(all.map((r) => r.action)).toEqual(['payment.record', 'payment.reverse']);
  });

  it("VietQR always pays into the centre's account (docs/08 C10), even when the Tutor consented to theirs", async () => {
    const { invoice, studentId } = await issued('2030-06');
    const payer = as('PARENT');
    access.set(`${studentId}:${payer['x-user-id']}`, ['primary-parent', true]);
    process.env.BILLING_BANK_BIN = '970436';
    process.env.BILLING_BANK_ACCOUNT = '0011001234567';
    process.env.BILLING_BANK_ACCOUNT_NAME = 'TRUNG TAM';
    await http()
      .put('/billing/bank-account')
      .set(tutor)
      .send({
        bankBin: '970422',
        accountNumber: '9988776655',
        accountName: 'NGUYEN VAN GIAO',
        consent: true,
        policyVersion: BANK_POLICY_VERSION,
      })
      .expect(200);
    const centre = { bankBin: '970436', accountNumber: '0011001234567', accountName: 'TRUNG TAM' };
    // With and without PAYOUT_MODE: the same centre account, for every role that may ask.
    for (const mode of [undefined, 'sandbox']) {
      if (mode) process.env.PAYOUT_MODE = mode;
      try {
        for (const who of [payer, staff, as('ADMIN')]) {
          const qr = await http().get(`/billing/invoices/${invoice.id}/qr`).set(who).expect(200);
          expect(qr.body).toMatchObject(centre);
          expect(qr.body.payload).toContain('01130011001234567');
          expect(JSON.stringify(qr.body)).not.toContain('9988776655');
        }
      } finally {
        delete process.env.PAYOUT_MODE;
      }
    }
    // The Tutor sees nothing of the family's money.
    await http().get(`/billing/invoices/${invoice.id}/qr`).set(tutor).expect(403);
    // No centre account: 503 as before, never the Tutor's.
    delete process.env.BILLING_BANK_ACCOUNT;
    await http().get(`/billing/invoices/${invoice.id}/qr`).set(payer).expect(503);
    process.env.BILLING_BANK_ACCOUNT = '0011001234567';
  });

  it('one centre Student, two Tutors: who sees the Invoice, for each of the five roles (docs/08 P1, C10)', async () => {
    const english = as('TUTOR');
    const englishClass = randomUUID();
    await deliver('ClassCreated', {
      classId: englishClass,
      tutorId: english['x-user-id'],
      feeType: 'PER_SESSION',
      feeAmount: 150_000,
      chargeAbsent: true,
      effectiveFrom: '2026-01',
    });
    const studentId = await student(); // taught by `tutor` (math)
    access.set(`${studentId}:${english['x-user-id']}`, ['tutor', false]);
    await attend(studentId, '2030-09-03'); // math, 200,000
    await attend(studentId, '2030-09-04', 'PRESENT', englishClass); // English, 150,000
    await app.get(LifecycleService).closeMonth(vn('2030-10-01T00:01:00'));
    const invoice = await prisma().invoice.findFirstOrThrow({
      where: { studentId, period: '2030-09', kind: 'MONTHLY' },
      include: { items: true },
    });
    expect(invoice.total).toBe(350_000);
    // The Tutor is on each line, not on the Invoice.
    expect(invoice.items.map((i) => i.tutorId).sort()).toEqual(
      [tutorId, english['x-user-id']].sort(),
    );

    const parent = as('PARENT');
    const secondary = as('PARENT');
    const self = as('STUDENT');
    const stranger = as('TUTOR');
    access.set(`${studentId}:${parent['x-user-id']}`, ['primary-parent', true]);
    access.set(`${studentId}:${secondary['x-user-id']}`, ['secondary-parent', false]);
    access.set(`${studentId}:${self['x-user-id']}`, ['self', false]); // a minor: not the Payer
    // A Tutor who used to teach the Student but has no line on this Invoice.
    const former = as('TUTOR');
    access.set(`${studentId}:${former['x-user-id']}`, ['tutor', false]);

    const listed = async (who: Record<string, string>) =>
      (await http().get(`/billing/invoices?studentId=${studentId}`).set(who).expect(200)).body.map(
        (i: { id: string }) => i.id,
      );
    // The centre sees the whole Invoice: both lines, the total, what is owed.
    for (const who of [as('ADMIN'), staff]) {
      const seen = (await http().get(`/billing/invoices/${invoice.id}`).set(who).expect(200)).body;
      expect(seen).toMatchObject({ total: 350_000, outstanding: 350_000 });
      expect(seen.items).toHaveLength(2);
      expect(await listed(who)).toEqual([invoice.id]);
      await http().get(`/billing/students/${studentId}/invoices`).set(who).expect(200);
      await http().get(`/billing/students/${studentId}/balance`).set(who).expect(200);
    }
    // The Payer sees it as before.
    const own = (await http().get(`/billing/invoices/${invoice.id}`).set(parent).expect(200)).body;
    expect(own).toMatchObject({ total: 350_000, outstanding: 350_000 });
    expect(own.items).toHaveLength(2);
    await http().get(`/billing/students/${studentId}/balance`).set(parent).expect(200);
    await http().get(`/billing/students/${studentId}/invoices`).set(parent).expect(200);
    for (const who of [secondary, self, as('PARENT'), as('STUDENT')]) {
      await http().get(`/billing/invoices/${invoice.id}`).set(who).expect(404);
      await http().get(`/billing/students/${studentId}/invoices`).set(who).expect(404);
      await http().get(`/billing/students/${studentId}/balance`).set(who).expect(404);
    }
    // Tuition is the centre's (docs/08 C10, P8): every Tutor, with a line on it or not, gets
    // 403 on every Invoice and Payment endpoint.
    const tutors = [tutor, english, stranger, former];
    for (const who of tutors) {
      await http().get(`/billing/invoices/${invoice.id}`).set(who).expect(403);
      await http().get(`/billing/invoices?studentId=${studentId}`).set(who).expect(403);
      await http().get(`/billing/students/${studentId}/invoices`).set(who).expect(403);
      await http().get(`/billing/students/${studentId}/balance`).set(who).expect(403);
      await http().get(`/billing/invoices/${invoice.id}/qr`).set(who).expect(403);
      await http()
        .post(`/billing/invoices/${invoice.id}/void`)
        .set(who)
        .send({ reason: 'sai tên' })
        .expect(403);
      await pay(invoice.id, 100_000, who).expect(403);
      await http()
        .get('/billing/reports/revenue')
        .query({ from: '2030-10', to: '2030-10' })
        .set(who)
        .expect(403);
    }
    // Two Tutors' lines, one of them with an account: still the centre's account.
    process.env.BILLING_BANK_BIN = '970436';
    process.env.BILLING_BANK_ACCOUNT = '0011001234567';
    await http()
      .put('/billing/bank-account')
      .set(english)
      .send({
        bankBin: '970422',
        accountNumber: '1122334455',
        accountName: 'TRAN THI ANH',
        consent: true,
        policyVersion: BANK_POLICY_VERSION,
      })
      .expect(200);
    const qr = await http().get(`/billing/invoices/${invoice.id}/qr`).set(parent).expect(200);
    expect(qr.body).toMatchObject({ bankBin: '970436', accountNumber: '0011001234567' });

    const paid = await payments().record(
      me,
      invoice.id,
      { amount: 350_000, method: 'CASH' },
      vn('2030-10-05T10:00:00'),
    );
    for (const who of tutors) {
      await http()
        .post(`/billing/payments/${paid.payment.id}/reversal`)
        .set(who)
        .send({ reason: 'nhầm' })
        .expect(403);
    }
    expect(
      (
        await http()
          .get('/billing/reports/revenue')
          .query({ from: '2030-10', to: '2030-10' })
          .set(as('ADMIN'))
          .expect(200)
      ).body.collected,
    ).toBeGreaterThanOrEqual(350_000);
  });
});
