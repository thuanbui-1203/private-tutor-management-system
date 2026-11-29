/**
 * The centre's console (docs/08 P7): GET /billing/invoices/dashboard counts overdue Invoices, what is
 * still owed on them (Payments minus Reversals) and the issued ones still waiting for money; Admin
 * and Staff only.
 *   docker compose up -d postgres && pnpm --filter @tms/billing-service test:int
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, type TestDb } from './support';

type Status = 'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'VOID';

describe('Billing: the centre console (docs/08 P7)', () => {
  let env: TestDb;
  let app: INestApplication;

  beforeAll(async () => {
    env = await createTestDb('billing_dash_it');
    process.env.STUDENT_SERVICE_URL = 'http://127.0.0.1:9';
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
  });

  const http = () => request(app.getHttpServer());
  const prisma = () => app.get(PrismaService);
  async function invoice(status: Status, total: number, dueDate: string, name = 'Lê An') {
    return prisma().invoice.create({
      data: {
        kind: 'MONTHLY',
        studentId: randomUUID(),
        studentName: name,
        payerContact: { name: 'Lê Bình', phone: '0901234567' },
        period: dueDate.slice(0, 7),
        total,
        status,
        issuedAt: new Date(),
        dueDate: new Date(`${dueDate}T00:00:00Z`),
      },
    });
  }
  async function pay(invoiceId: string, amount: number, reverses?: string) {
    return prisma().payment.create({
      data: {
        invoiceId,
        kind: reverses ? 'REVERSAL' : 'PAYMENT',
        reversesPaymentId: reverses ?? null,
        amount,
        method: 'CASH',
        paidAt: new Date(),
        recordedBy: randomUUID(),
      },
    });
  }

  it('counts overdue Invoices and what is still owed on them, the oldest first', async () => {
    const older = await invoice('OVERDUE', 1_200_000, '2026-09-10', 'Trần Bảo');
    await pay(older.id, 400_000);
    const reversed = await pay(older.id, 300_000);
    await pay(older.id, 300_000, reversed.id); // the 300 000 never came: still owed
    const newer = await invoice('OVERDUE', 500_000, '2026-10-10');
    await invoice('ISSUED', 300_000, '2026-12-10');
    await invoice('PARTIALLY_PAID', 300_000, '2026-12-10');
    await invoice('PAID', 300_000, '2026-10-10');
    await invoice('VOID', 300_000, '2026-10-10');
    await invoice('DRAFT', 300_000, '2026-12-10');

    for (const role of ['STAFF', 'ADMIN']) {
      const res = await http().get('/billing/invoices/dashboard').set(as(role)).expect(200);
      expect(res.body).toMatchObject({
        overdue: 2,
        overdueOwed: 800_000 + 500_000,
        awaitingPayment: 2,
      });
      expect(res.body.oldestOverdue).toEqual([
        expect.objectContaining({ id: older.id, studentName: 'Trần Bảo', outstanding: 800_000 }),
        expect.objectContaining({ id: newer.id, outstanding: 500_000, dueDate: '2026-10-10' }),
      ]);
    }
  });

  it('is the centre’s only: Tutors and families get 403', async () => {
    for (const role of ['TUTOR', 'PARENT', 'STUDENT'])
      await http().get('/billing/invoices/dashboard').set(as(role)).expect(403);
  });
});
