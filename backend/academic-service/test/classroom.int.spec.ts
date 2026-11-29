/**
 * The online classroom (docs/08 §5.1, P5) against a throwaway database, the Realtime Database
 * emulator and fake class-, schedule- and student-services:
 *   docker compose up -d postgres && pnpm emulators   # in another terminal
 *   pnpm --filter @tms/academic-service test:int
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  createEvent,
  type EventData,
  type EventType,
  type InternalClassRosterResponse,
  type InternalClassSessionsResponse,
} from '@tms/contracts';
import { configureApp } from '../src/app.setup';
import { CopiesService } from '../src/access/copies.service';
import { FilesService } from '../src/files/files.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, type TestDb } from './support';

const RTDB = process.env.TEST_RTDB ?? '127.0.0.1:9002';
const NS = `academic-it-${randomUUID().slice(0, 8)}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** What the fake class-, schedule- and student-services answer. */
const classes = new Map<string, InternalClassRosterResponse>();
const schedules = new Map<string, InternalClassSessionsResponse>();
/** `${studentId}:${userId}` → relation. */
const relations = new Map<string, string>();
let calls: string[] = [];

const pdf = (bytes = 200) => Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(bytes)]);
const b64 = (b: Buffer) => b.toString('base64');

describe('academic-service: the online classroom (docs/08 §5.1)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fake: Server;

  beforeAll(async () => {
    env = await createTestDb('academic_it');
    fake = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      calls.push(url.pathname);
      const parts = url.pathname.split('/'); // ['', 'internal', kind, id, what]
      const [, , kind, id, what] = parts;
      let body: unknown = null;
      if (kind === 'classes' && what === 'roster') body = classes.get(id);
      if (kind === 'classes' && what === 'sessions')
        body = schedules.get(id) ?? { classId: id, sessions: [], attendance: [] };
      if (kind === 'students' && what === 'classes')
        body = {
          studentId: id,
          classIds: [...classes.values()]
            .filter((c) => c.members.some((m) => m.studentId === id))
            .map((c) => c.classId),
        };
      if (kind === 'students' && what === 'access') {
        const userId = url.searchParams.get('userId')!;
        body = { studentId: id, userId, relation: relations.get(`${id}:${userId}`) ?? null };
      }
      res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body ?? { message: 'not found' }));
    });
    await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
    process.env.CLASS_SERVICE_URL = base;
    process.env.SCHEDULE_SERVICE_URL = base;
    process.env.STUDENT_SERVICE_URL = base;
    process.env.FIREBASE_PROJECT_ID = 'demo-tms';
    process.env.FIREBASE_DATABASE_EMULATOR_HOST = RTDB;
    process.env.FIREBASE_DATABASE_URL = `http://${RTDB}?ns=${NS}`;
    process.env.FILE_DATA_KEY = randomBytes(32).toString('base64');
    const { AppModule } = await import('../src/app.module');
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await env?.close();
    await new Promise((r) => fake?.close(r));
    await fetch(`http://${RTDB}/.json?ns=${NS}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer owner' },
    });
  });

  const http = () => request(app.getHttpServer());
  const copies = () => app.get(CopiesService);
  async function deliver<T extends EventType>(
    type: T,
    data: EventData<T>,
    handler: (e: never, tx: never) => Promise<void>,
    occurredAt?: Date,
  ) {
    const event = createEvent(type, data, { correlationId: randomUUID() });
    if (occurredAt) (event as { occurredAt: string }).occurredAt = occurredAt.toISOString();
    await app.get(PrismaService).$transaction((tx) => handler(event as never, tx as never));
  }
  const outbox = async (type: string) =>
    (
      await env.db.query(
        `SELECT payload->'data' AS d FROM outbox_events WHERE event_type = $1 ORDER BY created_at`,
        [type],
      )
    ).rows.map((r) => r.d);
  const upload = (who: Record<string, string>, data: Buffer, name = 'bai-lam.pdf') =>
    http()
      .post('/academic/files')
      .set(who)
      .send({ name, contentBase64: b64(data) });

  /**
   * A Class class-service knows (made "before" this service: no events), its Tutor, two Students
   * with a parent each, and one Session that ended an hour ago, with Attendance.
   */
  function world() {
    const tutor = as('TUTOR');
    const classId = randomUUID();
    const an = { id: randomUUID(), user: as('STUDENT'), parent: as('PARENT') };
    const binh = { id: randomUUID(), user: as('STUDENT'), parent: as('PARENT') };
    for (const s of [an, binh]) {
      relations.set(`${s.id}:${s.user['x-user-id']}`, 'self');
      relations.set(`${s.id}:${s.parent['x-user-id']}`, 'primary-parent');
    }
    const sessionId = randomUUID();
    const start = new Date(Date.now() - 2 * HOUR);
    const date = new Date(start.getTime() + 7 * HOUR).toISOString().slice(0, 10);
    classes.set(classId, {
      classId,
      tutorId: tutor['x-user-id'],
      kind: 'REGULAR',
      open: true,
      members: [
        { studentId: an.id, studentName: 'An', joinedAt: '2026-01-05', leftAt: null },
        { studentId: binh.id, studentName: 'Bình', joinedAt: '2026-01-05', leftAt: null },
      ],
    });
    schedules.set(classId, {
      classId,
      sessions: [
        {
          sessionId,
          startAt: start.toISOString(),
          endAt: new Date(start.getTime() + HOUR).toISOString(),
          status: 'COMPLETED',
        },
      ],
      attendance: [
        { sessionId, studentId: an.id, status: 'PRESENT', date },
        { sessionId, studentId: binh.id, status: 'ABSENT', date },
      ],
    });
    return { tutor, classId, an, binh, sessionId, date };
  }
  const fam = (s: { id: string }) => `?studentId=${s.id}`;
  async function assignment(
    w: ReturnType<typeof world>,
    over: Partial<{ dueAt: string; allowLate: boolean; maxScore: number }> = {},
  ) {
    const { body } = await http()
      .post(`/academic/classes/${w.classId}/assignments`)
      .set(w.tutor)
      .send({
        title: 'Bài tập phương trình bậc hai',
        instructions: 'Làm bài 1 đến 5 trang 42',
        dueAt: new Date(Date.now() + DAY).toISOString(),
        ...over,
      })
      .expect(201);
    return body as { id: string; maxScore: number };
  }

  it('copies a Class made before this service from class- and schedule-service on first access', async () => {
    const w = world();
    calls = [];
    const { body } = await http().get(`/academic/classes/${w.classId}`).set(w.tutor).expect(200);
    expect(body).toMatchObject({ view: 'class', canTeach: true, open: true });
    expect(body.members.map((m: { studentName: string }) => m.studentName)).toEqual(['An', 'Bình']);
    expect(calls).toEqual([
      `/internal/classes/${w.classId}/roster`,
      `/internal/classes/${w.classId}/sessions`,
    ]);
    // The copy is complete now: no further calls, events keep it up to date.
    calls = [];
    await http().get(`/academic/classes/${w.classId}/sessions`).set(w.tutor).expect(200);
    expect(calls).toEqual([]);
    // A Class class-service does not know is a 404, for everyone.
    await http().get(`/academic/classes/${randomUUID()}`).set(as('ADMIN')).expect(404);
  });

  it('BR-AC-03: the Tutor, Staff and Admins see the Class; a family only its own part; outsiders 404', async () => {
    const w = world();
    const other = world(); // another Class, another Tutor, other Students
    await http().get(`/academic/classes/${w.classId}`).set(as('STAFF')).expect(200);
    const a = await assignment(w);

    // Another Class's Tutor, Student and Parent: 404, never 403, on every read.
    const outsiders = [
      { who: other.tutor, q: '' },
      { who: other.an.user, q: fam(other.an) },
      { who: other.an.parent, q: fam(other.an) },
      // Naming a Student of this Class they are not related to does not help.
      { who: other.an.user, q: fam(w.an) },
      { who: other.an.parent, q: fam(w.binh) },
    ];
    for (const { who, q } of outsiders) {
      await http().get(`/academic/classes/${w.classId}${q}`).set(who).expect(404);
      await http().get(`/academic/classes/${w.classId}/sessions${q}`).set(who).expect(404);
      await http().get(`/academic/classes/${w.classId}/materials${q}`).set(who).expect(404);
      await http().get(`/academic/classes/${w.classId}/assignments${q}`).set(who).expect(404);
      await http().get(`/academic/assignments/${a.id}${q}`).set(who).expect(404);
    }
    await http()
      .put(`/academic/assignments/${a.id}/submission`)
      .set(other.an.user)
      .send({ studentId: other.an.id, text: 'Bài làm' })
      .expect(404);

    // A family sees only its own Student, also when the Parent reads for the child.
    const { body: mine } = await http()
      .get(`/academic/classes/${w.classId}${fam(w.an)}`)
      .set(w.an.parent)
      .expect(200);
    expect(mine).toMatchObject({ view: 'student', canTeach: false });
    expect(mine.members.map((m: { studentName: string }) => m.studentName)).toEqual(['An']);
    const { body: work } = await http()
      .get(`/academic/assignments/${a.id}${fam(w.an)}`)
      .set(w.an.user)
      .expect(200);
    expect(work.work).toEqual([expect.objectContaining({ studentId: w.an.id })]);
    // Staff read, but do not teach.
    await http()
      .post(`/academic/classes/${w.classId}/assignments`)
      .set(as('STAFF'))
      .send({ title: 'x', instructions: 'y', dueAt: new Date().toISOString() })
      .expect(403);
    // A Tutor sees a Student's progress only through their own Classes.
    await http().get(`/academic/students/${w.an.id}/progress`).set(w.tutor).expect(200);
    await http().get(`/academic/students/${w.an.id}/progress`).set(other.tutor).expect(404);
    await http().get(`/academic/students/${w.an.id}/todo`).set(other.an.parent).expect(404);
  });

  it('hands work in: SUBMITTED in time, LATE after, refused when late work is not accepted', async () => {
    const w = world();
    const inTime = await assignment(w);
    const late = await assignment(w, {
      dueAt: new Date(Date.now() - HOUR).toISOString(),
      allowLate: true,
    });
    const closed = await assignment(w, { dueAt: new Date(Date.now() - HOUR).toISOString() });
    const submit = (id: string, who = w.an.user, body: object = {}) =>
      http()
        .put(`/academic/assignments/${id}/submission`)
        .set(who)
        .send({ studentId: w.an.id, text: 'Bài làm của An', ...body });

    expect((await submit(inTime.id).expect(200)).body).toMatchObject({
      status: 'SUBMITTED',
      onTime: true,
      attempts: 1,
    });
    expect((await submit(late.id).expect(200)).body).toMatchObject({
      status: 'LATE',
      onTime: false,
    });
    expect((await submit(closed.id).expect(422)).body.code).toBe('DEADLINE_PASSED');

    // The Tutor returns the closed one... it has no submission, so nothing to return; grade the
    // late one, then nothing more can be handed in.
    const { body: detail } = await http()
      .get(`/academic/assignments/${late.id}`)
      .set(w.tutor)
      .expect(200);
    expect(detail.work.map((x: { status: string }) => x.status)).toEqual(['LATE', 'NOT_SUBMITTED']);
    const sub = detail.work[0].submission;
    await http()
      .post(`/academic/submissions/${sub.id}/grade`)
      .set(w.tutor)
      .send({ action: 'RETURN', comment: 'Làm lại bài 3' })
      .expect(200);
    // Returned to redo: accepted again after the due time, still LATE, still not on time.
    expect((await submit(late.id, w.an.parent).expect(200)).body).toMatchObject({
      status: 'LATE',
      onTime: false,
      attempts: 2,
      actedBy: w.an.parent['x-user-id'],
    });
    const graded = await http()
      .post(`/academic/submissions/${sub.id}/grade`)
      .set(w.tutor)
      .send({ action: 'GRADE', score: 7.5, comment: 'Tốt' })
      .expect(200);
    expect(graded.body).toMatchObject({ status: 'GRADED', score: 7.5 });
    expect((await submit(late.id).expect(409)).body.code).toBe('ALREADY_GRADED');
    expect(await outbox('GradeRecorded')).toContainEqual({
      studentId: w.an.id,
      classId: w.classId,
      type: 'HOMEWORK',
      score: 7.5,
    });
    // GRADE needs a score within the scale; RETURN needs a comment.
    await http()
      .post(`/academic/submissions/${sub.id}/grade`)
      .set(w.tutor)
      .send({ action: 'GRADE', score: 11 })
      .expect(422);
    await http()
      .post(`/academic/submissions/${sub.id}/grade`)
      .set(w.tutor)
      .send({ action: 'RETURN' })
      .expect(400);

    // The Student's to-do list: the closed one is overdue and cannot be handed in any more.
    const { body: todo } = await http()
      .get(`/academic/students/${w.an.id}/todo`)
      .set(w.an.user)
      .expect(200);
    expect(todo.todo).toEqual([
      expect.objectContaining({ assignmentId: closed.id, overdue: true, canSubmit: false }),
    ]);
    expect(todo.done.map((x: { status: string }) => x.status).sort()).toEqual([
      'GRADED',
      'SUBMITTED',
    ]);
  });

  it('files: 5 MB each, 5 per submission, known kinds only, attached only by their owner', async () => {
    const w = world();
    const a = await assignment(w);
    await upload(w.an.user, pdf(5 * 1024 * 1024)).expect(413);
    await upload(w.an.user, Buffer.from('MZ\x90\x00 not a document'), 'bai.pdf').expect(422);
    const mp3 = await upload(w.an.user, Buffer.from('ID3\x03\x00\x00 audio'), 'doc-bai.mp3').expect(
      201,
    );
    expect(mp3.body.mime).toBe('audio/mpeg');
    const ids: string[] = [mp3.body.id];
    for (let i = 0; i < 5; i++) ids.push((await upload(w.an.user, pdf()).expect(201)).body.id);
    const submit = (fileIds: string[], who = w.an.user) =>
      http()
        .put(`/academic/assignments/${a.id}/submission`)
        .set(who)
        .send({ studentId: w.an.id, fileIds });
    await submit(ids).expect(400); // 6 files
    // Bình's parent cannot hand in An's files, nor can anyone attach a file twice.
    const binhFile = (await upload(w.binh.user, pdf()).expect(201)).body.id;
    await submit([binhFile]).expect(422);
    const { body: sub } = await submit(ids.slice(0, 5)).expect(200);
    expect(sub.files).toHaveLength(5);

    // Downloads: An and the Tutor; not Bình (another Student's work), not another Tutor.
    const fileId = sub.files[1].id;
    const dl = await http()
      .get(`/academic/files/${fileId}${fam(w.an)}`)
      .set(w.an.parent)
      .expect(200);
    expect(dl.headers['content-disposition']).toContain('attachment');
    await http().get(`/academic/files/${fileId}`).set(w.tutor).expect(200);
    await http()
      .get(`/academic/files/${fileId}${fam(w.binh)}`)
      .set(w.binh.user)
      .expect(404);
    await http().get(`/academic/files/${fileId}`).set(world().tutor).expect(404);

    // A file uploaded but never attached disappears after a day.
    const stray = (await upload(w.an.user, pdf()).expect(201)).body.id;
    await env.db.query(
      `UPDATE stored_files SET created_at = now() - interval '2 days' WHERE id = $1`,
      [stray],
    );
    expect(await app.get(FilesService).cleanUpAll()).toBeGreaterThanOrEqual(1);
    await http().get(`/academic/files/${stray}`).set(w.an.user).expect(404);
  });

  it('materials (file or https link) and Session notes with a meeting link (BR-AC-02)', async () => {
    const w = world();
    const file = (await upload(w.tutor, pdf(), 'de-cuong.pdf').expect(201)).body.id;
    await http()
      .post(`/academic/classes/${w.classId}/materials`)
      .set(w.tutor)
      .send({ title: 'Đề cương', kind: 'FILE', fileId: file })
      .expect(201);
    await http()
      .post(`/academic/classes/${w.classId}/materials`)
      .set(w.tutor)
      .send({
        title: 'Video',
        kind: 'LINK',
        url: 'https://www.youtube.com/watch?v=x',
        sessionId: w.sessionId,
      })
      .expect(201);
    await http()
      .post(`/academic/classes/${w.classId}/materials`)
      .set(w.tutor)
      .send({ title: 'Lạ', kind: 'LINK', url: 'javascript:alert(1)' })
      .expect(400);
    const { body: list } = await http()
      .get(`/academic/classes/${w.classId}/materials${fam(w.binh)}`)
      .set(w.binh.user)
      .expect(200);
    expect(list.map((m: { title: string }) => m.title)).toEqual(['Video', 'Đề cương']);
    await http()
      .get(`/academic/files/${file}${fam(w.binh)}`)
      .set(w.binh.user)
      .expect(200);

    await http()
      .put(`/academic/classes/${w.classId}/meeting`)
      .set(w.tutor)
      .send({ meetingUrl: 'https://meet.google.com.evil.example/x' })
      .expect(400);
    await http()
      .put(`/academic/classes/${w.classId}/meeting`)
      .set(w.tutor)
      .send({ meetingUrl: 'https://meet.google.com/abc-defg-hij' })
      .expect(200);
    await http()
      .put(`/academic/sessions/${w.sessionId}/note`)
      .set(w.tutor)
      .send({ topic: 'Phương trình bậc hai', summary: 'Cả lớp hiểu bài', homework: 'Bài 1–5' })
      .expect(200);
    await http()
      .put(`/academic/sessions/${w.sessionId}/note`)
      .set(world().tutor)
      .send({ topic: 'x' })
      .expect(404);

    // A Session that has not started: the family gets the link only from 15 minutes before.
    const soon = randomUUID();
    const later = randomUUID();
    const at = (ms: number) => new Date(Date.now() + ms).toISOString();
    for (const [sessionId, start] of [
      [soon, 10 * 60_000],
      [later, 2 * HOUR],
    ] as const) {
      await deliver(
        'SessionChanged',
        {
          sessionId,
          classId: w.classId,
          tutorId: w.tutor['x-user-id'],
          startAt: at(start),
          endAt: at(start + HOUR),
          status: 'SCHEDULED',
          presentStudentIds: [],
        },
        (e, tx) => copies().onSessionChanged(e, tx),
      );
    }
    const { body: sessions } = await http()
      .get(`/academic/classes/${w.classId}/sessions${fam(w.an)}`)
      .set(w.an.user)
      .expect(200);
    const link = (id: string) =>
      sessions.find((s: { sessionId: string }) => s.sessionId === id).meetingUrl;
    expect(link(soon)).toBe('https://meet.google.com/abc-defg-hij');
    expect(link(later)).toBeNull();
    expect(
      sessions.find((s: { sessionId: string }) => s.sessionId === w.sessionId).note,
    ).toMatchObject({ topic: 'Phương trình bậc hai', homework: 'Bài 1–5' });
    const { body: tutorView } = await http()
      .get(`/academic/classes/${w.classId}/sessions`)
      .set(w.tutor)
      .expect(200);
    expect(tutorView.find((s: { sessionId: string }) => s.sessionId === later).meetingUrl).toBe(
      'https://meet.google.com/abc-defg-hij',
    );
    // The Class page never hands a family the link: only a Session, from 15 minutes before.
    for (const who of [w.an.user, w.an.parent]) {
      const { body: room } = await http()
        .get(`/academic/classes/${w.classId}${fam(w.an)}`)
        .set(who)
        .expect(200);
      expect(room).toMatchObject({ meetingUrl: null, hasMeeting: true });
    }
    const { body: tutorRoom } = await http()
      .get(`/academic/classes/${w.classId}`)
      .set(w.tutor)
      .expect(200);
    expect(tutorRoom.meetingUrl).toBe('https://meet.google.com/abc-defg-hij');

    // Every change is a Change record (ADR-0005).
    const { rows } = await env.db.query(
      `SELECT action FROM audit_log WHERE action IN ('material.create', 'class.meeting', 'session-note.create')`,
    );
    expect(new Set(rows.map((r) => r.action))).toEqual(
      new Set(['material.create', 'class.meeting', 'session-note.create']),
    );
  });

  it('events keep the copies: new members, withdrawals, corrected Attendance, newest wins', async () => {
    const w = world();
    await http().get(`/academic/classes/${w.classId}`).set(w.tutor).expect(200); // copied
    const chi = { id: randomUUID(), user: as('STUDENT') };
    relations.set(`${chi.id}:${chi.user['x-user-id']}`, 'self');
    await http()
      .get(`/academic/classes/${w.classId}${fam(chi)}`)
      .set(chi.user)
      .expect(404);
    await deliver(
      'StudentEnrolled',
      {
        enrollmentId: randomUUID(),
        classId: w.classId,
        tutorId: w.tutor['x-user-id'],
        studentId: chi.id,
        studentName: 'Chi',
        feeType: 'PER_SESSION',
        status: 'ACTIVE',
        joinedAt: w.date,
      },
      (e, tx) => copies().onEnrolled(e, tx),
    );
    await http()
      .get(`/academic/classes/${w.classId}${fam(chi)}`)
      .set(chi.user)
      .expect(200);

    // Bình withdraws: still sees past work, hands in nothing new.
    const a = await assignment(w);
    await deliver(
      'StudentWithdrawn',
      { enrollmentId: randomUUID(), classId: w.classId, studentId: w.binh.id, reason: 'REQUESTED' },
      (e, tx) => copies().onWithdrawn(e, tx),
    );
    await http()
      .get(`/academic/assignments/${a.id}${fam(w.binh)}`)
      .set(w.binh.user)
      .expect(200);
    const refused = await http()
      .put(`/academic/assignments/${a.id}/submission`)
      .set(w.binh.user)
      .send({ studentId: w.binh.id, text: 'x' })
      .expect(422);
    expect(refused.body.code).toBe('NOT_IN_CLASS');

    // Bình's ABSENT is corrected to EXCUSED; an older event arriving late changes nothing.
    const correct = (newStatus: 'EXCUSED' | 'LATE', at: Date) =>
      deliver(
        'AttendanceCorrected',
        {
          sessionId: w.sessionId,
          studentId: w.binh.id,
          classId: w.classId,
          date: w.date,
          oldStatus: 'ABSENT',
          newStatus,
        },
        (e, tx) => copies().onAttendance(e, tx),
        at,
      );
    await correct('EXCUSED', new Date());
    await correct('LATE', new Date(Date.now() - DAY));
    const { rows } = await env.db.query(
      `SELECT status FROM attendance_records WHERE student_id = $1`,
      [w.binh.id],
    );
    expect(rows).toEqual([{ status: 'EXCUSED' }]);
  });

  it('BR-AC-02/03: a Student who left keeps their old work, but gets no link and nothing newer', async () => {
    const w = world();
    await http()
      .put(`/academic/classes/${w.classId}/meeting`)
      .set(w.tutor)
      .send({ meetingUrl: 'https://meet.google.com/abc-defg-hij' })
      .expect(200);
    const material = (title: string, fileId: string) =>
      http()
        .post(`/academic/classes/${w.classId}/materials`)
        .set(w.tutor)
        .send({ title, kind: 'FILE', fileId })
        .expect(201);
    const oldFile = (await upload(w.tutor, pdf(), 'cu.pdf').expect(201)).body.id;
    await material('Tài liệu cũ', oldFile);
    const old = await assignment(w);
    // A Session running now, before An leaves: An's family gets its link.
    const running = randomUUID();
    await deliver(
      'SessionChanged',
      {
        sessionId: running,
        classId: w.classId,
        tutorId: w.tutor['x-user-id'],
        startAt: new Date(Date.now() - 10 * 60_000).toISOString(),
        endAt: new Date(Date.now() + HOUR).toISOString(),
        status: 'SCHEDULED',
        presentStudentIds: [],
      },
      (e, tx) => copies().onSessionChanged(e, tx),
    );
    const linkOf = async (sessionId: string) => {
      const { body } = await http()
        .get(`/academic/classes/${w.classId}/sessions${fam(w.an)}`)
        .set(w.an.parent)
        .expect(200);
      return body.find((s: { sessionId: string }) => s.sessionId === sessionId);
    };
    expect((await linkOf(running)).meetingUrl).toBe('https://meet.google.com/abc-defg-hij');

    await deliver(
      'StudentWithdrawn',
      { enrollmentId: randomUUID(), classId: w.classId, studentId: w.an.id, reason: 'REQUESTED' },
      (e, tx) => copies().onWithdrawn(e, tx),
    );
    // After An left: a Session in 5 minutes, a material and an assignment.
    const soon = randomUUID();
    await deliver(
      'SessionChanged',
      {
        sessionId: soon,
        classId: w.classId,
        tutorId: w.tutor['x-user-id'],
        startAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        endAt: new Date(Date.now() + HOUR).toISOString(),
        status: 'SCHEDULED',
        presentStudentIds: [],
      },
      (e, tx) => copies().onSessionChanged(e, tx),
    );
    await http()
      .put(`/academic/sessions/${soon}/note`)
      .set(w.tutor)
      .send({ topic: 'Bài mới', homework: 'Bài 6–10' })
      .expect(200);
    const newFile = (await upload(w.tutor, pdf(), 'moi.pdf').expect(201)).body.id;
    await material('Tài liệu mới', newFile);
    const fresh = await assignment(w);

    for (const who of [w.an.user, w.an.parent]) {
      const { body: room } = await http()
        .get(`/academic/classes/${w.classId}${fam(w.an)}`)
        .set(who)
        .expect(200);
      expect(room.meetingUrl).toBeNull();
      expect(room.members[0].leftAt).not.toBeNull();
      const { body: sessions } = await http()
        .get(`/academic/classes/${w.classId}/sessions${fam(w.an)}`)
        .set(who)
        .expect(200);
      const ids = sessions.map((s: { sessionId: string }) => s.sessionId);
      expect(ids).toContain(w.sessionId);
      expect(ids).not.toContain(soon);
      // Not even the Session that was running when An left.
      for (const s of sessions) expect(s.meetingUrl).toBeNull();
      const { body: materials } = await http()
        .get(`/academic/classes/${w.classId}/materials${fam(w.an)}`)
        .set(who)
        .expect(200);
      expect(materials.map((m: { title: string }) => m.title)).toEqual(['Tài liệu cũ']);
      const { body: work } = await http()
        .get(`/academic/classes/${w.classId}/assignments${fam(w.an)}`)
        .set(who)
        .expect(200);
      expect(work.map((a: { id: string }) => a.id)).toEqual([old.id]);
      await http()
        .get(`/academic/assignments/${old.id}${fam(w.an)}`)
        .set(who)
        .expect(200);
      await http()
        .get(`/academic/assignments/${fresh.id}${fam(w.an)}`)
        .set(who)
        .expect(404);
      await http()
        .get(`/academic/files/${oldFile}${fam(w.an)}`)
        .set(who)
        .expect(200);
      await http()
        .get(`/academic/files/${newFile}${fam(w.an)}`)
        .set(who)
        .expect(404);
    }
    // Bình, still in the Class, sees everything new and the link of the coming Session.
    const { body: binh } = await http()
      .get(`/academic/classes/${w.classId}/sessions${fam(w.binh)}`)
      .set(w.binh.user)
      .expect(200);
    expect(binh.find((s: { sessionId: string }) => s.sessionId === soon).meetingUrl).toBe(
      'https://meet.google.com/abc-defg-hij',
    );
    await http()
      .get(`/academic/files/${newFile}${fam(w.binh)}`)
      .set(w.binh.user)
      .expect(200);
  });

  it('on time is decided by the first hand-in: a redo after the due time is LATE but stays on time', async () => {
    const w = world();
    const a = await assignment(w);
    const submit = () =>
      http()
        .put(`/academic/assignments/${a.id}/submission`)
        .set(w.an.user)
        .send({ studentId: w.an.id, text: 'Bài làm của An' });
    const first = (await submit().expect(200)).body;
    expect(first).toMatchObject({ status: 'SUBMITTED', onTime: true });
    await http()
      .post(`/academic/submissions/${first.id}/grade`)
      .set(w.tutor)
      .send({ action: 'RETURN', comment: 'Làm lại bài 3' })
      .expect(200);
    await env.db.query(`UPDATE assignments SET due_at = now() - interval '1 hour' WHERE id = $1`, [
      a.id,
    ]);
    // docs/01 §4: the on-time rate counts the first hand-in; the redo itself is late.
    expect((await submit().expect(200)).body).toMatchObject({
      status: 'LATE',
      onTime: true,
      attempts: 2,
    });
  });

  it('progress: attendance rate, on-time rate and scores out of 10, for the month', async () => {
    const w = world();
    const due = await assignment(w, {
      dueAt: new Date(Date.now() - 30 * 60_000).toISOString(),
      allowLate: true,
      maxScore: 20,
    });
    const future = await assignment(w);
    // An handed in before the due time (in the database: the API would now say LATE).
    const { body: sub } = await http()
      .put(`/academic/assignments/${future.id}/submission`)
      .set(w.an.user)
      .send({ studentId: w.an.id, text: 'Sớm' })
      .expect(200);
    const late = await http()
      .put(`/academic/assignments/${due.id}/submission`)
      .set(w.an.user)
      .send({ studentId: w.an.id, text: 'Muộn' })
      .expect(200);
    await http()
      .post(`/academic/submissions/${late.body.id}/grade`)
      .set(w.tutor)
      .send({ action: 'GRADE', score: 15 })
      .expect(200);
    expect(sub.status).toBe('SUBMITTED');

    const month = new Date(Date.now() + 7 * HOUR).toISOString().slice(0, 7);
    const { body } = await http()
      .get(`/academic/students/${w.an.id}/progress?month=${month}&classId=${w.classId}`)
      .set(w.an.parent)
      .expect(200);
    const [c] = body.classes;
    expect(c.attendance).toMatchObject({ attended: 1, total: 1, rate: 1 });
    // Due this month and already due: only the late one, handed in late.
    expect(c.assignments).toMatchObject({ due: 1, onTime: 0, submitted: 1, onTimeRate: 0 });
    expect(c.scores).toEqual([expect.objectContaining({ score: 15, maxScore: 20, outOfTen: 7.5 })]);
    expect(body.summary).toMatchObject({ attendanceRate: 1, onTimeRate: 0, averageScore: 7.5 });
    const binh = await http()
      .get(`/academic/students/${w.binh.id}/progress?month=${month}`)
      .set(w.tutor)
      .expect(200);
    expect(binh.body.classes[0].attendance).toMatchObject({ attended: 0, total: 1, rate: 0 });
  });

  it('docs/08 §5.2: the first summary of a Session publishes SessionNotesRecorded, once', async () => {
    const w = world();
    await http().get(`/academic/classes/${w.classId}`).set(w.tutor).expect(200);
    const mine = async () =>
      (await outbox('SessionNotesRecorded')).filter(
        (d: { sessionId: string }) => d.sessionId === w.sessionId,
      );
    const note = (body: object) =>
      http().put(`/academic/sessions/${w.sessionId}/note`).set(w.tutor).send(body).expect(200);
    await note({ topic: 'Hàm số' }); // a plan before the Session is not a summary
    expect(await mine()).toEqual([]);
    await note({ topic: 'Hàm số', summary: 'Đã học xong đồ thị' });
    await note({ topic: 'Hàm số', summary: 'Đã học xong đồ thị, còn bài 4' });
    expect(await mine()).toEqual([{ sessionId: w.sessionId, classId: w.classId }]);
  });
});
