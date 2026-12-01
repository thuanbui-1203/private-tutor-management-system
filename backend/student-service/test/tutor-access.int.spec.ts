/**
 * docs/08 P1: a Student belongs to the centre. Which Tutors see them is derived from enrollments
 * (StudentEnrolled), backfilled from the dropped `students.tutor_id`. Authorization for all five
 * roles. Run: docker compose up -d postgres && pnpm --filter @tms/student-service test:int
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createEvent, type EventData } from '@tms/contracts';
import { PrismaService } from '../src/prisma/prisma.service';
import { StudentsService } from '../src/students/students.service';
import { UserLinker } from '../src/students/user-linker';
import { as, createTestDb, type TestDb } from './support';

const year = new Date().getFullYear();
const ADULT_DOB = `${year - 25}-03-15`;
const MINOR_DOB = `${year - 12}-03-15`;

/** Data written by the service before P1: one Tutor per Student in students.tutor_id. */
const legacy = {
  tutorA: randomUUID(),
  tutorB: randomUUID(),
  an: randomUUID(),
  binh: randomUUID(),
  chi: randomUUID(),
  parentUser: randomUUID(),
};

describe('Student: Tutor access derived from enrollments (docs/08 P1)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fakeClasses: Server;
  /** studentId → the Tutors class-service says teach them now (live Enrollments). */
  const teachingNow = new Map<string, string[]>();
  let classServiceUp = true;
  const admin = as('ADMIN');
  const staff = as('STAFF');

  beforeAll(async () => {
    env = await createTestDb('student_ta_it', {
      before: '20261129000000_tutor_students',
      run: async (db) => {
        const insert = `INSERT INTO students (id, tutor_id, full_name, dob, email, payer, updated_at)
                        VALUES ($1, $2, $3, $4, $5, $6, now())`;
        await db.query(insert, [
          legacy.an,
          legacy.tutorA,
          'Lê An',
          MINOR_DOB,
          null,
          'PRIMARY_PARENT',
        ]);
        await db.query(insert, [
          legacy.binh,
          legacy.tutorA,
          'Lê Bình',
          ADULT_DOB,
          'binh@example.com',
          'SELF',
        ]);
        await db.query(insert, [
          legacy.chi,
          legacy.tutorB,
          'Lê Chi',
          ADULT_DOB,
          'chi@example.com',
          'SELF',
        ]);
        const parentId = randomUUID();
        await db.query(
          `INSERT INTO parents (id, user_id, full_name, phone, created_by, updated_at)
           VALUES ($1, $2, 'Lê Lan', '0901234567', $3, now())`,
          [parentId, legacy.parentUser, legacy.tutorA],
        );
        await db.query(
          'INSERT INTO student_parents (student_id, parent_id, is_primary) VALUES ($1, $2, true)',
          [legacy.an, parentId],
        );
      },
    });
    // A fake class-service: GET /internal/students/{id}/tutors.
    fakeClasses = createServer((req, res) => {
      const id = new URL(req.url!, 'http://x').pathname.split('/')[3];
      if (!classServiceUp) return void res.writeHead(503).end();
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ studentId: id, tutorIds: teachingNow.get(id) ?? [] }));
    });
    await new Promise<void>((r) => fakeClasses.listen(0, '127.0.0.1', r));
    process.env.CLASS_SERVICE_URL = `http://127.0.0.1:${(fakeClasses.address() as AddressInfo).port}`;
    const { AppModule } = await import('../src/app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await new Promise((r) => fakeClasses?.close(r));
    await env?.close();
  });

  const http = () => request(app.getHttpServer());
  const get = (id: string, who: Record<string, string>) => http().get(`/students/${id}`).set(who);
  const listIds = async (who: Record<string, string>) =>
    (await http().get('/students?pageSize=100').set(who).expect(200)).body.items.map(
      (s: { id: string }) => s.id,
    ) as string[];
  const relation = async (id: string, userId: string) =>
    (await http().get(`/internal/students/${id}/access?userId=${userId}`).expect(200)).body
      .relation;
  const payersOf = async (tutorId: string) =>
    (await http().get(`/internal/tutors/${tutorId}/payers`).expect(200)).body.userIds as string[];

  async function enrolled(data: Partial<EventData<'StudentEnrolled'>> & { studentId: string }) {
    const event = createEvent(
      'StudentEnrolled',
      {
        enrollmentId: randomUUID(),
        classId: randomUUID(),
        studentName: 'Học sinh',
        feeType: 'PER_SESSION',
        status: 'ACTIVE',
        joinedAt: '2026-11-29',
        ...data,
      },
      { correlationId: randomUUID() },
    );
    await app
      .get(PrismaService)
      .$transaction((tx) => app.get(StudentsService).onEnrolled(event, tx));
  }

  async function activate(role: 'PARENT' | 'STUDENT', email: string) {
    const userId = randomUUID();
    const event = createEvent(
      'UserRegistered',
      { userId, email, role },
      { correlationId: randomUUID() },
    );
    await app.get(PrismaService).$transaction((tx) => app.get(UserLinker).link(event, tx));
    return as(role, userId);
  }

  async function centreStudent(who = staff) {
    const lan = `lan.${randomUUID().slice(0, 6)}@example.com`;
    const kid = `kid.${randomUUID().slice(0, 6)}@example.com`;
    const { body } = await http()
      .post('/students')
      .set(who)
      .send({
        fullName: 'Trần Minh An',
        dob: MINOR_DOB,
        email: kid,
        invite: false,
        parents: [{ fullName: 'Nguyễn Thị Lan', phone: '0901234567', email: lan, isPrimary: true }],
      })
      .expect(201);
    return { id: body.id as string, lan, kid };
  }

  it('the migration moved every students.tutor_id into tutor_students and dropped the column', async () => {
    const { rows } = await env.db.query(
      'SELECT tutor_id, student_id, source FROM tutor_students WHERE student_id = ANY($1::uuid[])',
      [[legacy.an, legacy.binh, legacy.chi]],
    );
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.source === 'LEGACY')).toBe(true);
    const column = await env.db.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'students' AND column_name = 'tutor_id'`,
    );
    expect(column.rowCount).toBe(0);
  });

  it('after the migration each Tutor sees exactly the Students they saw before', async () => {
    const tutorA = as('TUTOR', legacy.tutorA);
    const tutorB = as('TUTOR', legacy.tutorB);
    expect((await listIds(tutorA)).sort()).toEqual([legacy.an, legacy.binh].sort());
    expect(await listIds(tutorB)).toEqual([legacy.chi]);
    await get(legacy.an, tutorA).expect(200);
    await get(legacy.chi, tutorA).expect(404);
    await get(legacy.an, tutorB).expect(404);
    expect(await relation(legacy.an, legacy.tutorA)).toBe('tutor');
    expect(await relation(legacy.an, legacy.tutorB)).toBeNull();
    expect(await relation(legacy.an, legacy.parentUser)).toBe('primary-parent');
    expect(await payersOf(legacy.tutorA)).toEqual([legacy.parentUser]);
    expect(await payersOf(legacy.tutorB)).toEqual([]);
  });

  it('/access says whether a Tutor added the record (CREATED, LEGACY) or only teaches (ENROLLED)', async () => {
    const added = async (id: string, userId: string) =>
      (await http().get(`/internal/students/${id}/access?userId=${userId}`).expect(200)).body
        .addedRecord;
    expect(await added(legacy.an, legacy.tutorA)).toBe(true); // LEGACY
    const creator = as('TUTOR');
    const s = await centreStudent(creator);
    expect(await added(s.id, creator['x-user-id'])).toBe(true); // CREATED
    const teacher = as('TUTOR');
    await enrolled({ studentId: s.id, tutorId: teacher['x-user-id'] });
    expect(await relation(s.id, teacher['x-user-id'])).toBe('tutor');
    expect(await added(s.id, teacher['x-user-id'])).toBe(false); // ENROLLED only
    expect(await added(s.id, randomUUID())).toBe(false);
  });

  it('ADMIN and STAFF see every Student; a Tutor sees one only once enrolled in their Class', async () => {
    const s = await centreStudent();
    const teacher = as('TUTOR');
    const stranger = as('TUTOR');

    for (const who of [admin, staff]) {
      expect((await get(s.id, who).expect(200)).body.note).toBeDefined();
      expect(await listIds(who)).toContain(s.id);
    }
    // Before any enrollment: no Tutor sees the centre's Student.
    await get(s.id, teacher).expect(404);
    expect(await listIds(teacher)).not.toContain(s.id);
    expect(await relation(s.id, teacher['x-user-id'])).toBeNull();

    await enrolled({ studentId: s.id, tutorId: teacher['x-user-id'] });
    await get(s.id, teacher).expect(200);
    expect(await listIds(teacher)).toEqual([s.id]);
    expect(await relation(s.id, teacher['x-user-id'])).toBe('tutor');
    const payer = await activate('PARENT', s.lan);
    expect(await payersOf(teacher['x-user-id'])).toEqual([payer['x-user-id']]);
    // Details and Parents are the centre's to change (docs/hoc-sinh-phu-huynh.md A1).
    teachingNow.set(s.id, [teacher['x-user-id']]);
    await http().patch(`/students/${s.id}`).set(teacher).send({ grade: 7 }).expect(403);

    // A Tutor who does not teach them never sees them, by any door.
    await get(s.id, stranger).expect(404);
    expect(await listIds(stranger)).toEqual([]);
    expect(await relation(s.id, stranger['x-user-id'])).toBeNull();
    expect(await payersOf(stranger['x-user-id'])).toEqual([]);
    await http().patch(`/students/${s.id}`).set(stranger).send({ grade: 8 }).expect(403);
    await http()
      .post(`/students/${s.id}/status`)
      .set(stranger)
      .send({ status: 'PAUSED' })
      .expect(404);
  });

  it('one Student, several Tutors: each Tutor of one of their Classes sees them', async () => {
    const s = await centreStudent();
    const math = as('TUTOR');
    const english = as('TUTOR');
    await enrolled({ studentId: s.id, tutorId: math['x-user-id'] });
    await enrolled({ studentId: s.id, tutorId: english['x-user-id'] });
    await get(s.id, math).expect(200);
    await get(s.id, english).expect(200);
    // Redelivered or repeated enrollments change nothing (idempotent), and the first reason stays.
    await enrolled({ studentId: s.id, tutorId: math['x-user-id'] });
    const { rows } = await env.db.query(
      'SELECT tutor_id, source FROM tutor_students WHERE student_id = $1 ORDER BY since',
      [s.id],
    );
    expect(rows).toEqual([
      { tutor_id: math['x-user-id'], source: 'ENROLLED' },
      { tutor_id: english['x-user-id'], source: 'ENROLLED' },
    ]);
  });

  it('PARENT and STUDENT see only their own family, as before', async () => {
    const s = await centreStudent();
    const parent = await activate('PARENT', s.lan);
    const self = await activate('STUDENT', s.kid);
    expect((await get(s.id, parent).expect(200)).body.payerContact).toBeDefined();
    expect((await get(s.id, self).expect(200)).body.note).toBeUndefined();
    await get(s.id, as('PARENT')).expect(404);
    await get(s.id, as('STUDENT')).expect(404);
    await http().get('/students').set(parent).expect(403);
    await http().get('/students').set(self).expect(403);
    expect(await relation(s.id, parent['x-user-id'])).toBe('primary-parent');
    expect(await relation(s.id, self['x-user-id'])).toBe('self');
  });

  it('a Tutor who adds a Student sees them at once (to enroll them); no other Tutor does', async () => {
    const creator = as('TUTOR');
    const s = await centreStudent(creator);
    await get(s.id, creator).expect(200);
    expect(await relation(s.id, creator['x-user-id'])).toBe('tutor');
    await get(s.id, as('TUTOR')).expect(404);
    await get(s.id, staff).expect(200);
  });

  it('a Tutor changes a Student only while no other Tutor teaches them now; a former Tutor only reads', async () => {
    const s = await centreStudent();
    const math = as('TUTOR');
    const english = as('TUTOR');
    await enrolled({ studentId: s.id, tutorId: math['x-user-id'] });
    await enrolled({ studentId: s.id, tutorId: english['x-user-id'] });
    const primary = (await get(s.id, staff).expect(200)).body.parents[0].id as string;
    const extra = (
      await http()
        .post(`/students/${s.id}/parents`)
        .set(staff)
        .send({ fullName: 'Trần Văn Ba', phone: '0907654321', isPrimary: false })
        .expect(201)
    ).body.parents.find((p: { isPrimary: boolean }) => !p.isPrimary).id as string;
    const patch = (who: Record<string, string>) =>
      http().patch(`/students/${s.id}`).set(who).send({ grade: 8 });
    const status = (who: Record<string, string>, to: string) =>
      http().post(`/students/${s.id}/status`).set(who).send({ status: to });
    const addParent = (who: Record<string, string>) =>
      http()
        .post(`/students/${s.id}/parents`)
        .set(who)
        .send({ fullName: 'Lê Thị Bốn', phone: '0901112223', isPrimary: false });
    const removeParent = (who: Record<string, string>) =>
      http().delete(`/students/${s.id}/parents/${extra}`).set(who);
    const payerContact = (who: Record<string, string>) =>
      http().patch(`/parents/${primary}`).set(who).send({ email: 'payer@example.com' });

    // Only math teaches them now: math may change the status; english (a former Tutor) only
    // reads. Details and Parents are the centre's for every Tutor (A1).
    teachingNow.set(s.id, [math['x-user-id']]);
    for (const res of [await patch(math), await addParent(math), await payerContact(math)]) {
      expect(res.status).toBe(403);
    }
    await get(s.id, english).expect(200);
    for (const res of [
      await patch(english),
      await status(english, 'PAUSED'),
      await addParent(english),
      await removeParent(english),
      await payerContact(english),
    ]) {
      expect(res.status).toBe(403);
    }

    // Both teach them now: neither may pause them (that would pause the other's Classes,
    // BR-ST-03) or rewrite the Payer contact the other bills; Staff and Admin still may.
    teachingNow.set(s.id, [math['x-user-id'], english['x-user-id']]);
    for (const who of [math, english]) {
      expect((await status(who, 'PAUSED')).status).toBe(403);
      expect((await patch(who)).status).toBe(403);
      expect((await addParent(who)).status).toBe(403);
      expect((await removeParent(who)).status).toBe(403);
      expect((await payerContact(who)).status).toBe(403);
    }
    expect((await get(s.id, staff)).body.status).toBe('ACTIVE');
    await payerContact(staff).expect(200);
    await patch(admin).expect(200);
    await removeParent(staff).expect(200);
    await status(staff, 'PAUSED').expect(200);

    // Nobody teaches them now: a Tutor who only taught them never changes them again.
    teachingNow.set(s.id, []);
    expect((await status(math, 'ACTIVE')).status).toBe(403);
    await status(staff, 'ACTIVE').expect(200);
  });

  it('a Tutor who added a Student changes their status until another Tutor teaches them', async () => {
    const creator = as('TUTOR');
    const s = await centreStudent(creator);
    // Details are the centre's (A1), even for the Tutor who added the record.
    await http().patch(`/students/${s.id}`).set(creator).send({ grade: 6 }).expect(403);
    teachingNow.set(s.id, [creator['x-user-id']]);
    await http()
      .post(`/students/${s.id}/status`)
      .set(creator)
      .send({ status: 'PAUSED' })
      .expect(200);
    const other = as('TUTOR');
    await enrolled({ studentId: s.id, tutorId: other['x-user-id'] });
    teachingNow.set(s.id, [creator['x-user-id'], other['x-user-id']]);
    await http()
      .post(`/students/${s.id}/status`)
      .set(creator)
      .send({ status: 'ACTIVE' })
      .expect(403);
    // Before P1 each Student had one Tutor; with nobody teaching them now, that Tutor still may.
    await http()
      .post(`/students/${legacy.binh}/status`)
      .set(as('TUTOR', legacy.tutorA))
      .send({ status: 'PAUSED' })
      .expect(200);
  });

  it('ignores an enrollment published before P1 (no tutorId) and one for an unknown Student', async () => {
    const s = await centreStudent();
    await enrolled({ studentId: s.id });
    await enrolled({ studentId: randomUUID(), tutorId: randomUUID() });
    const { rows } = await env.db.query('SELECT 1 FROM tutor_students WHERE student_id = $1', [
      s.id,
    ]);
    expect(rows).toHaveLength(0);
  });

  it("a trial (docs/08 §4.2) gives its Tutor no access to the Student or the family's contacts", async () => {
    const s = await centreStudent();
    const trialTutor = as('TUTOR');
    await enrolled({ studentId: s.id, tutorId: trialTutor['x-user-id'], classKind: 'TRIAL' });
    await get(s.id, trialTutor).expect(404);
    expect(await relation(s.id, trialTutor['x-user-id'])).toBeNull();
    // The regular enrollment after the trial does.
    await enrolled({ studentId: s.id, tutorId: trialTutor['x-user-id'], classKind: 'REGULAR' });
    await get(s.id, trialTutor).expect(200);
  });

  // Last: the failed calls may open the client's circuit breaker for a while.
  it("class-service down: a Tutor's change is refused (503); Staff never ask", async () => {
    const creator = as('TUTOR');
    const s = await centreStudent(creator);
    classServiceUp = false;
    try {
      await http()
        .post(`/students/${s.id}/status`)
        .set(creator)
        .send({ status: 'PAUSED' })
        .expect(503);
      await http().patch(`/students/${s.id}`).set(staff).send({ grade: 9 }).expect(200);
      await get(s.id, creator).expect(200); // reading never asks class-service
    } finally {
      classServiceUp = true;
    }
  });
});
