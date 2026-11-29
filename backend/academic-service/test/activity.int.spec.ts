/**
 * TimGiaSu read models (docs/10) against a throwaway database, the Realtime Database emulator and
 * a fake class- / student-service: the Student's activity timeline (read / unread per account,
 * cursor paging, a filter by Class), the in-app badge, the calendar, the grades page and the
 * Tutor's home.
 *   docker compose up -d postgres && pnpm emulators   # in another terminal
 *   pnpm --filter @tms/academic-service test:int
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createEvent, type EventData, type EventType } from '@tms/contracts';
import { configureApp } from '../src/app.setup';
import { CopiesService } from '../src/access/copies.service';
import { ActivityService } from '../src/activity/activity.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, type TestDb } from './support';

const RTDB = process.env.TEST_RTDB ?? '127.0.0.1:9002';
const NS = `academic-act-${randomUUID().slice(0, 8)}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const VN = 7 * HOUR;

/** `${studentId}:${userId}` → relation, as student-service would answer. */
const relations = new Map<string, string>();
/** studentId → classIds, as class-service would answer. */
const classesOf = new Map<string, string[]>();
const vnDate = (d: Date) => new Date(d.getTime() + VN).toISOString().slice(0, 10);

describe('academic-service: timeline, badge, calendar, grades, Tutor home (docs/10)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fake: Server;
  const old = { classId: randomUUID(), studentId: randomUUID(), materialId: randomUUID() };

  beforeAll(async () => {
    env = await createTestDb('academic_act_it', {
      // Before the timeline existed: a material of a Class the Student is in.
      '20261130100000_activity': async (db) => {
        await db.query(
          `INSERT INTO academic_classes (class_id, tutor_id, kind, open, synced_at, changed_at)
           VALUES ($1, $2, 'REGULAR', true, now(), now())`,
          [old.classId, randomUUID()],
        );
        await db.query(
          `INSERT INTO class_members (class_id, student_id, student_name, joined_at, changed_at)
           VALUES ($1, $2, 'Cũ', '2026-01-01', now())`,
          [old.classId, old.studentId],
        );
        await db.query(
          `INSERT INTO materials (id, class_id, title, kind, url, created_by)
           VALUES ($1, $2, 'Đề cương cũ', 'LINK', 'https://example.com/de', $3)`,
          [old.materialId, old.classId, randomUUID()],
        );
      },
    });
    fake = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const [, , kind, id, what] = url.pathname.split('/');
      let body: unknown = null;
      if (kind === 'students' && what === 'classes')
        body = { studentId: id, classIds: classesOf.get(id) ?? [] };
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
  async function deliver<T extends EventType>(
    type: T,
    data: EventData<T>,
    handler: (e: never, tx: never) => Promise<void>,
    occurredAt = new Date(),
  ) {
    const event = createEvent(type, data, { correlationId: randomUUID(), occurredAt });
    await app.get(PrismaService).$transaction((tx) => handler(event as never, tx as never));
  }
  const copies = () => app.get(CopiesService);
  const activity = () => app.get(ActivityService);

  /** A Class born from events (complete copy), with An and Bình, and one Session `start`. */
  async function world(start = new Date(Date.now() - 2 * HOUR)) {
    const tutor = as('TUTOR');
    const classId = randomUUID();
    const an = { id: randomUUID(), user: as('STUDENT'), parent: as('PARENT') };
    const binh = { id: randomUUID(), user: as('STUDENT'), parent: as('PARENT') };
    await deliver(
      'ClassCreated',
      {
        classId,
        tutorId: tutor['x-user-id'],
        feeType: 'PER_SESSION',
        feeAmount: 200_000,
        chargeAbsent: true,
        effectiveFrom: '2026-11',
      },
      (e, tx) => copies().onClass(e, tx, true),
    );
    for (const [s, name] of [
      [an, 'An'],
      [binh, 'Bình'],
    ] as const) {
      relations.set(`${s.id}:${s.user['x-user-id']}`, 'self');
      relations.set(`${s.id}:${s.parent['x-user-id']}`, 'primary-parent');
      classesOf.set(s.id, [...(classesOf.get(s.id) ?? []), classId]);
      await deliver(
        'StudentEnrolled',
        {
          enrollmentId: randomUUID(),
          classId,
          studentId: s.id,
          studentName: name,
          feeType: 'PER_SESSION',
          status: 'ACTIVE',
          joinedAt: vnDate(new Date(Date.now() - 30 * DAY)),
        },
        (e, tx) => copies().onEnrolled(e, tx),
      );
    }
    const sessionId = randomUUID();
    await deliver(
      'SessionChanged',
      {
        sessionId,
        classId,
        tutorId: tutor['x-user-id'],
        startAt: start.toISOString(),
        endAt: new Date(start.getTime() + HOUR).toISOString(),
        status: 'SCHEDULED',
        presentStudentIds: [],
      },
      (e, tx) => copies().onSessionChanged(e, tx),
    );
    return { tutor, classId, an, binh, sessionId, start };
  }
  type World = Awaited<ReturnType<typeof world>>;
  const attendance = (w: World, studentId: string, status: 'PRESENT' | 'ABSENT') =>
    deliver(
      'AttendanceRecorded',
      { sessionId: w.sessionId, studentId, classId: w.classId, status, date: vnDate(w.start) },
      (e, tx) => copies().onAttendance(e, tx),
    );
  const assignment = async (w: World, over: object = {}) =>
    (
      await http()
        .post(`/academic/classes/${w.classId}/assignments`)
        .set(w.tutor)
        .send({
          title: 'Bài tập chương 2',
          instructions: 'Làm bài 1 đến 5',
          dueAt: new Date(Date.now() + DAY).toISOString(),
          ...over,
        })
        .expect(201)
    ).body as { id: string };
  const hand = async (w: World, assignmentId: string, s: World['an']) =>
    (
      await http()
        .put(`/academic/assignments/${assignmentId}/submission`)
        .set(s.user)
        .send({ studentId: s.id, text: 'Bài làm' })
        .expect(200)
    ).body as { id: string };
  const timeline = (who: Record<string, string>, studentId: string, q: object = {}) =>
    http().get(`/academic/students/${studentId}/activity`).query(q).set(who);

  describe('the activity timeline', () => {
    let w: World;
    let graded: string;

    beforeAll(async () => {
      w = await world();
      await attendance(w, w.an.id, 'PRESENT');
      await attendance(w, w.binh.id, 'ABSENT');
      await http()
        .put(`/academic/sessions/${w.sessionId}/note`)
        .set(w.tutor)
        .send({ topic: 'Phương trình', summary: 'Đã học xong' })
        .expect(200);
      await http()
        .post(`/academic/classes/${w.classId}/materials`)
        .set(w.tutor)
        .send({ title: 'Đề cương', kind: 'LINK', url: 'https://example.com/de-cuong' })
        .expect(201);
      const a = await assignment(w);
      const mine = await hand(w, a.id, w.an);
      await hand(w, a.id, w.binh);
      graded = (
        await http()
          .post(`/academic/submissions/${mine.id}/grade`)
          .set(w.tutor)
          .send({ action: 'GRADE', score: 8, comment: 'Tốt' })
          .expect(200)
      ).body.id;
      const leave = randomUUID();
      const next = new Date(Date.now() + 3 * DAY).toISOString();
      for (const status of ['PENDING_PARENT', 'ACCEPTED'] as const) {
        await deliver(
          'LeaveRequestChanged',
          {
            leaveRequestId: leave,
            sessionId: randomUUID(),
            classId: w.classId,
            studentId: w.an.id,
            status,
            late: false,
            sessionStartAt: next,
            changedAt: new Date().toISOString(),
          },
          (e, tx) => activity().onLeave(e, tx),
        );
      }
      await deliver(
        'SessionConfirmationChanged',
        {
          confirmationId: randomUUID(),
          sessionId: w.sessionId,
          classId: w.classId,
          studentId: w.an.id,
          status: 'PENDING',
          dueAt: new Date(Date.now() + 2 * DAY).toISOString(),
          changedAt: new Date().toISOString(),
        },
        (e, tx) => activity().onConfirmation(e, tx),
      );
    });

    it('merges everything about the Student, newest first, and nothing about classmates', async () => {
      const { body } = await timeline(w.an.parent, w.an.id).expect(200);
      expect(body.items.map((i: { kind: string }) => i.kind).sort()).toEqual(
        [
          'ASSIGNMENT',
          'CONFIRMATION',
          'GRADED',
          'LEAVE',
          'LEAVE',
          'MATERIAL',
          'SESSION_HELD',
          'SESSION_NOTE',
        ].sort(),
      );
      const times = body.items.map((i: { occurredAt: string }) => i.occurredAt);
      expect([...times].sort().reverse()).toEqual(times);
      expect(body.unread).toBe(8);
      const held = body.items.find((i: { kind: string }) => i.kind === 'SESSION_HELD');
      expect(held.data).toMatchObject({ sessionId: w.sessionId, attendance: 'PRESENT' });
      const grade = body.items.find((i: { kind: string }) => i.kind === 'GRADED');
      expect(grade.data).toMatchObject({ submissionId: graded, score: 8, maxScore: 10 });
      // Bình's absence and Bình's work never show on An's timeline.
      const json = JSON.stringify(body);
      expect(json).not.toContain(w.binh.id);
      expect(json).not.toContain('ABSENT');
      // Bình sees her own: no grade yet.
      const binhView = (await timeline(w.binh.user, w.binh.id).expect(200)).body;
      expect(binhView.items.map((i: { kind: string }) => i.kind)).not.toContain('GRADED');
    });

    it('outsiders get 404; a correction updates the item in place', async () => {
      await timeline(as('PARENT'), w.an.id).expect(404);
      await timeline(w.binh.parent, w.an.id).expect(404);
      await timeline(as('TUTOR'), w.an.id).expect(404);
      await timeline(w.tutor, w.an.id).expect(200);
      await deliver(
        'AttendanceCorrected',
        {
          sessionId: w.sessionId,
          studentId: w.an.id,
          classId: w.classId,
          date: vnDate(w.start),
          oldStatus: 'PRESENT',
          newStatus: 'LATE',
        },
        (e, tx) => copies().onAttendance(e, tx),
      );
      const { body } = await timeline(w.an.user, w.an.id).expect(200);
      const held = body.items.filter((i: { kind: string }) => i.kind === 'SESSION_HELD');
      expect(held).toHaveLength(1);
      expect(held[0].data.attendance).toBe('LATE');
    });

    it('pages with a cursor and filters by Class', async () => {
      const first = (await timeline(w.an.user, w.an.id, { limit: 3 }).expect(200)).body;
      expect(first.items).toHaveLength(3);
      const second = (
        await timeline(w.an.user, w.an.id, { limit: 3, cursor: first.nextCursor }).expect(200)
      ).body;
      const third = (
        await timeline(w.an.user, w.an.id, { limit: 3, cursor: second.nextCursor }).expect(200)
      ).body;
      expect(third.nextCursor).toBeNull();
      const ids = [...first.items, ...second.items, ...third.items].map((i) => i.id);
      expect(new Set(ids).size).toBe(8);
      await timeline(w.an.user, w.an.id, { cursor: 'bm9wZQ' }).expect(400);

      // Another Class of An's: its items come only with it.
      const other = await world();
      relations.set(`${w.an.id}:${w.an.user['x-user-id']}`, 'self');
      await deliver(
        'StudentEnrolled',
        {
          enrollmentId: randomUUID(),
          classId: other.classId,
          studentId: w.an.id,
          studentName: 'An',
          feeType: 'PER_SESSION',
          status: 'ACTIVE',
          joinedAt: vnDate(new Date(Date.now() - DAY)),
        },
        (e, tx) => copies().onEnrolled(e, tx),
      );
      classesOf.set(w.an.id, [w.classId, other.classId]);
      await http()
        .post(`/academic/classes/${other.classId}/materials`)
        .set(other.tutor)
        .send({ title: 'Tài liệu lớp khác', kind: 'LINK', url: 'https://example.com/khac' })
        .expect(201);
      const all = (await timeline(w.an.user, w.an.id).expect(200)).body;
      expect(all.items).toHaveLength(9);
      const only = (await timeline(w.an.user, w.an.id, { classId: other.classId }).expect(200))
        .body;
      expect(only.items.map((i: { kind: string }) => i.kind)).toEqual(['MATERIAL']);
      await timeline(w.an.user, w.an.id, { classId: randomUUID() }).expect(404);
    });

    it('read / unread is per account: one item, a Class, or everything', async () => {
      const count = async (who: Record<string, string>, classId?: string) =>
        (
          await http()
            .get(`/academic/students/${w.an.id}/activity/unread-count`)
            .query(classId ? { classId } : {})
            .set(who)
            .expect(200)
        ).body.unread as number;
      const parentBefore = await count(w.an.parent);
      const { body } = await timeline(w.an.user, w.an.id).expect(200);
      const one = body.items[0];
      const read = await http()
        .post(`/academic/activity/${one.id}/read`)
        .query({ studentId: w.an.id })
        .set(w.an.user)
        .expect(200);
      expect(read.body.unread).toBe(body.unread - 1);
      // The Parent's own state is untouched.
      expect(await count(w.an.parent)).toBe(parentBefore);
      // Someone else's item, or for a Student one cannot see: 404.
      const binhItem = (await timeline(w.binh.user, w.binh.id).expect(200)).body.items.find(
        (i: { forClass: boolean }) => !i.forClass,
      );
      await http()
        .post(`/academic/activity/${binhItem.id}/read`)
        .query({ studentId: w.an.id })
        .set(w.an.user)
        .expect(404);
      // Unread only.
      const unread = (await timeline(w.an.user, w.an.id, { unread: 'true' }).expect(200)).body;
      expect(unread.items.every((i: { read: boolean }) => !i.read)).toBe(true);
      expect(unread.items.map((i: { id: string }) => i.id)).not.toContain(one.id);
      // One Class at a time, then everything.
      await http()
        .post(`/academic/students/${w.an.id}/activity/read-all`)
        .query({ classId: w.classId })
        .set(w.an.user)
        .expect(200);
      expect(await count(w.an.user, w.classId)).toBe(0);
      const all = await http()
        .post(`/academic/students/${w.an.id}/activity/read-all`)
        .set(w.an.user)
        .expect(200);
      expect(all.body.unread).toBe(0);
      // Something new afterwards is unread again.
      await assignment(w, { title: 'Bài mới' });
      expect(await count(w.an.user)).toBe(1);

      // The badge: per Student for a family account.
      const badge = await http()
        .get('/academic/notifications/badge')
        .query({ studentIds: w.an.id })
        .set(w.an.user)
        .expect(200);
      expect(badge.body).toEqual({ total: 1, students: [{ studentId: w.an.id, unread: 1 }] });
      await http()
        .get('/academic/notifications/badge')
        .query({ studentIds: w.binh.id })
        .set(w.an.user)
        .expect(404);
    });

    it('a removed material leaves the timeline', async () => {
      const m = await http()
        .post(`/academic/classes/${w.classId}/materials`)
        .set(w.tutor)
        .send({ title: 'Sẽ xóa', kind: 'LINK', url: 'https://example.com/xoa' })
        .expect(201);
      const has = async () =>
        (await timeline(w.an.user, w.an.id, { limit: 50 }).expect(200)).body.items.some(
          (i: { data: { materialId?: string } }) => i.data.materialId === m.body.id,
        );
      expect(await has()).toBe(true);
      await http().delete(`/academic/materials/${m.body.id}`).set(w.tutor).expect(204);
      expect(await has()).toBe(false);
    });

    it('what existed before the timeline is shown, never counted as unread', async () => {
      relations.set(`${old.studentId}:${w.an.parent['x-user-id']}`, 'primary-parent');
      classesOf.set(old.studentId, [old.classId]);
      const { body } = await timeline(w.an.parent, old.studentId).expect(200);
      expect(body.items).toEqual([
        expect.objectContaining({ kind: 'MATERIAL', read: true, forClass: true }),
      ]);
      expect(body.unread).toBe(0);
    });
  });

  it('the calendar: Sessions and due dates, per role', async () => {
    const w = await world();
    const a = await assignment(w, { dueAt: new Date(Date.now() + 2 * DAY).toISOString() });
    await hand(w, a.id, w.an);
    const from = vnDate(new Date(Date.now() - 3 * DAY));
    const to = vnDate(new Date(Date.now() + 5 * DAY));
    const tutor = (
      await http().get('/academic/calendar').query({ from, to }).set(w.tutor).expect(200)
    ).body;
    expect(tutor.events.map((e: { kind: string }) => e.kind)).toEqual(['SESSION', 'DUE']);
    const family = (
      await http()
        .get('/academic/calendar')
        .query({ from, to, studentId: w.an.id })
        .set(w.an.parent)
        .expect(200)
    ).body;
    expect(family.events[1]).toMatchObject({ kind: 'DUE', id: a.id, work: 'SUBMITTED' });
    const binh = (
      await http()
        .get('/academic/calendar')
        .query({ from, to, studentId: w.binh.id })
        .set(w.binh.user)
        .expect(200)
    ).body;
    expect(binh.events[1]).toMatchObject({ kind: 'DUE', work: 'NOT_SUBMITTED' });
    // A stranger sees nothing of it, another Tutor neither.
    expect(
      (await http().get('/academic/calendar').query({ from, to }).set(as('TUTOR')).expect(200)).body
        .events,
    ).toEqual([]);
    await http()
      .get('/academic/calendar')
      .query({ from, to, studentId: w.an.id })
      .set(as('PARENT'))
      .expect(404);
    await http().get('/academic/calendar').query({ from, to }).set(as('PARENT')).expect(400);
    await http().get('/academic/calendar').query({ from, to }).set(as('STAFF')).expect(400);
    await http()
      .get('/academic/calendar')
      .query({ from, to, classId: w.classId })
      .set(as('STAFF'))
      .expect(200);
    await http()
      .get('/academic/calendar')
      .query({ from: '2026-01-01', to: '2026-04-01' })
      .set(w.tutor)
      .expect(400);
  });

  it('grades: per Student with averages; the whole Class for its Tutor', async () => {
    const w = await world();
    const a1 = await assignment(w, { title: 'Bài 1', maxScore: 10 });
    const a2 = await assignment(w, { title: 'Bài 2', maxScore: 20 });
    await assignment(w, { title: 'Bài 3' });
    const grade = async (id: string, score: number) =>
      http()
        .post(`/academic/submissions/${id}/grade`)
        .set(w.tutor)
        .send({ action: 'GRADE', score })
        .expect(200);
    await grade((await hand(w, a1.id, w.an)).id, 8);
    await grade((await hand(w, a2.id, w.an)).id, 18);
    await grade((await hand(w, a1.id, w.binh)).id, 6);
    const mine = (
      await http().get(`/academic/students/${w.an.id}/grades`).set(w.an.user).expect(200)
    ).body;
    expect(mine.classes).toHaveLength(1);
    expect(mine.classes[0].items.map((i: { score10: number | null }) => i.score10)).toEqual([
      8,
      9,
      null,
    ]);
    expect(mine.classes[0].average10).toBe(8.5);
    expect(mine.average10).toBe(8.5);
    await http().get(`/academic/students/${w.an.id}/grades`).set(w.binh.parent).expect(404);
    const sheet = (
      await http().get(`/academic/classes/${w.classId}/grades`).set(w.tutor).expect(200)
    ).body;
    expect(sheet.assignments).toHaveLength(3);
    expect(
      sheet.students.map((s: { studentName: string; average10: number | null }) => [
        s.studentName,
        s.average10,
      ]),
    ).toEqual([
      ['An', 8.5],
      ['Bình', 6],
    ]);
    await http()
      .get(`/academic/classes/${w.classId}/grades`)
      .query({ studentId: w.an.id })
      .set(w.an.user)
      .expect(404);
    await http().get(`/academic/classes/${w.classId}/grades`).set(as('TUTOR')).expect(404);
    await http().get(`/academic/classes/${w.classId}/grades`).set(as('STAFF')).expect(200);
  });

  it("the Tutor's home: today's Sessions, work to grade, leave requests, disputes, classes", async () => {
    // A Session in the middle of today (Vietnam time).
    const now = Date.now();
    const dayStart = Date.parse(`${vnDate(new Date(now))}T00:00:00Z`) - VN;
    const w = await world(new Date(dayStart + Math.floor((now - dayStart) / 2)));
    await http()
      .put(`/academic/classes/${w.classId}/meeting`)
      .set(w.tutor)
      .send({ meetingUrl: 'https://meet.google.com/abc-defg-hij' })
      .expect(200);
    const a = await assignment(w);
    await hand(w, a.id, w.an);
    await deliver(
      'LeaveRequestChanged',
      {
        leaveRequestId: randomUUID(),
        sessionId: randomUUID(),
        classId: w.classId,
        studentId: w.binh.id,
        status: 'ACCEPTED',
        late: true,
        sessionStartAt: new Date(now + DAY).toISOString(),
        changedAt: new Date().toISOString(),
      },
      (e, tx) => activity().onLeave(e, tx),
    );
    const dispute = {
      confirmationId: randomUUID(),
      sessionId: w.sessionId,
      classId: w.classId,
      studentId: w.an.id,
      dueAt: new Date(now + DAY).toISOString(),
    };
    await deliver(
      'SessionConfirmationChanged',
      { ...dispute, status: 'DISPUTED', changedAt: new Date().toISOString() },
      (e, tx) => activity().onConfirmation(e, tx),
    );
    // An older event arriving late does not reopen the copy.
    await deliver(
      'SessionConfirmationChanged',
      { ...dispute, status: 'PENDING', changedAt: new Date(now - HOUR).toISOString() },
      (e, tx) => activity().onConfirmation(e, tx),
    );

    const home = (await http().get('/academic/tutor/home').set(w.tutor).expect(200)).body;
    expect(home.today).toEqual([
      expect.objectContaining({
        sessionId: w.sessionId,
        joinUrl: 'https://meet.google.com/abc-defg-hij',
        attendanceTaken: false,
        notesWritten: false,
        students: 2,
      }),
    ]);
    expect(home.toGrade).toMatchObject({
      count: 1,
      items: [{ studentName: 'An', title: 'Bài tập chương 2' }],
    });
    expect(home.leaveRequests).toMatchObject({
      count: 1,
      items: [{ studentName: 'Bình', late: true }],
    });
    expect(home.disputes).toMatchObject({ count: 1, items: [{ studentName: 'An' }] });
    expect(home.classes).toEqual([
      expect.objectContaining({ classId: w.classId, students: 2, toGrade: 1, hasMeeting: true }),
    ]);
    expect(JSON.stringify(home)).not.toMatch(/reason/i);
    const badge = (await http().get('/academic/notifications/badge').set(w.tutor).expect(200)).body;
    expect(badge).toEqual({ total: 3, toGrade: 1, leaveRequests: 1, disputes: 1 });
    // Another Tutor's home has none of it; families and Staff have no Tutor home.
    const other = (await http().get('/academic/tutor/home').set(as('TUTOR')).expect(200)).body;
    expect(other).toMatchObject({ today: [], classes: [], toGrade: { count: 0 } });
    await http().get('/academic/tutor/home').set(w.an.parent).expect(403);
    await http().get('/academic/tutor/home').set(as('STAFF')).expect(403);
  });
});
