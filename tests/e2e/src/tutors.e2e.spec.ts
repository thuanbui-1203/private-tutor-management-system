/**
 * Tutor profiles through the gateway (docs/07 §2, §5): a credential file goes through the
 * gateway into the Realtime Database emulator, an Admin reviews it, and only the owner and Admins
 * get the file back.
 */
import { randomBytes } from 'node:crypto';
import {
  eventually,
  GATEWAY,
  newClass,
  newStudent,
  newTutor,
  verify,
  withClaims,
  type Client,
} from './support';

const file = Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(1_500_000)]);

async function download(client: Client, path: string) {
  const res = await fetch(`${GATEWAY}${path}`, {
    headers: { authorization: `Bearer ${client.token}` },
  });
  return {
    status: res.status,
    type: res.headers.get('content-type'),
    body: Buffer.from(await res.arrayBuffer()),
  };
}

describe('End-to-end: Tutor verification', () => {
  test('a Tutor submits with a 1.5 MB credential, an Admin verifies it; strangers get nothing', async () => {
    const tutor = await newTutor({ verified: false });
    const tutorId = (await tutor.get('/users/me')).body.id as string;
    const { client: admin } = await withClaims('ADMIN');

    const saved = await tutor.put('/tutors/me', {
      kind: 'GRADUATE',
      displayName: 'Trần Thị Bình',
      phone: '0987 654 321',
      provinceCode: 1,
      school: 'Đại học Bách khoa Hà Nội',
      schoolCountry: 'VN',
      subjects: [{ subject: 'Vật lý', gradeFrom: 10, gradeTo: 12, suggestedFee: 250000 }],
      areas: [{ kind: 'LOCAL', provinceCode: 1, wardCode: null }, { kind: 'ONLINE' }],
      availability: [{ weekday: 7, startTime: '08:00', endTime: '11:00' }],
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ phone: '0987654321', provinceCode: 1 });
    // identity-service copies the contact onto the account (TutorContactChanged, docs/11 S1):
    // the Admin finds the Tutor by phone or province on "Người dùng".
    await eventually(async () => {
      const found = await admin.get('/users?role=TUTOR&q=654321');
      expect(found.body.map((u: { id: string }) => u.id)).toContain(tutorId);
      const [me] = found.body.filter((u: { id: string }) => u.id === tutorId);
      expect(me).toMatchObject({ fullName: 'Trần Thị Bình', phone: '0987654321', provinceCode: 1 });
    });
    const added = await tutor.post('/tutors/me/credentials', {
      kind: 'DEGREE',
      title: 'Kỹ sư Vật lý kỹ thuật',
      issuer: 'Đại học Bách khoa Hà Nội',
      country: 'VN',
      file: { name: 'bang.pdf', contentBase64: file.toString('base64') },
    });
    expect(added.status).toBe(201);
    const credentialId = added.body.credentials[0].id as string;
    // An applicant sends a CV (docs/11 §4).
    const cv = await tutor.post('/tutors/me/credentials', {
      kind: 'CV',
      title: 'CV',
      issuer: 'Tự khai',
      country: 'VN',
      file: { name: 'cv.pdf', contentBase64: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64') },
    });
    expect(cv.status).toBe(201);
    expect((await tutor.post('/tutors/me/submit')).body.status).toBe('SUBMITTED');

    // Only an Admin reviews, and the file comes back byte for byte, through the gateway.
    expect((await tutor.get('/tutors')).status).toBe(403);
    const mine = await download(tutor, `/tutors/me/credentials/${credentialId}/file`);
    expect(mine.status).toBe(200);
    expect(mine.body.equals(file)).toBe(true);
    const other = await newTutor({ verified: false });
    expect((await download(other, `/tutors/me/credentials/${credentialId}/file`)).status).toBe(404);
    expect(
      (await download(other, `/tutors/${tutorId}/credentials/${credentialId}/file`)).status,
    ).toBe(403);
    const seen = await download(admin, `/tutors/${tutorId}/credentials/${credentialId}/file`);
    expect(seen.status).toBe(200);
    expect(seen.type).toBe('application/pdf');

    const waiting = await admin.get('/tutors?waiting=true');
    expect(waiting.body.map((r: { tutorId: string }) => r.tutorId)).toContain(tutorId);
    // Recruitment (docs/11 §4): CV round, one invitation, both rounds, then the hire.
    expect((await admin.post(`/tutors/${tutorId}/recruitment/cv`, {})).status).toBe(200);
    const invited = await admin.post(`/tutors/${tutorId}/recruitment/invite`, {
      interviewAt: new Date(Date.now() + 86_400_000).toISOString(),
      trialAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      trialSubject: 'Vật lý',
    });
    expect(invited.status).toBe(200);
    expect((await tutor.get('/tutors/me')).body.recruitment.stage).toBe('INVITED');
    for (const round of ['INTERVIEW', 'TRIAL'])
      expect(
        (await admin.post(`/tutors/${tutorId}/recruitment/results`, { round, result: 'PASSED' }))
          .status,
      ).toBe(200);
    const profile = (await admin.get(`/tutors/${tutorId}`)).body;
    const verified = await admin.post(`/tutors/${tutorId}/review`, {
      decision: 'VERIFY',
      credentials: profile.credentials.map((c: { id: string }) => ({
        id: c.id,
        status: 'VERIFIED',
      })),
      subjects: profile.subjects.map((s: { id: string }) => ({ id: s.id, status: 'VERIFIED' })),
    });
    expect(verified.status).toBe(200);
    expect((await tutor.get('/tutors/me')).body.status).toBe('VERIFIED');
  });

  test('an unverified Tutor can prepare a Class but not take Students until verified (BR-TU-01)', async () => {
    const tutor = await newTutor({ verified: false });
    const student = await newStudent(tutor);
    const cls = await newClass(tutor, 'PER_SESSION', 200_000);
    const refused = await tutor.post(`/classes/${cls.id}/enrollments`, { studentId: student.id });
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('TUTOR_NOT_VERIFIED');

    await verify(tutor);
    // TutorStatusChanged travels to class-service through RabbitMQ.
    await eventually(async () => {
      const r = await tutor.post(`/classes/${cls.id}/enrollments`, { studentId: student.id });
      expect(r.status).toBe(201);
    });
  });
});
