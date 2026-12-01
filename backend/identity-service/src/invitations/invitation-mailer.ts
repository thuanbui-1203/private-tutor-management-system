import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import type { InternalFamilyInvitationRequest } from '@tms/contracts';

export interface InvitationMail {
  to: string;
  fullName: string;
  role: 'PARENT' | 'STUDENT';
  acceptUrl: string;
  expiresAt: Date;
}

/** The SMTP transport from SMTP_* (Mailpit locally), or null when SMTP_HOST is not set. */
export function smtpTransport(): Transporter | null {
  return process.env.SMTP_HOST
    ? createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        // 465 is implicit TLS; 587 / 1025 upgrade with STARTTLS when offered.
        secure: (process.env.SMTP_SECURE || String(process.env.SMTP_PORT === '465')) === 'true',
        ...(process.env.SMTP_USER && {
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? '' },
        }),
      })
    : null;
}

const ROLE_LABEL = { PARENT: 'phụ huynh', STUDENT: 'học sinh' } as const;

export const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** The activation email (BR-AU-02), in Vietnamese, as plain text and HTML. */
export function renderInvitation(mail: InvitationMail) {
  const expires = mail.expiresAt.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'short',
    timeStyle: 'short',
  });
  const role = ROLE_LABEL[mail.role];
  const subject = 'Kích hoạt tài khoản Tìm Gia Sư';
  const text = [
    `Chào ${mail.fullName},`,
    '',
    `Gia sư đã tạo tài khoản ${role} cho bạn trên hệ thống quản lý gia sư.`,
    `Mở liên kết sau và đăng nhập Google bằng đúng địa chỉ ${mail.to} để kích hoạt tài khoản:`,
    '',
    mail.acceptUrl,
    '',
    `Liên kết chỉ dùng được một lần và hết hạn lúc ${expires}.`,
    'Nếu bạn không biết về lời mời này, hãy bỏ qua email.',
  ].join('\n');
  const name = escapeHtml(mail.fullName);
  const url = escapeHtml(mail.acceptUrl);
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#1f2937;line-height:1.5">
<p>Chào <strong>${name}</strong>,</p>
<p>Gia sư đã tạo tài khoản <strong>${role}</strong> cho bạn trên hệ thống quản lý gia sư. Hãy đăng nhập Google bằng đúng địa chỉ <strong>${escapeHtml(mail.to)}</strong> để kích hoạt.</p>
<p><a href="${url}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px">Kích hoạt tài khoản</a></p>
<p style="font-size:13px;color:#6b7280">Hoặc mở liên kết: <a href="${url}">${url}</a><br>
Liên kết chỉ dùng được một lần và hết hạn lúc ${expires}.<br>
Nếu bạn không biết về lời mời này, hãy bỏ qua email.</p>
</body></html>`;
  return { subject, text, html };
}

/** Where the family link page lives on the frontend (docs/08 §3.1). */
export const familyLinkUrl = (linkId: string) =>
  `${process.env.FRONTEND_URL ?? 'http://localhost:5173'}/family/link?id=${linkId}`;

/** The family link e-mail (docs/08 §3.1): who invites whom, the 6-digit code and the link. */
export function renderFamilyLink(mail: InternalFamilyInvitationRequest) {
  const expires = new Date(mail.expiresAt).toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'short',
    timeStyle: 'short',
  });
  const url = familyLinkUrl(mail.linkId);
  const toChild = mail.direction === 'PARENT_INVITES_CHILD';
  const subject = toChild
    ? 'Phụ huynh mời bạn vào hồ sơ học sinh trên Tìm Gia Sư'
    : 'Học sinh mời bạn làm phụ huynh trên Tìm Gia Sư';
  const ask = toChild
    ? `Phụ huynh ${mail.inviterName} đã tạo hồ sơ học sinh "${mail.studentName}" cho bạn. Hãy đăng nhập (hoặc tạo tài khoản học sinh) rồi nhập mã dưới đây để dùng hồ sơ đó.`
    : `Học sinh ${mail.studentName} mời bạn làm phụ huynh. Hãy đăng nhập (hoặc tạo tài khoản phụ huynh) rồi nhập mã dưới đây để xác nhận.`;
  const text = [
    'Xin chào,',
    '',
    ask,
    '',
    `Mã liên kết: ${mail.code}`,
    `Trang nhập mã: ${url}`,
    '',
    `Mã chỉ dùng được một lần, hết hạn lúc ${expires}. Nhập sai 5 lần thì mã bị khóa.`,
    'Nếu bạn không biết về lời mời này, hãy bỏ qua email.',
  ].join('\n');
  const safeUrl = escapeHtml(url);
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#1f2937;line-height:1.5">
<p>Xin chào,</p>
<p>${escapeHtml(ask)}</p>
<p style="font-size:24px;letter-spacing:6px"><strong>${escapeHtml(mail.code)}</strong></p>
<p><a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px">Mở trang nhập mã</a></p>
<p style="font-size:13px;color:#6b7280">Mã chỉ dùng được một lần, hết hạn lúc ${expires}. Nhập sai 5 lần thì mã bị khóa.<br>
Nếu bạn không biết về lời mời này, hãy bỏ qua email.</p>
</body></html>`;
  return { subject, text, html };
}

/**
 * Sends activation emails over SMTP: Mailpit in development, a real provider (e.g.
 * Gmail with an App Password) on the VPS. Without SMTP_HOST nothing is sent and the
 * link is only logged. Notification-service would own this (BR-SYS-03), but only
 * Identity ever sees the token, so it sends the email itself.
 */
@Injectable()
export class InvitationMailer {
  private readonly logger = new Logger(InvitationMailer.name);
  private readonly from = process.env.SMTP_FROM || 'TMS <no-reply@tms.local>';
  private readonly transport = smtpTransport();

  get enabled() {
    return this.transport !== null;
  }

  /** Never throws: the invitation already exists and the Tutor can re-send it. */
  async send(mail: InvitationMail): Promise<boolean> {
    if (!this.transport) return false;
    try {
      await this.transport.sendMail({ from: this.from, to: mail.to, ...renderInvitation(mail) });
      this.logger.log(`activation email sent to ${mail.to}`);
      return true;
    } catch (err) {
      this.logger.warn(
        `activation email to ${mail.to} failed: ${err instanceof Error ? err.message : err}`,
      );
      return false;
    }
  }

  /** The family link e-mail (docs/08 §3.1). Never throws; false when not sent. */
  async sendFamilyLink(mail: InternalFamilyInvitationRequest): Promise<boolean> {
    if (!this.transport) return false;
    try {
      await this.transport.sendMail({ from: this.from, to: mail.to, ...renderFamilyLink(mail) });
      this.logger.log(`family link email sent to ${mail.to}`);
      return true;
    } catch (err) {
      this.logger.warn(
        `family link email to ${mail.to} failed: ${err instanceof Error ? err.message : err}`,
      );
      return false;
    }
  }
}
