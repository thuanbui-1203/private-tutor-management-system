import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { recordChange, type AuthUser, type SqlExecutor } from '@tms/common';
import { createTransport, type Transporter } from 'nodemailer';
import { toBuffer } from 'qrcode';
import type { Invoice, InvoiceItem, Payment } from '../generated/prisma/client';
import { InvoiceAccess } from '../invoices/invoice-access';
import { dateOnly } from '../invoices/ledger.service';
import { invoiceView } from '../invoices/views';
import { PrismaService } from '../prisma/prisma.service';
import { vietQrPayload } from './vietqr';

/** "Gửi hóa đơn qua email" (docs/10): at most this many e-mails of one Invoice per hour. */
export const INVOICE_EMAILS_PER_HOUR = 3;
const HOUR = 3_600_000;
/** An issued bill: e-mailed, paid or not. A draft is no bill yet; a voided one is replaced. */
const MAILABLE = ['ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE'];
const PAYABLE = ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'];

const STATUS_LABEL: Record<string, string> = {
  ISSUED: 'Chờ thanh toán',
  PARTIALLY_PAID: 'Đã thanh toán một phần',
  PAID: 'Đã thanh toán',
  OVERDUE: 'Quá hạn',
};

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
/** 1500000 → "1.500.000 VND" (the app's one money format, independent of the ICU data). */
const vnd = (n: number) => {
  const digits = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${n < 0 ? '-' : ''}${digits} VND`;
};
const viDate = (d: string) => d.split('-').reverse().join('/');

type FullInvoice = Invoice & { items: InvoiceItem[]; payments: Payment[] };

export interface InvoiceMail {
  subject: string;
  text: string;
  html: string;
  /** The VietQR image, attached inline (cid) when the Invoice can still be paid. */
  qr: Buffer | null;
}

/**
 * The e-mail of one Invoice, in Vietnamese: its lines, totals, due date and, while money is owed,
 * the VietQR of the centre's account (docs/08 C10) as an image. No other Student, no Tutor.
 */
export async function renderInvoiceMail(invoice: FullInvoice): Promise<InvoiceMail> {
  const v = invoiceView(invoice);
  const outstanding = v.outstanding ?? 0;
  const due = invoice.dueDate ? viDate(dateOnly(invoice.dueDate)) : null;
  const bankBin = process.env.BILLING_BANK_BIN;
  const account = process.env.BILLING_BANK_ACCOUNT;
  const accountName = process.env.BILLING_BANK_ACCOUNT_NAME ?? '';
  const description = `TMS ${invoice.id.slice(0, 8).toUpperCase()}`;
  const payable = PAYABLE.includes(invoice.status) && outstanding > 0 && !!bankBin && !!account;
  const qr = payable
    ? await toBuffer(
        vietQrPayload({
          bankBin: bankBin!,
          accountNumber: account!,
          amount: outstanding,
          description,
        }),
        { type: 'png', width: 280, margin: 1 },
      )
    : null;
  const period = invoice.period.split('-').reverse().join('/');
  const subject = `TimGiaSu: hóa đơn học phí tháng ${period} của ${invoice.studentName}`;
  const lines = (v.items ?? []).map((i) => ({
    label: i.description ?? (i.type === 'ADJUSTMENT' ? 'Điều chỉnh' : 'Học phí'),
    amount: i.amount,
  }));
  const text = [
    `Hóa đơn học phí tháng ${period}: ${invoice.studentName}`,
    `Trạng thái: ${STATUS_LABEL[invoice.status] ?? invoice.status}`,
    '',
    ...lines.map((l) => `- ${l.label}: ${vnd(l.amount)}`),
    '',
    `Tổng cộng: ${vnd(invoice.total)}`,
    `Đã thanh toán: ${vnd(v.paid ?? 0)}`,
    `Còn phải đóng: ${vnd(outstanding)}`,
    ...(due ? [`Hạn thanh toán: ${due}`] : []),
    ...(payable
      ? [
          '',
          `Chuyển khoản về tài khoản trung tâm: ${account} (${accountName}), nội dung "${description}".`,
          'Hoặc quét mã VietQR trong email này.',
        ]
      : []),
  ].join('\n');
  const rows = lines
    .map(
      (l) =>
        `<tr><td style="padding:6px 8px;border-bottom:1px solid #e5e7eb">${escapeHtml(l.label)}</td>` +
        `<td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right">${vnd(l.amount)}</td></tr>`,
    )
    .join('');
  const html = `<!doctype html><html><body style="font-family:'Be Vietnam Pro',Arial,sans-serif;color:#1e1b4b;line-height:1.5">
<h2 style="color:#4c1d95;margin:0 0 4px">TimGiaSu</h2>
<p style="margin:0 0 16px">Hóa đơn học phí tháng <strong>${period}</strong> của <strong>${escapeHtml(invoice.studentName)}</strong> · ${escapeHtml(STATUS_LABEL[invoice.status] ?? invoice.status)}</p>
<table style="border-collapse:collapse;min-width:320px">${rows}
<tr><td style="padding:6px 8px"><strong>Tổng cộng</strong></td><td style="padding:6px 8px;text-align:right"><strong>${vnd(invoice.total)}</strong></td></tr>
<tr><td style="padding:6px 8px">Đã thanh toán</td><td style="padding:6px 8px;text-align:right">${vnd(v.paid ?? 0)}</td></tr>
<tr><td style="padding:6px 8px"><strong>Còn phải đóng</strong></td><td style="padding:6px 8px;text-align:right;color:#6d28d9"><strong>${vnd(outstanding)}</strong></td></tr>
</table>
${due ? `<p>Hạn thanh toán: <strong>${due}</strong></p>` : ''}
${
  payable
    ? `<p>Quét mã VietQR để chuyển khoản về tài khoản trung tâm:</p>
