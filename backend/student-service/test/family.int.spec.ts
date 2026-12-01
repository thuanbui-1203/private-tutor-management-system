/**
 * docs/08 P2: Students who sign up themselves, family link codes in both directions, the learner
 * profile and placement surveys. Against a throwaway database and a fake identity-service:
 *   pnpm --filter @tms/student-service test:int
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createEvent } from '@tms/contracts';
import { PrismaService } from '../src/prisma/prisma.service';
import { CurrentTutors } from '../src/students/class.client';
import { UserLinker } from '../src/students/user-linker';
import { as, createTestDb, FakeCurrentTutors, type TestDb } from './support';

const year = new Date().getFullYear();
const MINOR_DOB = `${year - 15}-03-15`;
const ADULT_DOB = `${year - 19}-03-15`;

describe('Student: family accounts and learner profile (docs/08 P2)', () => {
  let env: TestDb;
  let app: INestApplication;
  let identity: Server;
  const tutors = new FakeCurrentTutors();
  /** userId → e-mail, as identity-service knows it. */
  const accounts = new Map<string, string>();
  const familyMails: Record<string, string>[] = [];

  beforeAll(async () => {
    env = await createTestDb('student_family_it');
    identity = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const json = (status: number, value: unknown) => {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(value));
        };
        const user = req.url?.match(/^\/internal\/users\/([0-9a-f-]+)$/);
        if (user) {
          const email = accounts.get(user[1]);
          return email
            ? json(200, { id: user[1], email, role: 'STUDENT', status: 'ACTIVE' })
            : json(404, { message: 'user not found' });
        }
        if (req.url === '/internal/family-invitations') {
          familyMails.push(JSON.parse(body));
          return json(200, { sent: true });
        }
        json(404, {});
      });
    });
    await new Promise<void>((r) => identity.listen(0, '127.0.0.1', r));
    process.env.IDENTITY_SERVICE_URL = `http://127.0.0.1:${(identity.address() as AddressInfo).port}`;
    const { AppModule } = await import('../src/app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CurrentTutors)
      .useValue(tutors)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await new Promise((r) => identity?.close(r));
    await env?.close();
  });

  const http = () => request(app.getHttpServer());
  const account = (role: 'STUDENT' | 'PARENT') => {
    const headers = as(role);
    accounts.set(
      headers['x-user-id'],
      `${role.toLowerCase()}.${randomUUID().slice(0, 6)}@example.com`,
    );
    return headers;
  };
  const register = async (userId: string, data: Record<string, unknown>) => {
    const event = createEvent(
      'UserRegistered',
      { userId, email: accounts.get(userId) ?? 'x@example.com', role: 'STUDENT', ...data },
      { correlationId: randomUUID() },
    );
    await app.get(PrismaService).$transaction((tx) => app.get(UserLinker).link(event, tx));
  };
  const selfStudent = async (dob = MINOR_DOB) => {
    const me = account('STUDENT');
    await http().post('/students/me').set(me).send({ fullName: 'Lê Minh Châu', dob }).expect(201);
    const view = (await http().get('/students/me').set(me).expect(200)).body;
    return { me, id: view.id as string };
  };
  const parentWithProfile = async () => {
    const p = account('PARENT');
    await http()
      .put('/parents/me')
      .set(p)
      .send({ fullName: 'Lê Thu Hà', phone: '0903334455' })
      .expect(200);
    return p;
  };
  const internal = async (id: string) =>
    (await http().get(`/internal/students/${id}`).expect(200)).body;
  const changes = async (action: string, entityId: string) =>
    (
      await env.db.query('SELECT * FROM audit_log WHERE action = $1 AND entity_id = $2', [
        action,
        entityId,
      ])
    ).rows;

  describe('Students who sign up themselves', () => {
    it('UserRegistered with name and date of birth creates their own record, once', async () => {
      const me = account('STUDENT');
      const userId = me['x-user-id'];
      await register(userId, { selfRegistered: true, fullName: 'Phạm Gia Bảo', dob: MINOR_DOB });
      await register(userId, { selfRegistered: true, fullName: 'Phạm Gia Bảo', dob: MINOR_DOB });
      const rows = await env.db.query('SELECT * FROM students WHERE user_id = $1', [userId]);
      expect(rows.rowCount).toBe(1);
      expect(rows.rows[0]).toMatchObject({
        self_registered: true,
        payer: 'PRIMARY_PARENT',
        email: accounts.get(userId),
      });
      const view = (await http().get('/students/me').set(me).expect(200)).body;
      expect(view).toMatchObject({ hasAccount: true, guardianRequired: true, parents: [] });
      expect(await internal(view.id)).toMatchObject({ guardianRequired: true, minor: true });
      const created = await env.db.query(
        `SELECT 1 FROM outbox_events WHERE event_type = 'StudentCreated' AND payload->'data'->>'studentId' = $1`,
        [view.id],
      );
      expect(created.rowCount).toBe(1);
    });

    it('never links to a record someone else made with the same e-mail (ADR-0004)', async () => {
      const email = `same.${randomUUID().slice(0, 6)}@example.com`;
      await http()
        .post('/students')
        .set(as('STAFF'))
        .send({ fullName: 'Ai Đó', dob: ADULT_DOB, email, invite: false })
        .expect(201);
      const userId = randomUUID();
      accounts.set(userId, email);
      await register(userId, { selfRegistered: true, fullName: 'Ai Đó', dob: ADULT_DOB });
      const rows = await env.db.query(
        'SELECT user_id, self_registered, payer FROM students WHERE email = $1 ORDER BY created_at',
        [email],
      );
      expect(rows.rows).toEqual([
        { user_id: null, self_registered: false, payer: 'SELF' },
        { user_id: userId, self_registered: true, payer: 'SELF' },
      ]);
    });

    it('without a profile nothing is created; POST /students/me finishes it (18+: Payer SELF)', async () => {
      const me = account('STUDENT');
      await register(me['x-user-id'], { selfRegistered: true });
      await http().get('/students/me').set(me).expect(404);
      const res = await http()
        .post('/students/me')
        .set(me)
        .send({ fullName: 'Đỗ Anh', dob: ADULT_DOB, grade: 12 })
        .expect(201);
      expect(res.body).toMatchObject({ payer: 'SELF', guardianRequired: false });
      await http()
        .post('/students/me')
        .set(me)
        .send({ fullName: 'Đỗ Anh', dob: ADULT_DOB })
        .expect(409);
      await http()
        .post('/students/me')
        .set(account('STUDENT'))
        .send({ fullName: 'Typo', dob: '2100-01-01' })
        .expect(400);
    });

    it('Staff can still edit a self-registered minor who has no Parent yet', async () => {
      const { id } = await selfStudent();
      await http().patch(`/students/${id}`).set(as('STAFF')).send({ grade: 9 }).expect(200);
    });
  });

  describe('family link codes', () => {
    it('a Student invites a guardian: the Parent confirms and becomes primary (Payer)', async () => {
      const { me, id } = await selfStudent();
      const res = await http()
        .post('/family/codes')
        .set(me)
        .send({ studentId: id, email: 'Me.Guardian@Example.com' })
        .expect(201);
      expect(res.body).toMatchObject({ direction: 'STUDENT_INVITES_GUARDIAN', emailSent: true });
      expect(res.body.code).toMatch(/^\d{6}$/);
      // Hashed: the code itself is nowhere in the database, only in the e-mail and the answer.
      const stored = await env.db.query(
        'SELECT code_hash, sent_to FROM family_links WHERE id = $1',
        [res.body.linkId],
      );
      expect(stored.rows[0].code_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(stored.rows[0].code_hash).not.toContain(res.body.code);
      expect(stored.rows[0].sent_to).toBe('me.guardian@example.com');
      expect(familyMails.at(-1)).toMatchObject({
        to: 'me.guardian@example.com',
        code: res.body.code,
        linkId: res.body.linkId,
        studentName: 'Lê Minh Châu',
      });

      // A Parent account without its own contact is asked for it first; the code is not used up.
      const noProfile = account('PARENT');
      const ask = await http()
        .post('/family/codes/accept')
        .set(noProfile)
        .send({ code: res.body.code })
        .expect(422);
      expect(ask.body.code).toBe('PARENT_PROFILE_REQUIRED');

      const parent = await parentWithProfile();
      const seen = await http()
        .post('/family/codes/inspect')
        .set(parent)
        .send({ code: res.body.code })
        .expect(200);
      expect(seen.body).toMatchObject({ studentName: 'Lê Minh Châu', linkId: res.body.linkId });
      const accepted = await http()
        .post('/family/codes/accept')
        .set(parent)
        .send({ code: res.body.code })
        .expect(200);
      expect(accepted.body).toMatchObject({ payer: 'PRIMARY_PARENT', guardianRequired: false });
      expect(accepted.body.parents).toEqual([
        expect.objectContaining({ fullName: 'Lê Thu Hà', isPrimary: true }),
      ]);
      expect(await internal(id)).toMatchObject({
        guardianRequired: false,
        payerContact: { name: 'Lê Thu Hà', phone: '0903334455' },
      });
      const children = (await http().get('/parents/me/children').set(parent).expect(200)).body;
      expect(children.map((c: { id: string }) => c.id)).toEqual([id]);
      // Single use.
      await http()
        .post('/family/codes/accept')
        .set(await parentWithProfile())
        .send({ code: res.body.code, linkId: res.body.linkId })
        .expect(410);
      expect(await changes('family-link.accept', res.body.linkId)).toHaveLength(1);
      expect(await changes('student.add-parent', id)).toHaveLength(1);

      // A second guardian is a secondary Parent.
      const again = await http().post('/family/codes').set(me).send({ studentId: id }).expect(201);
      const second = await parentWithProfile();
      const res2 = await http()
        .post('/family/codes/accept')
        .set(second)
        .send({ code: again.body.code })
        .expect(200);
      expect(res2.body).not.toHaveProperty('payer'); // a secondary Parent never sees fees
    });

    it('a Parent adds a child, then the child signs in and takes the profile with the code', async () => {
      const parent = account('PARENT');
      const early = await http()
        .post('/parents/me/children')
        .set(parent)
        .send({ fullName: 'Ngô Bé', dob: `${year - 9}-01-01` })
        .expect(422);
      expect(early.body.code).toBe('PARENT_PROFILE_REQUIRED');
      await http()
        .put('/parents/me')
        .set(parent)
        .send({ fullName: 'Ngô Hạnh', phone: '0907778899' })
        .expect(200);
      expect((await http().get('/parents/me').set(parent).expect(200)).body).toMatchObject({
        fullName: 'Ngô Hạnh',
        email: accounts.get(parent['x-user-id']),
      });
      const child = (
        await http()
          .post('/parents/me/children')
          .set(parent)
          .send({ fullName: 'Ngô Bé', dob: `${year - 9}-01-01`, grade: 4 })
          .expect(201)
      ).body;
      expect(child).toMatchObject({ hasAccount: false, payer: 'PRIMARY_PARENT' });

      const code = (
        await http().post('/family/codes').set(parent).send({ studentId: child.id }).expect(201)
      ).body;
      expect(code.direction).toBe('PARENT_INVITES_CHILD');

      // The wrong kind of account cannot use it. Entered on its own, the code counts as wrong (it
      // never tells a prober that it is live); with the e-mailed link the reason is given.
      const otherParent = await parentWithProfile();
      const probed = await http()
        .post('/family/codes/accept')
        .set(otherParent)
        .send({ code: code.code })
        .expect(422);
      expect(probed.body).toMatchObject({ code: 'FAMILY_CODE_INVALID', attemptsLeft: 4 });
      const failures = await env.db.query(
        'SELECT count(*)::int AS n FROM family_code_failures WHERE user_id = $1',
        [otherParent['x-user-id']],
      );
      expect(failures.rows[0].n).toBe(1);
      const wrongRole = await http()
        .post('/family/codes/accept')
        .set(otherParent)
        .send({ code: code.code, linkId: code.linkId })
        .expect(422);
      expect(wrongRole.body.code).toBe('FAMILY_CODE_WRONG_ROLE');
      // A Student who already has a profile is told so.
      const { me: hasProfile } = await selfStudent();
      const already = await http()
        .post('/family/codes/accept')
        .set(hasProfile)
        .send({ code: code.code })
        .expect(409);
      expect(already.body.code).toBe('FAMILY_ALREADY_HAS_PROFILE');

      const kid = account('STUDENT');
      const joined = await http()
        .post('/family/codes/accept')
        .set(kid)
        .send({ code: code.code, linkId: code.linkId })
        .expect(200);
      expect(joined.body).toMatchObject({ id: child.id, hasAccount: true });
      expect((await http().get('/students/me').set(kid).expect(200)).body.id).toBe(child.id);
      // The child has an account now: no more codes for it from the Parent.
      const more = await http()
        .post('/family/codes')
        .set(parent)
        .send({ studentId: child.id })
        .expect(409);
      expect(more.body.code).toBe('FAMILY_CHILD_HAS_ACCOUNT');
      expect(await changes('student.link-account', child.id)).toHaveLength(1);
    });

    it('a new code revokes the old one; an expired code is refused', async () => {
      const { me, id } = await selfStudent();
      const first = (await http().post('/family/codes').set(me).send({ studentId: id })).body;
      const second = (await http().post('/family/codes').set(me).send({ studentId: id })).body;
      const parent = await parentWithProfile();
      await http()
        .post('/family/codes/accept')
        .set(parent)
        .send({ code: first.code, linkId: first.linkId })
        .expect(410);
      await env.db.query(
        `UPDATE family_links SET expires_at = now() - interval '1 minute' WHERE id = $1`,
        [second.linkId],
      );
      await http()
        .post('/family/codes/accept')
        .set(parent)
        .send({ code: second.code, linkId: second.linkId })
        .expect(410);
      // 72 hours.
      const third = (await http().post('/family/codes').set(me).send({ studentId: id })).body;
      const hours = (Date.parse(third.expiresAt) - Date.now()) / 3_600_000;
      expect(hours).toBeGreaterThan(71.9);
      expect(hours).toBeLessThanOrEqual(72);
    });

    it('5 wrong tries lock the code, even for the right one afterwards', async () => {
      const { me, id } = await selfStudent();
      const { code, linkId } = (await http().post('/family/codes').set(me).send({ studentId: id }))
        .body;
      const wrong = code === '000000' ? '000001' : '000000';
      const parent = await parentWithProfile();
      for (let i = 1; i <= 4; i++) {
        const r = await http()
          .post('/family/codes/accept')
          .set(parent)
          .send({ code: wrong, linkId })
          .expect(422);
        expect(r.body).toMatchObject({ code: 'FAMILY_CODE_INVALID', attemptsLeft: 5 - i });
      }
      const fifth = await http()
        .post('/family/codes/accept')
        .set(parent)
        .send({ code: wrong, linkId })
        .expect(422);
      expect(fifth.body.code).toBe('FAMILY_CODE_LOCKED');
      const right = await http()
        .post('/family/codes/accept')
        .set(parent)
        .send({ code, linkId })
        .expect(422);
      expect(right.body.code).toBe('FAMILY_CODE_LOCKED');
      // Nor can it be found by the code alone.
      await http().post('/family/codes/accept').set(parent).send({ code }).expect(422);
      expect(await changes('family-link.lock', linkId)).toHaveLength(1);
    });

    it('wrong codes without a link id: 5 an hour per user, then 429', async () => {
      const parent = await parentWithProfile();
      for (let i = 0; i < 5; i++) {
        const r = await http()
          .post('/family/codes/inspect')
          .set(parent)
          .send({ code: String(100000 + Math.floor(Math.random() * 899999)) });
        expect([422]).toContain(r.status);
      }
      const blocked = await http()
        .post('/family/codes/inspect')
        .set(parent)
        .send({ code: '123456' })
        .expect(429);
      expect(blocked.body.code).toBe('FAMILY_CODE_TOO_MANY_TRIES');
    });

    it('a burst of wrong codes at once still gets only 5 evaluated', async () => {
      const parent = await parentWithProfile();
      const replies = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          http()
            .post('/family/codes/inspect')
            .set(parent)
            .send({ code: String(900000 + i) }),
        ),
      );
      const statuses = replies.map((r) => r.status).sort();
      expect(statuses.filter((s) => s === 422)).toHaveLength(5);
      expect(statuses.filter((s) => s === 429)).toHaveLength(15);
      const failures = await env.db.query(
        'SELECT count(*)::int AS n FROM family_code_failures WHERE user_id = $1',
        [parent['x-user-id']],
      );
      expect(failures.rows[0].n).toBe(5);
    });

    it('codes made at the same moment still leave one live code', async () => {
      const { me, id } = await selfStudent();
      const made = await Promise.all(
        Array.from({ length: 5 }, () =>
          http().post('/family/codes').set(me).send({ studentId: id }),
        ),
      );
      expect(made.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
      const live = await env.db.query(
        `SELECT count(*)::int AS n FROM family_links
          WHERE student_id = $1 AND used_at IS NULL AND revoked_at IS NULL AND locked_at IS NULL`,
        [id],
      );
      expect(live.rows[0].n).toBe(1);
    });

    it('only the Student or their Parent makes codes for them; others get 404', async () => {
      const { id } = await selfStudent();
      await http()
        .post('/family/codes')
        .set(account('STUDENT'))
        .send({ studentId: id })
        .expect(404);
      await http().post('/family/codes').set(account('PARENT')).send({ studentId: id }).expect(404);
      await http().post('/family/codes').set(as('TUTOR')).send({ studentId: id }).expect(403);
    });
  });

  describe('learner profile and placement survey', () => {
    const profile = {
      school: 'THCS Nguyễn Du',
      grade: 9,
      programme: 'MOET',
      subjectLevels: [
        { subject: 'Toán', level: 'AVERAGE' },
        { subject: 'Tiếng Anh', level: 'GOOD' },
      ],
      goals: 'Thi vào lớp 10 chuyên',
      area: { kind: 'VN', provinceCode: 79, wardCode: 26734 },
      mode: 'HYBRID',
      freeSlots: [{ weekday: 2, start: '18:00', end: '20:00' }],
    };

    it('the Student and their Parents edit it; a Parent is recorded as actedBy', async () => {
      const { me, id } = await selfStudent();
      const empty = (await http().get(`/students/${id}/learning-profile`).set(me).expect(200)).body;
      expect(empty).toMatchObject({ programme: null, subjectLevels: [], area: null });

      const saved = await http()
        .put(`/students/${id}/learning-profile`)
        .set(me)
        .send(profile)
        .expect(200);
      expect(saved.body).toMatchObject({ ...profile, actedBy: null, updatedBy: me['x-user-id'] });

      const code = (await http().post('/family/codes').set(me).send({ studentId: id })).body;
      const parent = await parentWithProfile();
      await http().post('/family/codes/accept').set(parent).send({ code: code.code }).expect(200);
      const byParent = await http()
        .put(`/students/${id}/learning-profile`)
        .set(parent)
        .send({
          ...profile,
          area: { kind: 'ABROAD', country: 'jp', timezone: 'Asia/Tokyo' },
          mode: 'ONLINE',
        })
        .expect(200);
      expect(byParent.body).toMatchObject({
        area: { kind: 'ABROAD', country: 'JP', timezone: 'Asia/Tokyo' },
        actedBy: parent['x-user-id'],
      });
      expect(await changes('learning-profile.update', id)).toHaveLength(2);

      for (const bad of [
        { ...profile, area: { kind: 'ABROAD', country: 'JP', timezone: 'Mars/Base' } },
        { ...profile, freeSlots: [{ weekday: 8, start: '18:00', end: '20:00' }] },
        { ...profile, freeSlots: [{ weekday: 1, start: '20:00', end: '18:00' }] },
        { ...profile, programme: 'IB' },
      ]) {
        await http().put(`/students/${id}/learning-profile`).set(me).send(bad).expect(400);
      }
    });

    it('a Tutor reads it only while teaching the Student, and never changes it', async () => {
      const { id } = await selfStudent();
      const tutor = as('TUTOR');
      await http().get(`/students/${id}/learning-profile`).set(tutor).expect(404);
      // Enrolled in one of the Tutor's Classes (StudentEnrolled → tutor_students), teaching now.
      await env.db.query(
        `INSERT INTO tutor_students (tutor_id, student_id, source) VALUES ($1, $2, 'ENROLLED')`,
        [tutor['x-user-id'], id],
      );
      tutors.now.set(id, [tutor['x-user-id']]);
      await http().get(`/students/${id}/learning-profile`).set(tutor).expect(200);
      await http().put(`/students/${id}/learning-profile`).set(tutor).send(profile).expect(403);
      // A former Tutor no longer reads it.
      tutors.now.set(id, []);
      await http().get(`/students/${id}/learning-profile`).set(tutor).expect(404);
      await http().get(`/students/${id}/learning-profile`).set(as('STAFF')).expect(200);
      await http().get(`/students/${id}/learning-profile`).set(account('PARENT')).expect(404);
    });

    it('free weekly slots for the schedule match (docs/10): own, a child, never a stranger', async () => {
      const { me, id } = await selfStudent();
      const q = (h: Record<string, string>, studentId?: string) =>
        `/internal/learners/free-slots?userId=${h['x-user-id']}&role=${h['x-user-role']}` +
        (studentId ? `&studentId=${studentId}` : '');
      // No profile yet: no slots, still the Student's own record ("mine").
      expect((await http().get(q(me)).expect(200)).body).toEqual({ studentId: id, slots: [] });
      await http().put(`/students/${id}/learning-profile`).set(me).send(profile).expect(200);
      expect((await http().get(q(me)).expect(200)).body).toEqual({
        studentId: id,
        slots: [{ weekday: 2, start: '18:00', end: '20:00' }],
      });
      expect((await http().get(q(me, id)).expect(200)).body.slots).toHaveLength(1);
      // A Parent names the child; a Parent without one, or a stranger, gets 404.
      const parent = await parentWithProfile();
      await http().get(q(parent)).expect(404);
      await http().get(q(parent, id)).expect(404);
      const code = (await http().post('/family/codes').set(me).send({ studentId: id })).body;
      await http().post('/family/codes/accept').set(parent).send({ code: code.code }).expect(200);
      expect((await http().get(q(parent, id)).expect(200)).body.studentId).toBe(id);
      await http()
        .get(q(account('STUDENT'), id))
        .expect(404);
      await http()
        .get(q(as('TUTOR'), id))
        .expect(404);
      expect(
        (
          await http()
            .get(q(as('STAFF'), id))
            .expect(200)
        ).body.slots,
      ).toHaveLength(1);
    });

    it('/access says whether the Student is a minor (docs/10: a minor reads own Invoices)', async () => {
      const minor = await selfStudent();
      const adult = await selfStudent(`${year - 20}-01-01`);
      const access = async (s: { me: Record<string, string>; id: string }) =>
        (
          await http()
            .get(`/internal/students/${s.id}/access?userId=${s.me['x-user-id']}`)
            .expect(200)
        ).body;
      expect(await access(minor)).toMatchObject({ relation: 'self', isPayer: false, minor: true });
      expect(await access(adult)).toMatchObject({ relation: 'self', isPayer: true, minor: false });
    });

    it('placement surveys are stored as answered, with who answered', async () => {
      const parent = await parentWithProfile();
      const child = (
        await http()
          .post('/parents/me/children')
          .set(parent)
          .send({ fullName: 'Ngô Út', dob: `${year - 8}-05-05` })
          .expect(201)
      ).body;
      const answer = {
        subject: 'Toán',
        selfLevel: 2,
        lastScore: '6.5',
        weakAreas: 'Hình học',
        goal: 'Lên 8 điểm',
      };
      const created = await http()
        .post(`/students/${child.id}/placement-surveys`)
        .set(parent)
        .send(answer)
        .expect(201);
      expect(created.body).toMatchObject({ ...answer, actedBy: parent['x-user-id'] });
      const list = await http()
        .get(`/students/${child.id}/placement-surveys`)
        .set(parent)
        .expect(200);
      expect(list.body).toHaveLength(1);
      await http()
        .post(`/students/${child.id}/placement-surveys`)
        .set(parent)
        .send({ ...answer, selfLevel: 6 })
        .expect(400);
      // Sent with a learning request's form (docs/08 §4.2, P4).
      const learningRequestId = randomUUID();
      const withRequest = await http()
        .post(`/students/${child.id}/placement-surveys`)
        .set(parent)
        .send({ ...answer, learningRequestId })
        .expect(201);
      expect(withRequest.body.learningRequestId).toBe(learningRequestId);
      await http()
        .get(`/students/${child.id}/placement-surveys`)
        .set(account('STUDENT'))
        .expect(404);
    });
  });
  describe('S6: family rules (docs/hoc-sinh-phu-huynh.md)', () => {
    const staff = as('STAFF');
    const parentIdOf = async (p: Record<string, string>) =>
      (await http().get('/parents/me').set(p).expect(200)).body.id as string;

    it('TC-LNK-26 / Q1a: a Parent who signs up on their own pays only once Staff verify them', async () => {
      const { me, id } = await selfStudent();
      const { code } = (
        await http().post('/family/codes').set(me).send({ studentId: id }).expect(201)
      ).body;
      // e.g. the Student's own second account, registered as a Parent.
      const fake = await parentWithProfile();
      await http().post('/family/codes/accept').set(fake).send({ code }).expect(200);
      expect(await internal(id)).toMatchObject({
        guardianRequired: false,
        paidEnrollmentBlock: 'PARENT_NOT_VERIFIED',
      });
      const parentId = await parentIdOf(fake);
      expect((await http().get('/parents/me').set(fake).expect(200)).body.verification).toBe(
        'PENDING',
      );

      // The "Duyệt phụ huynh" queue: Admin and Staff only, searchable by phone.
      await http().get('/parents/verifications').set(as('TUTOR')).expect(403);
      const queue = await http()
        .get('/parents/verifications')
        .query({ q: '0903334455' })
        .set(staff)
        .expect(200);
      const row = queue.body.items.find((p: { id: string }) => p.id === parentId);
      expect(row).toMatchObject({
        verification: 'PENDING',
        children: [expect.objectContaining({ id, isPrimary: true })],
      });

      // Rejecting needs a reason; the Parent sees it, corrects their details and is queued again.
      const review = (body: object) =>
        http().post(`/parents/${parentId}/review`).set(staff).send(body);
      await review({ decision: 'REJECT' }).expect(400);
      await review({ decision: 'REJECT', reason: 'Không gọi được số đã khai' }).expect(200);
      expect((await http().get('/parents/me').set(fake).expect(200)).body).toMatchObject({
        verification: 'REJECTED',
        rejectionReason: 'Không gọi được số đã khai',
      });
      await http()
        .put('/parents/me')
        .set(fake)
        .send({ fullName: 'Lê Thu Hà', phone: '0903334456' })
        .expect(200);
      expect((await http().get('/parents/me').set(fake).expect(200)).body.verification).toBe(
        'PENDING',
      );
      expect((await internal(id)).paidEnrollmentBlock).toBe('PARENT_NOT_VERIFIED');

      await review({ decision: 'VERIFY' }).expect(200);
      await review({ decision: 'VERIFY' }).expect(409);
      expect((await internal(id)).paidEnrollmentBlock).toBeNull();
      expect(await changes('parent.verify', parentId)).toHaveLength(1);
      expect(await changes('parent.reject', parentId)).toHaveLength(1);
    });

    it('TC-AGE-05 / Q2b: signed up at 17, now 18 with no Parent: PAYER_REQUIRED until "Tôi tự thanh toán"', async () => {
      const { me, id } = await selfStudent();
      await http().post('/students/me/self-pay').set(me).expect(422); // a minor never pays
      // A birthday later (the test moves the date of birth instead of the clock).
      await env.db.query('UPDATE students SET dob = $1 WHERE id = $2', [ADULT_DOB, id]);
      expect(await internal(id)).toMatchObject({
        guardianRequired: false,
        minor: false,
        paidEnrollmentBlock: 'PAYER_REQUIRED',
      });
      expect((await http().get('/students/me').set(me).expect(200)).body).toMatchObject({
        paidEnrollmentBlock: 'PAYER_REQUIRED',
      });
      // Never switched silently: only on the Student's own request, with a Change record.
      const mine = await http().post('/students/me/self-pay').set(me).expect(200);
      expect(mine.body).toMatchObject({ payer: 'SELF', paidEnrollmentBlock: null });
      expect((await internal(id)).paidEnrollmentBlock).toBeNull();
      expect(await changes('student.self-pay', id)).toHaveLength(1);
      await http().post('/students/me/self-pay').set(me).expect(409);
    });

    it('an adult with a primary Parent asks the centre to change the Payer (BR-ST-05)', async () => {
      const { me, id } = await selfStudent(ADULT_DOB);
      // Signed up at 18+: already SELF.
      await http().post('/students/me/self-pay').set(me).expect(409);
      await env.db.query(`UPDATE students SET payer = 'PRIMARY_PARENT' WHERE id = $1`, [id]);
      const { code } = (
        await http().post('/family/codes').set(me).send({ studentId: id }).expect(201)
      ).body;
      await http()
        .post('/family/codes/accept')
        .set(await parentWithProfile())
        .send({ code })
        .expect(200);
      const asked = await http().post('/students/me/self-pay').set(me).expect(422);
      expect(asked.body.code).toBe('ASK_THE_CENTRE');
    });

    it('Q4: the primary Parent invites a second Parent, who always joins as secondary', async () => {
      const primary = await parentWithProfile();
      const child = (
        await http()
          .post('/parents/me/children')
          .set(primary)
          .send({ fullName: 'Lê Bảo Ngọc', dob: MINOR_DOB })
          .expect(201)
      ).body;
      const made = await http()
        .post('/family/codes')
        .set(primary)
        .send({ studentId: child.id, direction: 'STUDENT_INVITES_GUARDIAN' })
        .expect(201);
      expect(made.body.direction).toBe('STUDENT_INVITES_GUARDIAN');
      const second = await parentWithProfile();
      const seen = await http()
        .post('/family/codes/inspect')
        .set(second)
        .send({ code: made.body.code })
        .expect(200);
      expect(seen.body).toMatchObject({ inviterName: 'Lê Thu Hà', asSecondary: true });
      const joined = await http()
        .post('/family/codes/accept')
        .set(second)
        .send({ code: made.body.code })
        .expect(200);
      expect(joined.body.parents.map((p: { isPrimary: boolean }) => p.isPrimary)).toEqual([
        true,
        false,
      ]);
      // A secondary Parent does not invite others.
      const refused = await http()
        .post('/family/codes')
        .set(second)
        .send({ studentId: child.id, direction: 'STUDENT_INVITES_GUARDIAN' })
        .expect(403);
      expect(refused.body.code).toBe('PRIMARY_PARENT_ONLY');
    });
  });
});
