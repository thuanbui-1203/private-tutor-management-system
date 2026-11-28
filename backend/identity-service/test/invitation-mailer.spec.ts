import { renderFamilyLink, renderInvitation } from '../src/invitations/invitation-mailer';

describe('activation email', () => {
  const mail = {
    to: 'ph@example.com',
    fullName: 'Nguyễn <Lan>',
    role: 'PARENT' as const,
    acceptUrl: 'https://app.example.com/invite/abc_123',
    expiresAt: new Date('2030-01-08T03:00:00Z'),
  };

  it('carries the activation link, role and expiry (Vietnam time) in text and HTML', () => {
    const { subject, text, html } = renderInvitation(mail);
    expect(subject).toContain('Kích hoạt');
    expect(text).toContain('https://app.example.com/invite/abc_123');
    expect(text).toContain('phụ huynh');
    expect(text).toContain('10:00');
    expect(html).toContain('href="https://app.example.com/invite/abc_123"');
  });

  it('escapes the name in HTML', () => {
    expect(renderInvitation(mail).html).toContain('Nguyễn &lt;Lan&gt;');
  });
});

describe('family link email (docs/08 §3.1)', () => {
  const mail = {
    to: 'ph@example.com',
    direction: 'STUDENT_INVITES_GUARDIAN' as const,
    inviterName: 'Trần <An>',
    studentName: 'Trần <An>',
    linkId: '00000000-0000-4000-8000-000000000009',
    code: '042917',
    expiresAt: '2030-01-08T03:00:00Z',
  };

  it('carries the code, the link page and the expiry, and escapes names', () => {
    process.env.FRONTEND_URL = 'https://app.example.com';
    const { subject, text, html } = renderFamilyLink(mail);
    expect(subject).toContain('phụ huynh');
    expect(text).toContain('042917');
    expect(text).toContain(
      'https://app.example.com/family/link?id=00000000-0000-4000-8000-000000000009',
    );
    expect(text).toContain('10:00');
    expect(html).toContain('Trần &lt;An&gt;');
    expect(html).not.toContain('<An>');
  });

  it('asks a child to use the profile their Parent made', () => {
    expect(renderFamilyLink({ ...mail, direction: 'PARENT_INVITES_CHILD' }).subject).toContain(
      'hồ sơ học sinh',
    );
  });
});
