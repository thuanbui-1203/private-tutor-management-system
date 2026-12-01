/**
 * Integration tests for #6 against the Firebase Auth emulator (never the real project):
 *   docker compose up -d postgres && pnpm emulators   # in another terminal
 *   pnpm --filter @tms/identity-service test:int
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  claimsOf,
  clearEmulatorAccounts,
  createTestEnv,
  signIn,
  signUp,
  signUpWithPassword,
  uniqueEmail,
  type TestEnv,
} from './support';

describe('Identity: Tutor registration with Firebase Auth (#6)', () => {
  let env: TestEnv;
  let app: INestApplication;

  beforeAll(async () => {
    env = await createTestEnv('identity_it');
    const { AppModule } = await import('../src/app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await env?.close();
    await clearEmulatorAccounts();
  });

  const register = (idToken?: string, role = 'TUTOR') => {
    const req = request(app.getHttpServer()).post('/auth/register').send({ role });
    return idToken ? req.set('authorization', `Bearer ${idToken}`) : req;
  };

  it('registers a Tutor: users row, UserRegistered in the outbox, userId + role claims', async () => {
    const email = uniqueEmail('Tutor').replace('example', 'Example');
    const { idToken, localId } = await signUp(email);

    const res = await register(idToken).expect(201);
    expect(res.body).toMatchObject({ email: email.toLowerCase(), role: 'TUTOR', status: 'ACTIVE' });
    const userId: string = res.body.id;
    expect(userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(userId).not.toBe(localId); // our UUID, never the Firebase uid

    const row = await env.db.query('SELECT firebase_uid, role FROM users WHERE id = $1', [userId]);
    expect(row.rows[0]).toEqual({ firebase_uid: localId, role: 'TUTOR' });

    const outbox = await env.db.query(
      `SELECT payload FROM outbox_events WHERE event_type = 'UserRegistered' AND payload->'data'->>'userId' = $1`,
      [userId],
    );
    expect(outbox.rows[0].payload.data).toEqual({
      userId,
      email: email.toLowerCase(),
      role: 'TUTOR',
      selfRegistered: true,
    });

    // A fresh ID token (what the SDK gets after refresh) carries the claims.
    const fresh = await signIn(email);
    expect(claimsOf(fresh.idToken)).toMatchObject({ role: 'TUTOR', userId });
  });

  it('a Student signs up with name and date of birth: UserRegistered carries them (docs/08 §3.1)', async () => {
    const email = uniqueEmail('student');
    const { idToken } = await signUp(email);
    const profile = { fullName: 'Lê Minh Châu', dob: '2010-06-01' };
    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .set('authorization', `Bearer ${idToken}`)
      .send({ role: 'STUDENT', profile })
      .expect(201);
    const outbox = await env.db.query(
      `SELECT payload FROM outbox_events WHERE event_type = 'UserRegistered' AND payload->'data'->>'userId' = $1`,
      [res.body.id],
    );
    expect(outbox.rows[0].payload.data).toEqual({
      userId: res.body.id,
      email,
      role: 'STUDENT',
      selfRegistered: true,
      ...profile,
    });

    // Only a Student gives one, and a date of birth in the future is refused.
    const parent = await signUp(uniqueEmail('parent'));
    await request(app.getHttpServer())
      .post('/auth/register')
      .set('authorization', `Bearer ${parent.idToken}`)
      .send({ role: 'PARENT', profile })
      .expect(400);
    const typo = await signUp(uniqueEmail('typo'));
    await request(app.getHttpServer())
      .post('/auth/register')
      .set('authorization', `Bearer ${typo.idToken}`)
      .send({ role: 'STUDENT', profile: { ...profile, dob: '2100-01-01' } })
      .expect(400);
  });

  it('GET /internal/users/{id}: e-mail, role and status for student-service', async () => {
    const email = uniqueEmail('internal');
    const { idToken } = await signUp(email);
    const res = await register(idToken, 'PARENT').expect(201);
    const got = await request(app.getHttpServer())
      .get(`/internal/users/${res.body.id}`)
      .expect(200);
    expect(got.body).toEqual({ id: res.body.id, email, role: 'PARENT', status: 'ACTIVE' });
    await request(app.getHttpServer()).get(`/internal/users/${randomUUID()}`).expect(404);
  });

  it('registering twice is a 409, with the old token or with a fresh one', async () => {
    const email = uniqueEmail('twice');
    const { idToken } = await signUp(email);
    await register(idToken).expect(201);

    await register(idToken).expect(409); // old token, no claims yet: the row already exists
    const fresh = await signIn(email);
    await register(fresh.idToken).expect(409); // fresh token already has a role
    const rows = await env.db.query('SELECT count(*)::int AS n FROM users WHERE email = $1', [
      email,
    ]);
    expect(rows.rows[0].n).toBe(1);
  });

  it('rejects a missing or invalid token with 401', async () => {
    await register().expect(401);
    await register('not-a-token').expect(401);
  });

  it.each(['PARENT', 'STUDENT'])('a %s can create their own account', async (role) => {
    const email = uniqueEmail(role.toLowerCase());
    const { idToken } = await signUp(email);
    const { body } = await register(idToken, role).expect(201);
    expect(body).toMatchObject({ role, status: 'ACTIVE' });
    expect(claimsOf((await signIn(email)).idToken)).toMatchObject({ role, userId: body.id });
  });

  it('nobody can choose ADMIN; only an e-mail in ADMIN_EMAILS becomes one', async () => {
    const { idToken } = await signUp(uniqueEmail('wannabe'));
    await register(idToken, 'ADMIN').expect(400);

    const boss = uniqueEmail('boss');
    process.env.ADMIN_EMAILS = `someone@example.com, ${boss.toUpperCase()}`;
    try {
      const { body } = await register((await signUp(boss)).idToken, 'STUDENT').expect(201);
      expect(body.role).toBe('ADMIN');
      const { body: other } = await register(idToken, 'TUTOR').expect(201);
      expect(other.role).toBe('TUTOR');
    } finally {
      delete process.env.ADMIN_EMAILS;
    }
  });

  it('Staff (docs/08 C2): never chosen at sign-up; only an Admin grants or revokes it', async () => {
    const http = () => request(app.getHttpServer());
    const adminId = randomUUID();
    const { idToken } = await signUp(uniqueEmail('wannabe-staff'));
    await register(idToken, 'STAFF').expect(400);

    const email = uniqueEmail('staff');
    const { body: user } = await register((await signUp(email)).idToken, 'PARENT').expect(201);

    // Granted by an Admin: the role, the claims and a Change record.
    const granted = await http()
      .patch(`/users/${user.id}`)
      .set('x-user-id', adminId)
      .set('x-user-role', 'ADMIN')
      .send({ role: 'STAFF' })
      .expect(200);
    expect(granted.body).toMatchObject({ id: user.id, role: 'STAFF', status: 'ACTIVE' });
    expect(claimsOf((await signIn(email)).idToken)).toMatchObject({
      role: 'STAFF',
      userId: user.id,
    });
    const change = await env.db.query(
      `SELECT actor_id, actor_role, changes FROM audit_log
       WHERE action = 'user.update' AND entity_id = $1`,
      [user.id],
    );
    expect(change.rows).toHaveLength(1);
    expect(change.rows[0]).toMatchObject({ actor_id: adminId, actor_role: 'ADMIN' });
    expect(change.rows[0].changes.role).toEqual({ from: 'PARENT', to: 'STAFF' });

    // Staff read the users, but never change a role or a status, their own or anyone's.
    const asStaff = (req: request.Test) =>
      req.set('x-user-id', user.id).set('x-user-role', 'STAFF');
    const list = await asStaff(http().get('/users?role=STAFF')).expect(200);
    expect(list.body.map((u: { id: string }) => u.id)).toContain(user.id);
    await asStaff(http().get(`/users/${user.id}`)).expect(200);
    const other = (await register((await signUp(uniqueEmail('other'))).idToken, 'TUTOR')).body;
    await asStaff(http().patch(`/users/${other.id}`).send({ role: 'STAFF' })).expect(403);
    await asStaff(http().patch(`/users/${other.id}`).send({ status: 'DISABLED' })).expect(403);
    await asStaff(http().patch(`/users/${user.id}`).send({ role: 'ADMIN' })).expect(403);

    // Revoked by an Admin.
    await http()
      .patch(`/users/${user.id}`)
      .set('x-user-id', adminId)
      .set('x-user-role', 'ADMIN')
      .send({ role: 'PARENT' })
      .expect(200);
    expect(claimsOf((await signIn(email)).idToken).role).toBe('PARENT');
  });

  it('refuses an unverified e-mail, from a password account or from Google', async () => {
    await register((await signUpWithPassword(uniqueEmail('password'))).idToken).expect(401);
    const unverified = await signIn(uniqueEmail('unverified'), false);
    await register(unverified.idToken).expect(401);
  });

  it('registers a password account once its e-mail is verified', async () => {
    const email = uniqueEmail('verified-password');
    const { idToken } = await signUpWithPassword(email, true);
    const { body } = await register(idToken, 'PARENT').expect(201);
    expect(body).toMatchObject({ email, role: 'PARENT', status: 'ACTIVE' });
  });

  it('a seeded Admin gets their account at the first Google sign-in, with the role it has', async () => {
    const email = uniqueEmail('seeded');
    const { rows } = await env.db.query(
      `INSERT INTO users (id, email, role, status, updated_at)
       VALUES (gen_random_uuid(), $1, 'ADMIN', 'ACTIVE', now()) RETURNING id`,
      [email],
    );
    const { idToken, localId } = await signUp(email);
    const { body } = await register(idToken, 'STUDENT').expect(201);
    expect(body).toMatchObject({ id: rows[0].id, role: 'ADMIN' });
    const linked = await env.db.query('SELECT firebase_uid FROM users WHERE id = $1', [rows[0].id]);
    expect(linked.rows[0].firebase_uid).toBe(localId);
    expect(claimsOf((await signIn(email)).idToken)).toMatchObject({
      role: 'ADMIN',
      userId: rows[0].id,
    });
  });

  it.each([
    ['DISABLED', 403],
    ['PENDING', 409],
  ])('a %s user cannot come back in by registering again', async (status, code) => {
    const email = uniqueEmail(status.toLowerCase());
    await env.db.query(
      `INSERT INTO users (id, email, role, status, updated_at)
       VALUES (gen_random_uuid(), $1, 'PARENT', $2::"UserStatus", now())`,
      [email, status],
    );
    await register((await signUp(email)).idToken, 'PARENT').expect(code);
    expect(claimsOf((await signIn(email)).idToken).role).toBeUndefined();
  });

  it('GET /users/me returns the signed-in user from X-User-Id', async () => {
    const { idToken } = await signUp(uniqueEmail('me'));
    const { body: created } = await register(idToken).expect(201);

    const me = await request(app.getHttpServer())
      .get('/users/me')
      .set('x-user-id', created.id)
      .set('x-user-role', 'TUTOR')
      .expect(200);
    expect(me.body).toMatchObject({ id: created.id, role: 'TUTOR' });

    await request(app.getHttpServer())
      .get('/users/me')
      .set('x-user-id', randomUUID())
      .set('x-user-role', 'TUTOR')
      .expect(404);
    await request(app.getHttpServer()).get('/users/me').expect(401);
  });

  it('keeps a contact card: Staff edit their own, the other roles get a copy from their service, Admins search it (docs/11 S1)', async () => {
    const http = () => request(app.getHttpServer());
    const staffEmail = uniqueEmail('giaovu');
    const { body: staff } = await register((await signUp(staffEmail)).idToken, 'PARENT').expect(
      201,
    );
    await env.db.query(`UPDATE users SET role = 'STAFF' WHERE id = $1`, [staff.id]);
    const asRole = (req: request.Test, id: string, role: string) =>
      req.set('x-user-id', id).set('x-user-role', role);

    const saved = await asRole(http().patch('/users/me'), staff.id, 'STAFF')
      .send({ fullName: 'Phạm Thu Hà', phone: '+84 912 000 111', provinceCode: 79 })
      .expect(200);
    expect(saved.body).toMatchObject({
      fullName: 'Phạm Thu Hà',
      phone: '0912000111',
      provinceCode: 79,
    });
    await asRole(http().patch('/users/me'), staff.id, 'STAFF').send({ phone: '123' }).expect(400);
    await asRole(http().patch('/users/me'), staff.id, 'STAFF')
      .send({ provinceCode: 2 })
      .expect(400);
    // A Tutor's card is their profile's (tutor-service), never edited here.
    const { body: tutor } = await register((await signUp(uniqueEmail('gs'))).idToken).expect(201);
    await asRole(http().patch('/users/me'), tutor.id, 'TUTOR').send({ fullName: 'X' }).expect(403);

    // TutorContactChanged → the copy on the account.
    const { UsersService } = await import('../src/users/users.service');
    const { PrismaService } = await import('../src/prisma/prisma.service');
    await app.get(PrismaService).$transaction((tx) =>
      app.get(UsersService).copyContact(tx, tutor.id, {
        fullName: 'Nguyễn Văn Sơn',
        phone: '0987123456',
        provinceCode: 1,
        code: 'GS.C.26517',
      }),
    );
    // An older event without a code keeps the copied one (docs/11 S2).
    await app.get(PrismaService).$transaction((tx) =>
      app.get(UsersService).copyContact(tx, tutor.id, {
        fullName: 'Nguyễn Văn Sơn',
        phone: '0987123456',
        provinceCode: 1,
      }),
    );

    const search = async (q: string, role?: string) =>
      (
        await asRole(
          http()
            .get('/users')
            .query({ q, ...(role && { role }) }),
          staff.id,
          'STAFF',
        ).expect(200)
      ).body.map((u: { id: string }) => u.id);
    expect(await search('văn sơn')).toContain(tutor.id);
    expect(await search('7123')).toContain(tutor.id);
    expect(await search('ha noi', 'TUTOR')).toContain(tutor.id);
    expect(await search('ho chi minh', 'TUTOR')).not.toContain(tutor.id);
    expect(await search('Hồ Chí Minh')).toContain(staff.id);
    expect(await search(staffEmail.slice(0, 12))).toContain(staff.id);
    expect(await search('khong-ai-co-ten-nay')).toEqual([]);
    // "Mã định danh": the full code or its digits.
    expect(await search('GS.C.26517')).toEqual([tutor.id]);
    expect(await search('26517', 'TUTOR')).toContain(tutor.id);
    const [row] = (
      await asRole(http().get('/users').query({ q: 'gs.c.26517' }), staff.id, 'STAFF').expect(200)
    ).body;
    expect(row.code).toBe('GS.C.26517');
  });
});
