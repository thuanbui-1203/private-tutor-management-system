/**
 * TimGiaSu billing (docs/10): a Student under 18 reads their own Invoices (never pays, voids or
 * e-mails them), "Gửi hóa đơn qua email" through SMTP (the local Mailpit) with the VietQR image,
 * at most 3 per Invoice per hour, and the Tutor's pay summary.
 *   docker compose up -d postgres mailpit && pnpm --filter @tms/billing-service test:int
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createEvent, type EventData, type EventType } from '@tms/contracts';
import { ChargesService } from '../src/charges/charges.service';
import { CopiesService } from '../src/copies/copies.service';
import { LifecycleService } from '../src/invoices/lifecycle.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, type TestDb } from './support';

const MAILPIT = process.env.TEST_MAILPIT_API ?? 'http://127.0.0.1:8025';
const SMTP_PORT = process.env.TEST_SMTP_PORT ?? '1025';
const vn = (local: string) => new Date(`${local}+07:00`);

interface MailpitMessage {
  ID: string;
  To: { Address: string }[];
  Subject: string;
}

/** The messages Mailpit holds for one address (newest first). */
async function inbox(address: string): Promise<MailpitMessage[]> {
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`);
  return ((await res.json()) as { messages: MailpitMessage[] }).messages;
}

describe('Billing: minors read their Invoices, e-mailed Invoices (docs/10)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fakeStudents: Server;
  /** `${studentId}:${userId}` → [relation, isPayer, minor]. */
  const access = new Map<string, [string, boolean, boolean]>();
  const saved: Record<string, string | undefined> = {};
  const ENV = {
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT,
    SMTP_FROM: 'TimGiaSu <no-reply@tms.local>',
    BILLING_BANK_BIN: '970436',
    BILLING_BANK_ACCOUNT: '0011223344',
    BILLING_BANK_ACCOUNT_NAME: 'TRUNG TAM TIMGIASU',
  };

  beforeAll(async () => {
    env = await createTestDb('billing_mail_it');
    fakeStudents = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const [, , , id] = url.pathname.split('/');
      const userId = url.searchParams.get('userId')!;
      const [relation, isPayer, minor] = access.get(`${id}:${userId}`) ?? [null, false, false];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ studentId: id, userId, relation, isPayer, minor }));
    });
    await new Promise<void>((r) => fakeStudents.listen(0, '127.0.0.1', r));
    process.env.STUDENT_SERVICE_URL = `http://127.0.0.1:${(fakeStudents.address() as AddressInfo).port}`;
    for (const [k, v] of Object.entries(ENV)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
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
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const http = () => request(app.getHttpServer());
  const prisma = () => app.get(PrismaService);
  async function deliver<T extends EventType>(type: T, data: EventData<T>, occurredAt?: Date) {
    const event = createEvent(type, data, { correlationId: randomUUID(), occurredAt });
    const c = app.get(CopiesService);
    const ch = app.get(ChargesService);
    await prisma().$transaction(async (tx) => {
      if (type === 'ClassCreated') await c.onClass(event as never, tx as never);
      if (type === 'StudentCreated' || type === 'StudentUpdated')
        await c.onStudent(event as never, tx as never);
      if (type === 'AttendanceRecorded')
        await ch.reconcile(tx as never, event.data as EventData<'AttendanceRecorded'>);
    });
  }

  const staff = as('STAFF');
  const classId = randomUUID();
  const parent = as('PARENT');
  const minor = as('STUDENT');
  const secondary = as('PARENT');
  let studentId: string;
  let invoiceId: string;
  let payerEmail: string;

  beforeAll(async () => {
    await deliver('ClassCreated', {
      classId,
      tutorId: randomUUID(),
      feeType: 'PER_SESSION',
      feeAmount: 200_000,
      chargeAbsent: true,
      effectiveFrom: '2026-01',
    });
    studentId = randomUUID();
    payerEmail = `phu.huynh.${randomUUID().slice(0, 8)}@example.com`;
    await deliver('StudentCreated', {
      studentId,
      fullName: 'Lê Minh Châu',
      payerContact: { name: 'Lê Thu Hà', email: payerEmail },
    });
    access.set(`${studentId}:${parent['x-user-id']}`, ['primary-parent', true, false]);
    access.set(`${studentId}:${minor['x-user-id']}`, ['self', false, true]);
    access.set(`${studentId}:${secondary['x-user-id']}`, ['secondary-parent', false, false]);
    for (const day of ['2026-03-03', '2026-03-05']) {
      await deliver('AttendanceRecorded', {
        sessionId: randomUUID(),
        studentId,
        classId,
        date: day,
        status: 'PRESENT',
      });
    }
    await app.get(LifecycleService).closeMonth(vn('2026-04-01T00:01:00'));
    invoiceId = (
      await prisma().invoice.findFirstOrThrow({ where: { studentId, period: '2026-03' } })
    ).id;
  });

  it('a minor reads their own Invoices, balance and VietQR, and nothing else', async () => {
    const list = await http().get(`/billing/students/${studentId}/invoices`).set(minor).expect(200);
    expect(list.body).toEqual([expect.objectContaining({ id: invoiceId, total: 400_000 })]);
    const detail = await http().get(`/billing/invoices/${invoiceId}`).set(minor).expect(200);
    expect(detail.body).toMatchObject({ outstanding: 400_000, items: expect.any(Array) });
    await http().get(`/billing/students/${studentId}/balance`).set(minor).expect(200);
    const qr = await http().get(`/billing/invoices/${invoiceId}/qr`).set(minor).expect(200);
    expect(qr.body).toMatchObject({ amount: 400_000, accountNumber: '0011223344' });
    // Read only: no paying, voiding, reversing, nor e-mailing.
    await http()
      .post(`/billing/invoices/${invoiceId}/payments`)
      .set(minor)
      .send({ amount: 1000, method: 'CASH' })
      .expect(403);
    await http()
      .post(`/billing/invoices/${invoiceId}/void`)
      .set(minor)
      .send({ reason: 'x' })
      .expect(403);
    const mail = await http().post(`/billing/invoices/${invoiceId}/email`).set(minor).expect(403);
    expect(mail.body.code).toBe('PAYER_ONLY');
    // An adult Student who does not pay, or another minor, sees nothing (404).
    const adult = as('STUDENT');
    access.set(`${studentId}:${adult['x-user-id']}`, ['self', false, false]);
    await http().get(`/billing/invoices/${invoiceId}`).set(adult).expect(404);
    await http().get(`/billing/invoices/${invoiceId}`).set(as('STUDENT')).expect(404);
    // The secondary Parent still sees no tuition (BR-ST-06).
    await http().get(`/billing/invoices/${invoiceId}`).set(secondary).expect(404);
    await http().post(`/billing/invoices/${invoiceId}/email`).set(secondary).expect(404);
  });

  it('the Payer e-mails the Invoice: lines, totals, due date and the VietQR image in Mailpit', async () => {
    const sent = await http().post(`/billing/invoices/${invoiceId}/email`).set(parent).expect(200);
    expect(sent.body).toMatchObject({ invoiceId, withQr: true, left: 2 });
    expect(sent.body.to).not.toBe(payerEmail);
    let messages: MailpitMessage[] = [];
    for (let i = 0; i < 20 && messages.length === 0; i++) {
      messages = await inbox(payerEmail);
      if (!messages.length) await new Promise((r) => setTimeout(r, 250));
    }
    expect(messages).toHaveLength(1);
    expect(messages[0].Subject).toContain('03/2026');
    const full = (await (await fetch(`${MAILPIT}/api/v1/message/${messages[0].ID}`)).json()) as {
      HTML: string;
      Text: string;
      Inline: { ContentType: string; ContentID: string }[];
    };
    expect(full.Text).toContain('Còn phải đóng: 400.000 VND');
    expect(full.Text).toContain('Hạn thanh toán: 10/04/2026');
    expect(full.HTML).toContain('cid:vietqr');
    expect(full.Inline).toContainEqual(
      expect.objectContaining({ ContentType: 'image/png', ContentID: 'vietqr' }),
    );
    const change = await env.db.query(
      `SELECT changes FROM audit_log WHERE action = 'invoice.email' AND entity_id = $1`,
      [invoiceId],
    );
    expect(change.rows).toHaveLength(1);
    // The address is personal data: masked in the Change record.
    expect(JSON.stringify(change.rows[0].changes)).not.toContain(payerEmail);
  });

  it('Staff may send it too; at most 3 per Invoice per hour (429)', async () => {
    await http().post(`/billing/invoices/${invoiceId}/email`).set(staff).expect(200);
    await http().post(`/billing/invoices/${invoiceId}/email`).set(as('ADMIN')).expect(200);
    const limited = await http()
      .post(`/billing/invoices/${invoiceId}/email`)
      .set(parent)
      .expect(429);
    expect(limited.body).toMatchObject({ code: 'INVOICE_EMAIL_LIMIT' });
    expect(limited.body.retryAfter).toBeGreaterThan(0);
    await http().post(`/billing/invoices/${invoiceId}/email`).set(as('TUTOR')).expect(403);
    await http().post(`/billing/invoices/${randomUUID()}/email`).set(staff).expect(404);
  });

  it('a draft is not sent; a paid Invoice goes without a QR', async () => {
    const draftStudent = randomUUID();
    await deliver('StudentCreated', {
      studentId: draftStudent,
      fullName: 'Nháp',
      payerContact: { name: 'Nháp', email: `nhap.${randomUUID().slice(0, 6)}@example.com` },
    });
    await deliver('AttendanceRecorded', {
      sessionId: randomUUID(),
      studentId: draftStudent,
      classId,
      date: '2026-11-03',
      status: 'PRESENT',
    });
    const draft = await prisma().invoice.findFirstOrThrow({ where: { studentId: draftStudent } });
    const refused = await http().post(`/billing/invoices/${draft.id}/email`).set(staff).expect(409);
    expect(refused.body.code).toBe('INVOICE_NOT_ISSUED');

    await http()
      .post(`/billing/invoices/${invoiceId}/payments`)
      .set(staff)
      .send({ amount: 400_000, method: 'CASH' })
      .expect(201);
    await prisma().invoiceEmail.deleteMany({ where: { invoiceId } });
    const paid = await http().post(`/billing/invoices/${invoiceId}/email`).set(parent).expect(200);
    expect(paid.body.withQr).toBe(false);
  });

  it("the Tutor's pay summary for a month", async () => {
    const tutor = as('TUTOR');
    const res = await http()
      .get('/billing/payroll/work/summary')
      .query({ period: '2026-03' })
      .set(tutor)
      .expect(200);
    expect(res.body).toEqual({
      period: '2026-03',
      sessions: 0,
      total: 0,
      paid: 0,
      inRun: 0,
      payable: 0,
      waiting: 0,
      disputed: 0,
      withoutRate: 0,
      penalties: 0,
    });
    await http()
      .get('/billing/payroll/work/summary')
      .query({ period: '2026-03' })
      .set(as('STAFF'))
      .expect(403);
  });

  it('an older StudentCreated arriving after StudentUpdated never brings the old Payer back', async () => {
    const id = randomUUID();
    const now = Date.now();
    await deliver(
      'StudentUpdated',
      {
        studentId: id,
        fullName: 'Mới',
        payerContact: { name: 'Phụ huynh', email: 'moi@example.com' },
      },
      new Date(now),
    );
    await deliver(
      'StudentCreated',
      { studentId: id, fullName: 'Cũ', payerContact: { name: 'Em', email: 'cu@example.com' } },
      new Date(now - 60_000),
    );
    const row = await prisma().studentSnapshot.findUniqueOrThrow({ where: { studentId: id } });
    expect(row).toMatchObject({ fullName: 'Mới', payerContact: { email: 'moi@example.com' } });
  });
});
