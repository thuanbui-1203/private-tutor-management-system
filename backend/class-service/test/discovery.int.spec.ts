/**
 * Discovery (docs/08 §4.1, P3) against a throwaway database and a fake student-service: the
 * catalog of open Classes and its filters, favourites, and a minor's proposal to their Parents
 * that the primary Parent approves (a LearningRequest SUBMITTED) or declines with a reason.
 *   docker compose up -d postgres && pnpm --filter @tms/class-service test:int
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createEvent, type EventData } from '@tms/contracts';
import { CatalogService } from '../src/classes/catalog.service';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, creator, type TestDb } from './support';

const DAY = 86_400_000;
const VN = 7 * 3_600_000;

/** The next instant (after tomorrow) that falls on ISO `weekday` at `hhmm` Vietnam time. */
function nextVn(weekday: number, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  for (let i = 2; i < 10; i++) {
    const local = new Date(Date.now() + VN + i * DAY);
    if ((local.getUTCDay() || 7) !== weekday) continue;
    local.setUTCHours(h, m, 0, 0);
    return new Date(local.getTime() - VN);
  }
  throw new Error('unreachable');
}

describe('Class: catalog, favourites and proposals to Parents (docs/08 P3)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fakeStudents: Server;
  /** studentId → what student-service says about them. */
  const known = new Map<string, { minor: boolean; guardianRequired: boolean }>();
  /** `${studentId}:${userId}` → relation. */
  const relations = new Map<string, string>();
  const verifiedTutor = as('TUTOR');
  const otherTutor = as('TUTOR');
  const unverifiedTutor = as('TUTOR');

  beforeAll(async () => {
    env = await createTestDb('class_disc_it');
    fakeStudents = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const [, , , id, sub] = url.pathname.split('/');
      const json = (status: number, body: unknown = {}) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      const s = known.get(id);
      if (!s) return json(404);
      if (sub === 'access') {
        const userId = url.searchParams.get('userId')!;
        return json(200, {
          studentId: id,
          userId,
          relation: relations.get(`${id}:${userId}`) ?? null,
        });
      }
      json(200, {
        id,
        fullName: 'Trần Minh An',
        status: 'ACTIVE',
        payerContact: { name: 'Lan', phone: '0901234567' },
        ...s,
      });
    });
    await new Promise<void>((r) => fakeStudents.listen(0, '127.0.0.1', r));
    process.env.STUDENT_SERVICE_URL = `http://127.0.0.1:${(fakeStudents.address() as AddressInfo).port}`;
    const { AppModule } = await import('../src/app.module');
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.init();
    for (const t of [verifiedTutor, otherTutor]) await standing(t['x-user-id'], 'VERIFIED');
    await standing(unverifiedTutor['x-user-id'], 'SUBMITTED');
  });

  afterAll(async () => {
    await app?.close();
    await new Promise((r) => fakeStudents?.close(r));
    await env?.close();
  });

  const http = () => request(app.getHttpServer());
  const prisma = () => app.get(PrismaService);
  async function standing(tutorId: string, to: 'VERIFIED' | 'SUBMITTED') {
    const event = createEvent(
      'TutorStatusChanged',
      { tutorId, from: to === 'VERIFIED' ? 'SUBMITTED' : 'DRAFT', to },
      { correlationId: randomUUID() },
    );
    const service = app.get(EnrollmentsService);
    await prisma().$transaction((tx) => service.onTutorStatus(event as never, tx as never));
  }
  async function sessionChanged(data: EventData<'SessionChanged'>, occurredAt = new Date()) {
    const event = createEvent('SessionChanged', data, { correlationId: randomUUID(), occurredAt });
    const catalog = app.get(CatalogService);
    await prisma().$transaction((tx) => catalog.onSessionChanged(event as never, tx as never));
  }
  /** A Session of the Class every `weekday` at `start`–`end` (one, next week). */
  async function weekly(
    classId: string,
    tutorId: string,
    weekday: number,
    start: string,
    end: string,
  ) {
    const startAt = nextVn(weekday, start);
    const [eh, em] = end.split(':').map(Number);
    const [sh, sm] = start.split(':').map(Number);
    const endAt = new Date(startAt.getTime() + ((eh - sh) * 60 + (em - sm)) * 60_000);
    const sessionId = randomUUID();
    await sessionChanged({
      sessionId,
      classId,
      tutorId,
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
      status: 'SCHEDULED',
      presentStudentIds: [],
    });
    return { sessionId, startAt, endAt };
  }
  const newClass = async (owner: Record<string, string>, body: object) =>
    (
      await http()
        .post('/classes')
        .set(creator(owner).headers)
        .send({
          ...creator(owner).body,
          name: 'Lớp',
          subject: 'Toán',
          type: 'GROUP',
          maxStudents: 4,
          feeType: 'PER_SESSION',
          feeAmount: 200_000,
          ...body,
        })
        .expect(201)
    ).body as { id: string };
  const catalog = (query: Record<string, string | number> = {}, who = as('STUDENT')) =>
    http().get('/classes/catalog').query(query).set(who);
  const ids = (res: { body: { items: { id: string }[] } }) =>
    res.body.items.map((c) => c.id).sort();

  let math9: string;
  let english: string;
  let fullOne: string;
  let unverified: string;
  let closed: string;

  it('lists OPEN Classes of VERIFIED Tutors with a free seat, with their weekly times', async () => {
    math9 = (
      await newClass(verifiedTutor, {
        name: 'Toán 9 nâng cao',
        gradeFrom: 9,
        gradeTo: 9,
        mode: 'OFFLINE',
        provinceCode: 79,
        wardCode: 26740,
        description: 'Ôn thi vào 10',
      })
    ).id;
    english = (
      await newClass(otherTutor, {
        name: 'Tiếng Anh giao tiếp',
        subject: 'Tiếng Anh',
        gradeFrom: 6,
        gradeTo: 12,
        mode: 'ONLINE',
        feeType: 'MONTHLY',
        feeAmount: 1_200_000,
      })
    ).id;
    fullOne = (
      await newClass(verifiedTutor, { name: 'Kèm 1-1', type: 'ONE_ON_ONE', maxStudents: undefined })
    ).id;
    await env.db.query(
      `INSERT INTO enrollments (id, class_id, student_id, student_name, status, updated_at)
       VALUES ($1, $2, $3, 'Học sinh', 'ACTIVE', now())`,
      [randomUUID(), fullOne, randomUUID()],
    );
    unverified = (await newClass(unverifiedTutor, { name: 'Toán chưa duyệt' })).id;
    closed = (await newClass(verifiedTutor, { name: 'Toán đã đóng' })).id;
    await http().post(`/classes/${closed}/close`).set(verifiedTutor).expect(200);

    await weekly(math9, verifiedTutor['x-user-id'], 3, '18:00', '19:30');
    await weekly(english, otherTutor['x-user-id'], 6, '09:00', '10:30');
    // A cancelled Session is not a time the Class meets.
    const gone = await weekly(english, otherTutor['x-user-id'], 2, '20:00', '21:00');
    await sessionChanged({
      sessionId: gone.sessionId,
      classId: english,
      tutorId: otherTutor['x-user-id'],
      startAt: gone.startAt.toISOString(),
      endAt: gone.endAt.toISOString(),
      status: 'CANCELLED',
      presentStudentIds: [],
    });

    const all = await catalog().expect(200);
    expect(ids(all)).toEqual([english, math9].sort());
    const item = all.body.items.find((c: { id: string }) => c.id === math9);
    expect(item).toMatchObject({
      name: 'Toán 9 nâng cao',
      tutorId: verifiedTutor['x-user-id'],
      gradeFrom: 9,
      gradeTo: 9,
      mode: 'OFFLINE',
      provinceCode: 79,
      wardCode: 26740,
      feeType: 'PER_SESSION',
      feeAmount: 200_000,
      seatsLeft: 4,
      available: true,
      weeklySlots: [{ weekday: 3, startTime: '18:00', endTime: '19:30' }],
    });
    expect(all.body.items.find((c: { id: string }) => c.id === english).weeklySlots).toEqual([
      { weekday: 6, startTime: '09:00', endTime: '10:30' },
    ]);
    // Families only: nothing about the Tutor but their id, no fee history, no enrollments.
    expect(Object.keys(item)).not.toEqual(expect.arrayContaining(['chargeAbsent']));
    // Anyone signed in may look, and a guest too (docs/10: public search); a half identity no.
    for (const role of ['PARENT', 'TUTOR', 'STAFF', 'ADMIN'])
      await catalog({}, as(role)).expect(200);
    expect(ids(await http().get('/classes/catalog').expect(200))).toEqual([english, math9].sort());
    await http().get('/classes/catalog').set('x-user-role', 'PARENT').expect(401);
  });

  it('filters by subject, grade, place, online / offline, weekday and time, and listed fee', async () => {
    expect(ids(await catalog({ subject: 'toán' }).expect(200))).toEqual([math9]);
    expect(ids(await catalog({ subject: 'anh' }).expect(200))).toEqual([english]);
    expect(ids(await catalog({ grade: 9 }).expect(200))).toEqual([english, math9].sort());
    expect(ids(await catalog({ grade: 11 }).expect(200))).toEqual([english]);
    expect(ids(await catalog({ grade: 3 }).expect(200))).toEqual([]);
    expect(ids(await catalog({ mode: 'ONLINE' }).expect(200))).toEqual([english]);
    expect(ids(await catalog({ mode: 'OFFLINE' }).expect(200))).toEqual([math9]);
    expect(ids(await catalog({ provinceCode: 79 }).expect(200))).toEqual([math9]);
    expect(ids(await catalog({ provinceCode: 1 }).expect(200))).toEqual([]);
    expect(ids(await catalog({ provinceCode: 79, wardCode: 26740 }).expect(200))).toEqual([math9]);
    expect(ids(await catalog({ weekday: 3 }).expect(200))).toEqual([math9]);
    expect(ids(await catalog({ weekday: 2 }).expect(200))).toEqual([]); // only a cancelled one
    expect(ids(await catalog({ weekday: 3, from: '17:00', to: '20:00' }).expect(200))).toEqual([
      math9,
    ]);
    expect(ids(await catalog({ weekday: 3, from: '18:30' }).expect(200))).toEqual([]);
    expect(ids(await catalog({ to: '11:00' }).expect(200))).toEqual([english]);
    expect(ids(await catalog({ feeMax: 300_000 }).expect(200))).toEqual([math9]);
    expect(ids(await catalog({ feeType: 'MONTHLY' }).expect(200))).toEqual([english]);
    expect(ids(await catalog({ tutorId: otherTutor['x-user-id'] }).expect(200))).toEqual([english]);
    expect(ids(await catalog({ tutorId: unverifiedTutor['x-user-id'] }).expect(200))).toEqual([]);
    await catalog({ grade: 13 }).expect(400);
    await catalog({ weekday: 3, from: '20:00', to: '18:00' }).expect(400);
  });

  it('pages: page + pageSize (default 20, max 50) with the total; every filter before paging (docs/08 P8)', async () => {
    // 55 open Classes of their own subject, 3 full ones in between; the weekday / time filter
    // matches only every fifth, so its matches spread over what would be several pages.
    const pager = as('TUTOR');
    await standing(pager['x-user-id'], 'VERIFIED');
    const subject = `Vật lý ${randomUUID().slice(0, 6)}`;
    const made: string[] = [];
    for (let i = 0; i < 58; i++) {
      const name = `Lý ${String(i).padStart(2, '0')}`;
      const { id } = await newClass(pager, {
        subject,
        name,
        type: 'ONE_ON_ONE',
        maxStudents: undefined,
      });
      if (i % 20 === 7) {
        // Full: never listed, never counted, whatever page.
        await env.db.query(
          `INSERT INTO enrollments (id, class_id, student_id, student_name, status, updated_at)
           VALUES ($1, $2, $3, 'Học sinh', 'ACTIVE', now())`,
          [randomUUID(), id, randomUUID()],
        );
        continue;
      }
      made.push(id);
      if (made.length % 5 === 0) await weekly(id, pager['x-user-id'], 4, '19:00', '20:30');
      else await weekly(id, pager['x-user-id'], 4, '07:00', '08:30');
    }
    expect(made).toHaveLength(55);
    const page = (query: Record<string, string | number>) =>
      catalog({ subject, ...query }).expect(200);

    const first = await page({});
    expect(first.body).toMatchObject({ total: 55, page: 1, pageSize: 20 });
    expect(first.body.items).toHaveLength(20);
    const seen: string[] = [];
    for (let p = 1; p <= 2; p++) {
      const { body } = await page({ page: p, pageSize: 50 });
      expect(body).toMatchObject({ total: 55, page: p, pageSize: 50 });
      seen.push(...body.items.map((c: { id: string }) => c.id));
    }
    expect(seen).toHaveLength(55);
    expect([...seen].sort()).toEqual([...made].sort());
    // Ordered by subject then name, the same order on every page.
    expect(seen).toEqual(made);
    expect((await page({ page: 3, pageSize: 50 })).body.items).toEqual([]);
    await catalog({ pageSize: 51 }).expect(400);
    await catalog({ page: 0 }).expect(400);

    // 11 evening Classes (every fifth): pages of 5 hold them all, the last one on page 3.
    const evening = made.filter((_, i) => (i + 1) % 5 === 0);
    expect(evening).toHaveLength(11);
    const found: string[] = [];
    for (let p = 1; p <= 3; p++) {
      const { body } = await page({ weekday: 4, from: '18:00', page: p, pageSize: 5 });
      expect(body.total).toBe(11);
      found.push(...body.items.map((c: { id: string }) => c.id));
    }
    expect(found).toEqual(evening);
    // Another filter on page 2: the grade matches none of them.
    expect((await page({ grade: 9, page: 2 })).body).toMatchObject({ total: 0, items: [] });
  });

  it('an older SessionChanged arriving late never overwrites a newer one', async () => {
    const s = await weekly(math9, verifiedTutor['x-user-id'], 5, '17:00', '18:00');
    const data = {
      sessionId: s.sessionId,
      classId: math9,
      tutorId: verifiedTutor['x-user-id'],
      startAt: s.startAt.toISOString(),
      endAt: s.endAt.toISOString(),
      presentStudentIds: [],
    };
    await sessionChanged({ ...data, status: 'CANCELLED' }, new Date(Date.now() + 60_000));
    await sessionChanged({ ...data, status: 'SCHEDULED' }, new Date(Date.now() - 60_000));
    expect(ids(await catalog({ weekday: 5 }).expect(200))).toEqual([]);
  });

  it('checks the catalog fields of a Class', async () => {
    const bad = (body: object) =>
      http()
        .post('/classes')
        .set(verifiedTutor)
        .send({
          name: 'X',
          subject: 'Toán',
          type: 'GROUP',
          maxStudents: 4,
          feeType: 'PER_SESSION',
          feeAmount: 1,
          ...body,
        });
    await bad({ gradeFrom: 10, gradeTo: 6 }).expect(400);
    await bad({ gradeFrom: 6 }).expect(400);
    await bad({ mode: 'ONLINE', provinceCode: 79 }).expect(400);
    await bad({ mode: 'OFFLINE', wardCode: 26740 }).expect(400);
    const updated = await http()
      .patch(`/classes/${math9}`)
      .set(as('STAFF'))
      .send({ gradeFrom: 8 })
      .expect(200);
    expect(updated.body).toMatchObject({ gradeFrom: 8, gradeTo: 9 });
    await http().patch(`/classes/${math9}`).set(as('STAFF')).send({ mode: 'ONLINE' }).expect(422);
  });

  it('favourites: per account, only what families can find, closed ones marked unavailable', async () => {
    const parent = as('PARENT');
    await http().put(`/favourites/classes/${math9}`).set(parent).expect(200);
    await http().put(`/favourites/classes/${math9}`).set(parent).expect(200); // idempotent
    await http().put(`/favourites/tutors/${otherTutor['x-user-id']}`).set(parent).expect(200);
    await http().put(`/favourites/classes/${unverified}`).set(parent).expect(404);
    await http().put(`/favourites/classes/${closed}`).set(parent).expect(404);
    await http().put(`/favourites/tutors/${unverifiedTutor['x-user-id']}`).set(parent).expect(404);
    await http().put(`/favourites/teachers/${math9}`).set(parent).expect(400);
    await http().put(`/favourites/classes/${math9}`).set(as('TUTOR')).expect(403);

    const mine = await http().get('/favourites').set(parent).expect(200);
    expect(mine.body.classes.map((c: { id: string }) => c.id)).toEqual([math9]);
    expect(mine.body.tutorIds).toEqual([otherTutor['x-user-id']]);
    expect((await http().get('/favourites').set(as('STUDENT')).expect(200)).body).toEqual({
      classes: [],
      tutorIds: [],
    });

    // A favourite Class that closes stays in the list, no longer available.
    const soon = (await newClass(verifiedTutor, { name: 'Sắp đóng' })).id;
    await http().put(`/favourites/classes/${soon}`).set(parent).expect(200);
    await http().post(`/classes/${soon}/close`).set(verifiedTutor).expect(200);
    const after = await http().get('/favourites').set(parent).expect(200);
    expect(after.body.classes.find((c: { id: string }) => c.id === soon)).toMatchObject({
      available: false,
    });
    const removed = await http().delete(`/favourites/classes/${soon}`).set(parent).expect(200);
    expect(removed.body.classes.map((c: { id: string }) => c.id)).toEqual([math9]);
  });

  describe('a proposal to the Parents', () => {
    const student = as('STUDENT');
    const primary = as('PARENT');
    const secondary = as('PARENT');
    const studentId = randomUUID();
    beforeAll(() => {
      known.set(studentId, { minor: true, guardianRequired: false });
      relations.set(`${studentId}:${student['x-user-id']}`, 'self');
      relations.set(`${studentId}:${primary['x-user-id']}`, 'primary-parent');
      relations.set(`${studentId}:${secondary['x-user-id']}`, 'secondary-parent');
    });
    const propose = (body: object, who = student) =>
      http()
        .post('/proposals')
        .set(who)
        .send({ studentId, ...body });
    const list = (who: Record<string, string>) =>
      http().get('/proposals').query({ studentId }).set(who);

    it('a minor proposes; the primary Parent approves and a LearningRequest is SUBMITTED', async () => {
      const made = await propose({ classId: math9, message: 'Con muốn học lớp này' }).expect(201);
      expect(made.body).toMatchObject({ status: 'PENDING', classId: math9, tutorId: null });
      await propose({ classId: math9 }).expect(409); // already waiting
      // Both Parents see it; only the primary one decides.
      expect((await list(secondary).expect(200)).body).toMatchObject({
        canDecide: false,
        items: [{ id: made.body.id }],
      });
      expect((await list(primary).expect(200)).body.canDecide).toBe(true);
      expect((await list(student).expect(200)).body.items).toHaveLength(1);
      await list(as('PARENT')).expect(404); // someone else's child
      await http().post(`/proposals/${made.body.id}/approve`).set(secondary).expect(403);
      await http().post(`/proposals/${made.body.id}/approve`).set(as('PARENT')).expect(404);
      await http().post(`/proposals/${made.body.id}/approve`).set(student).expect(403); // role

      const approved = await http()
        .post(`/proposals/${made.body.id}/approve`)
        .set(primary)
        .expect(200);
      expect(approved.body.proposal).toMatchObject({ status: 'APPROVED' });
      expect(approved.body.learningRequest).toMatchObject({
        studentId,
        classId: math9,
        tutorId: null,
        status: 'SUBMITTED',
        note: 'Con muốn học lớp này',
        proposalId: made.body.id,
      });
      await http().post(`/proposals/${made.body.id}/approve`).set(primary).expect(409);
      const row = (
        await env.db.query('SELECT * FROM learning_requests WHERE proposal_id = $1', [made.body.id])
      ).rows[0];
      expect(row).toMatchObject({ status: 'SUBMITTED', created_by: primary['x-user-id'] });

      // The family and the centre see the request.
      const requests = await http()
        .get('/learning-requests')
        .query({ studentId })
        .set(student)
        .expect(200);
      expect(requests.body.map((r: { id: string }) => r.id)).toEqual([row.id]);
      const staffView = await http().get('/learning-requests').set(as('STAFF')).expect(200);
      expect(staffView.body.map((r: { id: string }) => r.id)).toContain(row.id);
      await http().get('/learning-requests').query({ studentId }).set(as('PARENT')).expect(404);
      // A Tutor sees only the requests they were proposed for (docs/08 §4.2, P4).
      expect((await http().get('/learning-requests').set(as('TUTOR')).expect(200)).body).toEqual(
        [],
      );

      // Change records for both.
      const audit = await env.db.query(
        `SELECT action FROM audit_log WHERE entity_id IN ($1, $2) ORDER BY occurred_at`,
        [made.body.id, row.id],
      );
      expect(audit.rows.map((r) => r.action)).toEqual([
        'proposal.create',
        'proposal.approve',
        'learning-request.create',
      ]);
    });

    it('declining needs a reason and creates no request', async () => {
      const made = await propose({ tutorId: otherTutor['x-user-id'] }).expect(201);
      await http().post(`/proposals/${made.body.id}/decline`).set(primary).send({}).expect(400);
      const declined = await http()
        .post(`/proposals/${made.body.id}/decline`)
        .set(primary)
        .send({ reason: 'Lịch học thêm đã kín' })
        .expect(200);
      expect(declined.body).toMatchObject({
        status: 'DECLINED',
        declineReason: 'Lịch học thêm đã kín',
        learningRequestId: null,
      });
      expect(
        (
          await env.db.query('SELECT 1 FROM learning_requests WHERE proposal_id = $1', [
            made.body.id,
          ])
        ).rowCount,
      ).toBe(0);
    });

    it('only a minor with a primary Parent proposes, only listed Classes and VERIFIED Tutors', async () => {
      await propose({ classId: unverified }).expect(404);
      await propose({ tutorId: unverifiedTutor['x-user-id'] }).expect(404);
      await propose({ classId: math9, tutorId: otherTutor['x-user-id'] }).expect(400);
      await propose({}).expect(400);
      await propose({ classId: math9 }, as('STUDENT')).expect(404); // not their record
      await propose({ classId: math9 }, primary).expect(403); // Parents decide, not propose

      const adult = randomUUID();
      const adultUser = as('STUDENT');
      known.set(adult, { minor: false, guardianRequired: false });
      relations.set(`${adult}:${adultUser['x-user-id']}`, 'self');
      const grown = await http()
        .post('/proposals')
        .set(adultUser)
        .send({ studentId: adult, classId: english })
        .expect(422);
      expect(grown.body.code).toBe('NOT_A_MINOR');

      const alone = randomUUID();
      const aloneUser = as('STUDENT');
      known.set(alone, { minor: true, guardianRequired: true });
      relations.set(`${alone}:${aloneUser['x-user-id']}`, 'self');
      const noParent = await http()
        .post('/proposals')
        .set(aloneUser)
        .send({ studentId: alone, classId: english })
        .expect(422);
      expect(noParent.body.code).toBe('GUARDIAN_REQUIRED');
    });

    it('approving a proposal whose Class left the catalog: 422 CLASS_NOT_LISTED (Q10a)', async () => {
      const closing = (await newClass(verifiedTutor, { name: 'Đóng trước khi duyệt' })).id;
      const made = await propose({ classId: closing }).expect(201);
      await http().post(`/classes/${closing}/close`).set(verifiedTutor).expect(200);
      const refused = await http()
        .post(`/proposals/${made.body.id}/approve`)
        .set(primary)
        .expect(422);
      expect(refused.body.code).toBe('CLASS_NOT_LISTED');
      // Still waiting: the Parent can decline it with a reason.
      expect(
        (await env.db.query('SELECT status FROM parent_proposals WHERE id = $1', [made.body.id]))
          .rows[0].status,
      ).toBe('PENDING');
      expect(
        (
          await env.db.query('SELECT 1 FROM learning_requests WHERE proposal_id = $1', [
            made.body.id,
          ])
        ).rowCount,
      ).toBe(0);
    });
  });
});