<p><img src="cid:vietqr" alt="Mã VietQR chuyển khoản ${vnd(outstanding)}" width="220" height="220"></p>
<p style="font-size:13px;color:#4b5563">Tài khoản ${escapeHtml(account!)} · ${escapeHtml(accountName)} · nội dung <strong>${description}</strong></p>`
    : ''
}
<p style="font-size:12px;color:#6b7280">Email này do TimGiaSu gửi theo yêu cầu. Nếu có sai sót, hãy liên hệ trung tâm.</p>
</body></html>`;
  return { subject, text, html, qr };
}

/**
 * "Gửi hóa đơn qua email" (docs/10): the Payer, Staff or the Admin e-mails an issued Invoice to
 * the Payer's address, through the same SMTP settings as identity-service (Mailpit locally). At
 * most 3 e-mails per Invoice per hour (429); each one is a Change record. A minor Student who reads
 * their Invoice may not send it (403); anyone else 404.
 */
@Injectable()
export class InvoiceMailService {
  private readonly logger = new Logger(InvoiceMailService.name);
  private readonly from = process.env.SMTP_FROM || 'TimGiaSu <no-reply@tms.local>';
  private readonly transport: Transporter | null = process.env.SMTP_HOST
    ? createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: (process.env.SMTP_SECURE || String(process.env.SMTP_PORT === '465')) === 'true',
        ...(process.env.SMTP_USER && {
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? '' },
        }),
      })
    : null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: InvoiceAccess,
  ) {}

  async send(actor: AuthUser, invoiceId: string, now = new Date()) {
    const found = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        items: { orderBy: { createdAt: 'asc' } },
        payments: { orderBy: { createdAt: 'asc' } },
      },
    });
    await this.access.checkActor(actor, found);
    const invoice = found!;
    if (!MAILABLE.includes(invoice.status)) {
      throw new ConflictException({
        message: `a ${invoice.status} invoice is not sent`,
        code: 'INVOICE_NOT_ISSUED',
      });
    }
    // The Payer as they are now (a new primary Parent, a new address). The Invoice's own copy is
    // used only when billing has no snapshot at all: if the current Payer has no address, the
    // mail must not go to whoever paid before (e.g. the minor's own address).
    const snapshot = await this.prisma.studentSnapshot.findUnique({
      where: { studentId: invoice.studentId },
    });
    const to = snapshot
      ? (snapshot.payerContact as { email?: string } | null)?.email
      : (invoice.payerContact as { email?: string } | null)?.email;
    if (!to) {
      throw new UnprocessableEntityException({
        message: 'the Payer has no e-mail address',
        code: 'PAYER_HAS_NO_EMAIL',
      });
    }
    if (!this.transport) throw new ServiceUnavailableException('e-mail is not configured');
    const mail = await renderInvoiceMail(invoice);
    return this.prisma.$transaction(async (tx) => {
      // One sender at a time per Invoice, so the limit holds under parallel clicks.
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, `mail:${invoiceId}`);
      const since = new Date(now.getTime() - HOUR);
      const recent = await tx.invoiceEmail.findMany({
        where: { invoiceId, sentAt: { gt: since } },
        orderBy: { sentAt: 'asc' },
      });
      if (recent.length >= INVOICE_EMAILS_PER_HOUR) {
        const retryAfter = Math.ceil((recent[0].sentAt.getTime() + HOUR - now.getTime()) / 1000);
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            message: `at most ${INVOICE_EMAILS_PER_HOUR} e-mails of an invoice per hour`,
            code: 'INVOICE_EMAIL_LIMIT',
            retryAfter,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      const row = await tx.invoiceEmail.create({
        data: { invoiceId, sentBy: actor.id, sentAt: now },
      });
      await recordChange(tx as unknown as SqlExecutor, {
        action: 'invoice.email',
        entityType: 'Invoice',
        entityId: invoiceId,
        after: { emailedTo: to, status: invoice.status },
        personal: ['emailedTo'],
      });
      try {
        await this.transport!.sendMail({
          from: this.from,
          to,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
          ...(mail.qr && {
            attachments: [
              { filename: 'vietqr.png', content: mail.qr, contentType: 'image/png', cid: 'vietqr' },
            ],
          }),
        });
      } catch (err) {
        // Rolls the count and the Change record back: nothing was sent.
        this.logger.warn(`invoice ${invoiceId} e-mail failed: ${(err as Error).message}`);
        throw new ServiceUnavailableException('the e-mail could not be sent; try again shortly');
      }
      return {
        invoiceId,
        sentAt: row.sentAt.toISOString(),
        // Masked: the caller may be Staff, who need not see the family's address in full.
        to: to.replace(/^(.).*(@.*)$/, '$1***$2'),
        withQr: mail.qr !== null,
        left: INVOICE_EMAILS_PER_HOUR - recent.length - 1,
      };
    });
  }
}
