/**
 * P5 of the centre model (docs/08 §5.1): the online classroom through the gateway. The Tutor
 * gives assignments, a Student of the Class hands work in (in time → SUBMITTED, after the due
 * time → LATE, or refused when late work is not accepted), files over 5 MB are refused, the
 * Tutor grades; a Student of another Class and another Tutor get 404 (BR-AC-03).
 */
import { randomBytes } from 'node:crypto';
import {
  addDays,
  eventually,
  newClass,
  newStaff,
  newTutor,
  selfRegistered,
  vnDate,
  withClaims,
  type Client,
} from './support';

const HOUR = 3_600_000;
/** An adult pays for themselves: no Parent needed to join a paid Class (BR-ST-11). */
const adultDob = () => addDays(vnDate(), -19 * 365);

async function ownStudent(name: string) {
  const { client } = await selfRegistered('STUDENT', { fullName: name, dob: adultDob() });
  const me = await eventually(async () => {
    const r = await client.get('/students/me');
    if (r.status !== 200) throw new Error(`students/me: ${r.status}`);
    return r.body as { id: string };
  });
  return { client, id: me.id };
}

describe('End-to-end: the online classroom (docs/08 P5)', () => {
  let tutor: Client;
  let otherTutor: Client;
  let classId: string;
  let otherClassId: string;
  let an: { client: Client; id: string };
  let outsider: { client: Client; id: string };

  beforeAll(async () => {
    const { client: admin } = await withClaims('ADMIN');
    const staff = (await newStaff(admin)).client;
    tutor = await newTutor();
    otherTutor = await newTutor();
    classId = (await newClass(tutor, 'PER_SESSION', 200_000)).id;
    otherClassId = (await newClass(otherTutor, 'PER_SESSION', 200_000)).id;
    an = await ownStudent('Trần Bảo An');
    outsider = await ownStudent('Lê Ngoại');
    for (const [student, cls] of [
      [an, classId],
      [outsider, otherClassId],
    ] as const) {
      await eventually(async () => {
        const r = await staff.post(`/classes/${cls}/enrollments`, { studentId: student.id });
        if (r.status !== 201) throw new Error(`enroll: ${r.status} ${JSON.stringify(r.body)}`);
      });
    }
    // StudentEnrolled reaches academic-service.
    await eventually(async () => {
      const r = await an.client.get(`/academic/classes/${classId}?studentId=${an.id}`);
      if (r.status !== 200) throw new Error(`classroom: ${r.status} ${JSON.stringify(r.body)}`);
    });
  });

  const give = (body: object) =>
    tutor.post(`/academic/classes/${classId}/assignments`, {
      title: 'Bài tập về nhà',
      instructions: 'Làm bài 1–5 trang 42',
      dueAt: new Date(Date.now() + 24 * HOUR).toISOString(),
      ...body,
    });
  const submit = (id: string, body: object = {}) =>
    an.client.put(`/academic/assignments/${id}/submission`, {
      studentId: an.id,
      text: 'Bài làm của An',
      ...body,
    });

  test('a Student of another Class, and another Tutor, get 404 (BR-AC-03)', async () => {
    const a = await give({});
    expect(a.status).toBe(201);
    const q = `?studentId=${outsider.id}`;
    for (const path of [
      `/academic/classes/${classId}${q}`,
      `/academic/classes/${classId}/assignments${q}`,
      `/academic/classes/${classId}/materials${q}`,
      `/academic/assignments/${a.body.id}${q}`,
      // Naming An does not help someone who is not An.
      `/academic/classes/${classId}?studentId=${an.id}`,
    ]) {
      expect({ path, status: (await outsider.client.get(path)).status }).toEqual({
        path,
        status: 404,
      });
    }
    expect((await otherTutor.get(`/academic/classes/${classId}`)).status).toBe(404);
    expect((await otherTutor.get(`/academic/assignments/${a.body.id}`)).status).toBe(404);
    expect(
      (
        await outsider.client.put(`/academic/assignments/${a.body.id}/submission`, {
          studentId: outsider.id,
          text: 'x',
        })
      ).status,
    ).toBe(404);
    // The Class's own Student sees it.
    const mine = await an.client.get(`/academic/assignments/${a.body.id}?studentId=${an.id}`);
    expect(mine.status).toBe(200);
    expect(mine.body.work).toHaveLength(1);
  });

  test('in time → SUBMITTED; after the due time → LATE, or 422 when late work is refused', async () => {
    const inTime = (await give({})).body;
    const late = (await give({ dueAt: new Date(Date.now() - HOUR).toISOString(), allowLate: true }))
      .body;
    const closed = (await give({ dueAt: new Date(Date.now() - HOUR).toISOString() })).body;

    expect((await submit(inTime.id)).body).toMatchObject({ status: 'SUBMITTED', onTime: true });
    expect((await submit(late.id)).body).toMatchObject({ status: 'LATE', onTime: false });
    const refused = await submit(closed.id);
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('DEADLINE_PASSED');

    // The Tutor grades the late one out of 10; the Student reads it in the to-do list.
    const detail = await tutor.get(`/academic/assignments/${late.id}`);
    const sub = detail.body.work.find((w: { studentId: string }) => w.studentId === an.id);
    expect(sub.status).toBe('LATE');
    const graded = await tutor.post(`/academic/submissions/${sub.submission.id}/grade`, {
      action: 'GRADE',
      score: 8,
      comment: 'Tốt, nhưng nộp muộn',
    });
    expect(graded.status).toBe(200);
    const todo = await an.client.get(`/academic/students/${an.id}/todo`);
    expect(todo.body.done).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ assignmentId: late.id, status: 'GRADED', score: 8 }),
      ]),
    );
    expect(todo.body.todo).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ assignmentId: closed.id, overdue: true, canSubmit: false }),
      ]),
    );
  });

  test('files: over 5 MB is refused; a file handed in is downloaded by the Tutor only', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(5 * 1024 * 1024)]);
    const tooBig = await an.client.post('/academic/files', {
      name: 'qua-lon.pdf',
      contentBase64: big.toString('base64'),
    });
    expect(tooBig.status).toBe(413);
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(1000)]);
    const up = await an.client.post('/academic/files', {
      name: 'bai-lam.pdf',
      contentBase64: pdf.toString('base64'),
    });
    expect(up.status).toBe(201);
    const a = (await give({})).body;
    const handedIn = await submit(a.id, { fileIds: [up.body.id] });
    expect(handedIn.body.files).toEqual([expect.objectContaining({ name: 'bai-lam.pdf' })]);
    expect((await tutor.get(`/academic/files/${up.body.id}`)).status).toBe(200);
    expect(
      (await outsider.client.get(`/academic/files/${up.body.id}?studentId=${outsider.id}`)).status,
    ).toBe(404);
    expect((await otherTutor.get(`/academic/files/${up.body.id}`)).status).toBe(404);
  });
});
