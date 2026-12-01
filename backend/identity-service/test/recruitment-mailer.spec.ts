import { renderRecruitmentMail } from '../src/recruitment/recruitment-mailer';

/** The recruitment e-mails (docs/11 §4). */
describe('recruitment e-mails', () => {
  const base = {
    tutorId: '00000000-0000-4000-8000-000000000001',
    fullName: 'Trần <Bình>',
    invitation: null,
    reason: null,
    code: null,
  };

  it('one invitation carries the interview, the trial teaching, the place and the subject', () => {
    const mail = renderRecruitmentMail({
      ...base,
      stage: 'INVITED',
      invitation: {
        interviewAt: '2030-01-05T02:00:00.000Z',
        trialAt: '2030-01-06T08:30:00.000Z',
        online: false,
        place: '12 Lê Lợi, Quận 1',
        trialSubject: 'Toán',
        note: 'Mang theo bằng gốc',
      },
    })!;
    expect(mail.subject).toContain('phỏng vấn và dạy thử');
    expect(mail.text).toContain('09:00'); // Vietnam time
    expect(mail.text).toContain('15:30');
    expect(mail.text).toContain('Địa điểm: 12 Lê Lợi, Quận 1');
    expect(mail.text).toContain('môn Toán');
    expect(mail.text).toContain('Mang theo bằng gốc');
    expect(mail.html).toContain('Trần &lt;Bình&gt;');
  });

  it('an online invitation gives the link', () => {
    const mail = renderRecruitmentMail({
      ...base,
      stage: 'INVITED',
      invitation: {
        interviewAt: '2030-01-05T02:00:00.000Z',
        trialAt: '2030-01-06T02:00:00.000Z',
        online: true,
        place: 'https://meet.example.com/abc',
        trialSubject: 'Tiếng Anh',
        note: null,
      },
    })!;
    expect(mail.text).toContain('Trực tuyến: https://meet.example.com/abc');
  });

  it('the hire gives the code; the rejection the reason; other stages send nothing', () => {
    expect(renderRecruitmentMail({ ...base, stage: 'HIRED', code: 'GS.C.26123' })!.text).toContain(
      'GS.C.26123',
    );
    const no = renderRecruitmentMail({ ...base, stage: 'REJECTED', reason: 'Chưa đạt dạy thử' })!;
    expect(no.subject).toContain('kết quả');
    expect(no.text).toContain('Lý do: Chưa đạt dạy thử');
    expect(renderRecruitmentMail({ ...base, stage: 'APPLIED' })).toBeNull();
    expect(renderRecruitmentMail({ ...base, stage: 'CV_PASSED' })).toBeNull();
  });
});
