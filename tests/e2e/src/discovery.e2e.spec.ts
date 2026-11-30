/**
 * P3 of the centre model (docs/08 §4.1, §6): a Student finds an open Class in the catalog and its
 * Tutor in the directory (public fields only, real free slots), saves both as favourites, sends
 * the Class to their Parent, and the Parent approves: a LearningRequest is SUBMITTED.
 */
import { randomUUID } from 'node:crypto';
import {
  addDays,
  eventually,
  newTutor,
  selfRegistered,
  verify,
  vnDate,
  withClaims,
  type Client,
} from './support';

/** The date of birth of someone who is `age` today (Vietnam date). */
function bornYearsAgo(age: number) {
  const [y, m, d] = vnDate().split('-').map(Number);
  return new Date(Date.UTC(y - age, m - 1, d)).toISOString().slice(0, 10);
}

const ok = <T>(r: { status: number; body: T }, what: string, status = 200) => {
  if (r.status !== status) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

describe('End-to-end: catalog, Tutor directory, favourites, proposals (docs/08 P3)', () => {
  let tutor: Client;
  let tutorId: string;
  let classId: string;
  /** Unique to this run, so other suites' Classes never match the filters. */
  const subject = `Toán ${randomUUID().slice(0, 6)}`;
  let student: Client;
  let parent: Client;
  let studentId: string;

  beforeAll(async () => {
    const { client: admin } = await withClaims('ADMIN');
    tutor = await newTutor({ verified: false });
    await verify(tutor, admin, {
      displayName: 'Cô Lan Khám Phá',
      subjects: [{ subject, gradeFrom: 8, gradeTo: 9 }],
      areas: [{ kind: 'LOCAL', provinceCode: 79 }],
      availability: [{ weekday: 3, startTime: '17:00', endTime: '21:00' }],
    });
    tutorId = ok(await tutor.get('/tutors/me'), 'me').tutorId;

    classId = ok(
      // The centre sets tuition (docs/08 C10): the Admin opens the Class for the Tutor.
      await admin.post('/classes', {
        tutorId,
        name: 'Toán 9 ôn thi vào 10',
        subject,
        type: 'GROUP',
        maxStudents: 4,
        feeType: 'PER_SESSION',
        feeAmount: 220_000,
        gradeFrom: 9,
        gradeTo: 9,
        mode: 'OFFLINE',
        provinceCode: 79,
        description: 'Ôn thi vào 10, mỗi tuần một buổi',
      }),
      'class',
      201,
    ).id;
    // Every Wednesday 18:00–19:30 (Vietnam), as soon as the Class reaches schedule-service.
    await eventually(async () =>
      ok(
        await tutor.post('/schedules', {
          classId,
          weekday: 3,
          startTime: '18:00',
          endTime: '19:30',
          fromDate: addDays(vnDate(), 1),
        }),
        'schedule',
        201,
      ),
    );

    // A 15-year-old who signed up on their own, linked to their Parent with a family code.
    const self = await selfRegistered('STUDENT', {
      fullName: 'Phạm Gia Bảo',
      dob: bornYearsAgo(15),
    });
    student = self.client;
    studentId = (await eventually(async () => ok(await student.get('/students/me'), 'students/me')))
      .id;
    const code = ok(await student.post('/family/codes', { studentId }), 'code', 201).code;
    parent = (await selfRegistered('PARENT')).client;
    ok(await parent.put('/parents/me', { fullName: 'Phạm Thu Hà', phone: '0903334455' }), 'me');
    ok(await parent.post('/family/codes/accept', { code }), 'accept');
  });

  test('the catalog lists the Class and filters it in and out', async () => {
    const found = (query: string) =>
      student
        .get(`/classes/catalog?subject=${encodeURIComponent(subject)}&${query}`)
        .then((r) => ok(r, 'catalog').items as { id: string; weeklySlots: unknown[] }[]);
    // The weekly time arrives with SessionChanged from schedule-service.
    const listed = await eventually(async () => {
      const [c] = await found('weekday=3&from=17:00&to=20:00');
      if (!c) throw new Error('not listed yet');
      return c;
    });
    expect(listed).toMatchObject({
      id: classId,
      tutorId,
      mode: 'OFFLINE',
      provinceCode: 79,
      feeAmount: 220_000,
      seatsLeft: 4,
      weeklySlots: [{ weekday: 3, startTime: '18:00', endTime: '19:30' }],
    });
    expect(await found('grade=9&mode=OFFLINE&provinceCode=79&feeMax=250000')).toHaveLength(1);
    for (const out of ['grade=10', 'mode=ONLINE', 'provinceCode=1', 'feeMax=200000', 'weekday=4']) {
      expect({ out, found: await found(out) }).toEqual({ out, found: [] });
    }
  });

  test('the directory shows the public profile only, with real free slots', async () => {
    const card = await eventually(async () => {
      const body = ok(await parent.get(`/tutors/directory/${tutorId}`), 'directory');
      // The Wednesday Session is cut out of the 17:00–21:00 hours.
      const split = body.freeSlots.filter(
        (s: { weekday: number; startTime: string; endTime: string }) =>
          s.weekday === 3 && s.startTime === '19:30',
      );
      if (split.length === 0) throw new Error('sessions not reflected yet');
      return body;
    });
    expect(card).toMatchObject({
      tutorId,
      displayName: 'Cô Lan Khám Phá',
      school: 'Đại học Sư phạm Hà Nội',
      subjects: [{ subject, gradeFrom: 8, gradeTo: 9 }],
      certificates: [
        {
          kind: 'DEGREE',
          title: 'Cử nhân Sư phạm Toán',
          verification: 'Đã xác minh bởi Trung tâm',
        },
      ],
      stats: { sessionsTaught: 0, studentsTaught: 0 },
    });
    const wednesday = card.freeSlots.find(
      (s: { weekday: number; startTime: string }) => s.weekday === 3 && s.startTime === '19:30',
    );
    expect(card.freeSlots).toContainEqual(
      expect.objectContaining({ date: wednesday.date, startTime: '17:00', endTime: '18:00' }),
    );
    // Never the Tutor's e-mail, files or document numbers.
    const list = ok(
      await student.get(`/tutors/directory?subject=${encodeURIComponent(subject)}`),
      'list',
    ).items;
    expect(list.map((t: { tutorId: string }) => t.tutorId)).toEqual([tutorId]);
    for (const json of [JSON.stringify(card), JSON.stringify(list)]) {
      expect(json).not.toContain(tutor.email);
      expect(json).not.toContain('bang.pdf');
      for (const key of ['email', 'phone', 'file', 'number', 'bio', 'gpa'])
        expect(json).not.toContain(`"${key}"`);
    }
  });

  test('favourites, then a proposal the Parent approves into a LearningRequest', async () => {
    ok(await student.put(`/favourites/classes/${classId}`, {}), 'fav class');
    ok(await student.put(`/favourites/tutors/${tutorId}`, {}), 'fav tutor');
    const favs = ok(await student.get('/favourites'), 'favourites');
    expect(favs.classes.map((c: { id: string }) => c.id)).toEqual([classId]);
    expect(favs.tutorIds).toEqual([tutorId]);

    const sent = ok(
      await student.post('/proposals', { studentId, classId, message: 'Con muốn học lớp này' }),
      'propose',
      201,
    );
    const inbox = ok(await parent.get(`/proposals?studentId=${studentId}`), 'inbox');
    expect(inbox).toMatchObject({ canDecide: true, items: [{ id: sent.id, status: 'PENDING' }] });

    const approved = ok(await parent.post(`/proposals/${sent.id}/approve`), 'approve');
    expect(approved.learningRequest).toMatchObject({
      studentId,
      classId,
      status: 'SUBMITTED',
      proposalId: sent.id,
    });
    const requests = ok(await parent.get(`/learning-requests?studentId=${studentId}`), 'requests');
    expect(requests.map((r: { id: string }) => r.id)).toEqual([approved.learningRequest.id]);

    // A Tutor proposal the Parent declines, with a reason.
    const other = ok(await student.post('/proposals', { studentId, tutorId }), 'propose', 201);
    expect((await parent.post(`/proposals/${other.id}/decline`, {})).status).toBe(400);
    const declined = ok(
      await parent.post(`/proposals/${other.id}/decline`, { reason: 'Đã đủ lớp học thêm' }),
      'decline',
    );
    expect(declined).toMatchObject({ status: 'DECLINED', declineReason: 'Đã đủ lớp học thêm' });
    // A stranger sees nothing of this family.
    const { client: stranger } = await selfRegistered('PARENT');
    expect((await stranger.get(`/proposals?studentId=${studentId}`)).status).toBe(404);
    expect((await stranger.post(`/proposals/${other.id}/approve`)).status).toBe(404);
  });
});
