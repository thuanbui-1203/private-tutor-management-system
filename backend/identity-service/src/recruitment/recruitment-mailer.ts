import { Injectable, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { Messaging, type SqlExecutor } from '@tms/common';
import type { EventData } from '@tms/contracts';
import { escapeHtml, smtpTransport } from '../invitations/invitation-mailer';

type Recruitment = EventData<'TutorRecruitmentChanged'>;

const WEEKDAY = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

/** "09:00 Thứ 7, 05/01/2030" in Vietnam time (UTC+7), independent of the ICU data. */
const viDateTime = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 7 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${WEEKDAY[d.getUTCDay()]}, ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
};

/** Where the Tutor reads their recruitment in the app. */
const profileUrl = () => `${process.env.FRONTEND_URL ?? 'http://localhost:5173'}/tutor/profile`;

const page = (paragraphs: string[]) =>
  `<!doctype html><html><body style="font-family:'Be Vietnam Pro',Arial,sans-serif;color:#1e1b4b;line-height:1.5">
<h2 style="color:#4c1d95;margin:0 0 12px">TimGiaSu</h2>
${paragraphs.map((p) => `<p>${p}</p>`).join('\n')}
</body></html>`;

/**
 * The recruitment e-mails of a Tutor (docs/11 §4), in Vietnamese: the one invitation to the
 * interview and the trial teaching, the hire with the code, the rejection. Null for the stages
 * that send nothing (APPLIED, CV_PASSED).
 */
export function renderRecruitmentMail(d: Recruitment) {
  const name = d.fullName ?? 'bạn';
  const hello = `Chào ${name},`;
  const link = profileUrl();
  const linkHtml = `<a href="${escapeHtml(link)}">${escapeHtml(link)}</a>`;
  if (d.stage === 'INVITED' && d.invitation) {
    const i = d.invitation;
    const where = i.online ? `Trực tuyến: ${i.place}` : `Địa điểm: ${i.place}`;
    const lines = [
      `Phỏng vấn: ${viDateTime(i.interviewAt)}`,
      `Dạy thử: ${viDateTime(i.trialAt)}, môn ${i.trialSubject}`,
      where,
      ...(i.note ? [`Ghi chú: ${i.note}`] : []),
    ];
    const subject = 'TimGiaSu: mời phỏng vấn và dạy thử';
    const text = [
      hello,
      '',
      'Hồ sơ gia sư của bạn đã qua vòng CV. Trung tâm mời bạn đến phỏng vấn và dạy thử:',
      '',
      ...lines.map((l) => `- ${l}`),
      '',
      `Xem lại lời mời trong ứng dụng: ${link}`,
      'Nếu không đến được, hãy trả lời email này để hẹn lại.',
    ].join('\n');
    const html = page([
      escapeHtml(hello),
      'Hồ sơ gia sư của bạn đã qua vòng CV. Trung tâm mời bạn đến <strong>phỏng vấn và dạy thử</strong>:',
      `<ul>${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`,
      `Xem lại lời mời trong ứng dụng: ${linkHtml}<br>Nếu không đến được, hãy trả lời email này để hẹn lại.`,
    ]);
    return { subject, text, html };
  }
  if (d.stage === 'HIRED' && d.code) {
    const subject = 'TimGiaSu: chúc mừng bạn đã trở thành gia sư của trung tâm';
    const body = `Bạn đã đạt phỏng vấn và dạy thử. Trung tâm nhận bạn làm gia sư cấp độ Cơ bản, mã gia sư ${d.code}. Hãy đọc mục "Nội quy & Quy định" trong ứng dụng trước buổi dạy đầu tiên.`;
    return {
      subject,
      text: [hello, '', body, '', link].join('\n'),
      html: page([escapeHtml(hello), escapeHtml(body), linkHtml]),
    };
  }
  if (d.stage === 'REJECTED') {
    const subject = 'TimGiaSu: kết quả hồ sơ gia sư';
    const body =
      'Cảm ơn bạn đã ứng tuyển làm gia sư. Rất tiếc, trung tâm chưa thể nhận bạn lần này.';
    const reason = d.reason ? `Lý do: ${d.reason}` : null;
    return {
      subject,
      text: [hello, '', body, ...(reason ? [reason] : [])].join('\n'),
      html: page([escapeHtml(hello), escapeHtml(body), ...(reason ? [escapeHtml(reason)] : [])]),
    };
  }
  return null;
}

/**
 * Sends the recruitment e-mails on TutorRecruitmentChanged: only identity-service knows the
 * account's e-mail. Never throws: a failed e-mail is logged, the Admin sees the step in the app
 * and the Tutor sees the invitation on their profile.
 */
@Injectable()
export class RecruitmentMailer implements OnModuleInit {
  private readonly logger = new Logger(RecruitmentMailer.name);
  private readonly from = process.env.SMTP_FROM || 'TMS <no-reply@tms.local>';
  private readonly transport = smtpTransport();

  constructor(private readonly messaging: Messaging) {}

  async onModuleInit(): Promise<void> {
    await this.messaging.subscribe('TutorRecruitmentChanged', async (event, tx) => {
      await this.send(tx, event.data);
    });
  }

  async send(sql: SqlExecutor, d: Recruitment): Promise<boolean> {
    const mail = renderRecruitmentMail(d);
    if (!mail || !this.transport) return false;
    const [user] = await sql.$queryRawUnsafe<{ email: string }[]>(
      'SELECT email FROM users WHERE id = $1::uuid',
      d.tutorId,
    );
    if (!user) {
      this.logger.warn(`recruitment e-mail (${d.stage}): no account ${d.tutorId}`);
      return false;
    }
    try {
      await this.transport.sendMail({ from: this.from, to: user.email, ...mail });
      this.logger.log(`recruitment e-mail (${d.stage}) sent to ${d.tutorId}`);
      return true;
    } catch (err) {
      this.logger.warn(
        `recruitment e-mail (${d.stage}) to ${d.tutorId} failed: ${err instanceof Error ? err.message : err}`,
      );
      return false;
    }
  }
}

@Module({ providers: [RecruitmentMailer] })
export class RecruitmentModule {}
