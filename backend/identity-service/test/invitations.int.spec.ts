/**
 * Integration tests for #7 (Invitations, user administration) against the Firebase
 * Auth emulator and a throwaway database. See register.int.spec.ts for how to run.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { FirebaseAuthService } from '../src/firebase/firebase-auth.service';
import { OPEN_CLASSES_CHECKER } from '../src/users/open-classes.checker';
import {
  claimsOf,
  clearEmulatorAccounts,
  createTestEnv,
  signIn,
  signUp,
  uniqueEmail,
  type TestEnv,
} from './support';

const ADMIN = { 'x-user-id': randomUUID(), 'x-user-role': 'ADMIN' };
const TUTOR = { 'x-user-id': randomUUID(), 'x-user-role': 'TUTOR' };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Identity: Invitations and user administration (#7)', () => {
  let env: TestEnv;
  let app: INestApplication;
  /** Tutors (by users.id) that the fake class-service says still own open Classes. */
  const tutorsWithOpenClasses = new Set<string>();

  beforeAll(async () => {
    env = await createTestEnv('identity_inv_it');
    const { AppModule } = await import('../src/app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OPEN_CLASSES_CHECKER)
      .useValue({
        openClassIds: async (tutorId: string) =>
          tutorsWithOpenClasses.has(tutorId) ? ['00000000-0000-4000-8000-0000000000c1'] : [],
      })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await env?.close();
    await clearEmulatorAccounts();
  });

  const http = () => request(app.getHttpServer());
  const invite = (email: string, role = 'PARENT', as = TUTOR) =>
    http().post('/auth/invitations').set(as).send({ email, fullName: 'Nguyễn Thị Lan', role });
  const tokenOf = (acceptUrl: string) => acceptUrl.split('/invite/')[1];
  /** The status of accepting while signed in with Google as `email`. */
  const accept = async (token: string, email: string) => {
    const { idToken } = await signIn(email);
    return http()
      .post(`/auth/invitations/${token}/accept`)
      .set('authorization', `Bearer ${idToken}`);
  };

  /** A Tutor registered through #6, signed in with a token issued at least 1 s ago. */
  async function registeredTutor() {
    const email = uniqueEmail('tutor');
    const { idToken } = await signUp(email);
    const { body } = await http()
      .post('/auth/register')
      .set('authorization', `Bearer ${idToken}`)
      .send({ role: 'TUTOR' })
      .expect(201);
    const { idToken: current } = await signIn(email);
    // Firebase compares token issue time to revocation time in whole seconds.
    await wait(1100);
    return { id: body.id as string, email, token: current };
  }

  it('invites a Parent, who accepts once and gets userId + role claims', async () => {
    const email = uniqueEmail('parent');
    const res = await invite(email).expect(201);
    const { invitationId, userId, expiresAt, acceptUrl } = res.body;
    const ttlDays = (Date.parse(expiresAt) - Date.now()) / 86_400_000;
    expect(ttlDays).toBeGreaterThan(6.99);
    expect(ttlDays).toBeLessThanOrEqual(7);

    const pending = await env.db.query('SELECT role, status FROM users WHERE id = $1', [userId]);
    expect(pending.rows[0]).toEqual({ role: 'PARENT', status: 'PENDING' });
    const created = await env.db.query(
      `SELECT payload->'data' AS data FROM outbox_events WHERE event_type = 'InvitationCreated'
        AND payload->'data'->>'invitationId' = $1`,
      [invitationId],
    );
    expect(created.rows[0].data).toMatchObject({ userId, email });
    const stored = await env.db.query('SELECT token_hash FROM invitations WHERE id = $1', [
      invitationId,
    ]);
    expect(stored.rows[0].token_hash).not.toContain(tokenOf(acceptUrl)); // only the hash is stored

    // The link alone is not enough: not for someone else, and not without signing in.
    const thief = await accept(tokenOf(acceptUrl), uniqueEmail('thief'));
    expect(thief.status).toBe(403);
    await http()
      .post(`/auth/invitations/${tokenOf(acceptUrl)}/accept`)
      .expect(401);

    const accepted = await accept(tokenOf(acceptUrl), email);
    expect(accepted.status).toBe(200);
    expect(accepted.body).toEqual({ userId, email, role: 'PARENT', status: 'ACTIVE' });

    const session = await signIn(email);
    expect(claimsOf(session.idToken)).toMatchObject({ userId, role: 'PARENT' });
    const registered = await env.db.query(
      `SELECT count(*)::int AS n FROM outbox_events WHERE event_type = 'UserRegistered'
        AND payload->'data'->>'userId' = $1`,
      [userId],
    );
    expect(registered.rows[0].n).toBe(1);

    expect((await accept(tokenOf(acceptUrl), email)).status).toBe(410); // single use
  });

  it('refuses an expired invitation and leaves the user PENDING', async () => {
    const email = uniqueEmail('late');
    const res = await invite(email).expect(201);
    await env.db.query(
      `UPDATE invitations SET expires_at = now() - interval '1 second' WHERE id = $1`,
      [res.body.invitationId],
    );
    expect((await accept(tokenOf(res.body.acceptUrl), email)).status).toBe(410);
    const user = await env.db.query('SELECT status FROM users WHERE id = $1', [res.body.userId]);
    expect(user.rows[0].status).toBe('PENDING');
  });

  it('re-sending revokes the previous link', async () => {
    const email = uniqueEmail('resend');
    const first = await invite(email).expect(201);
    const second = await invite(email).expect(201);
    expect(second.body.userId).toBe(first.body.userId);

    expect((await accept(tokenOf(first.body.acceptUrl), email)).status).toBe(410);
    expect((await accept(tokenOf(second.body.acceptUrl), email)).status).toBe(200);
  });

  it('validates who may invite whom', async () => {
    expect((await accept('no-such-token', uniqueEmail('x'))).status).toBe(404);
    await invite(uniqueEmail('x'), 'ADMIN').expect(400); // only PARENT or STUDENT
    await http()
      .post('/auth/invitations')
      .send({ email: uniqueEmail('x'), fullName: 'X', role: 'PARENT' })
      .expect(401);
    await invite(uniqueEmail('x'), 'PARENT', { ...TUTOR, 'x-user-role': 'PARENT' }).expect(403);

    const email = uniqueEmail('active');
    const res = await invite(email, 'STUDENT').expect(201);
    expect((await accept(tokenOf(res.body.acceptUrl), email)).status).toBe(200);
    await invite(email, 'STUDENT').expect(409); // already active
  });

  it('serves the same invitation flow on /internal/invitations for student-service', async () => {
    const res = await http()
      .post('/internal/invitations')
      .send({
        email: uniqueEmail('student'),
        fullName: 'Trần Minh An',
        role: 'STUDENT',
        invitedBy: TUTOR['x-user-id'],
      })
      .expect(201);
    const row = await env.db.query('SELECT invited_by FROM invitations WHERE id = $1', [
      res.body.invitationId,
    ]);
    expect(row.rows[0].invited_by).toBe(TUTOR['x-user-id']);
  });

  it('/internal/family-invitations e-mails a family link code and creates no account', async () => {
    const to = uniqueEmail('guardian');
    const mail = {
      to,
      direction: 'STUDENT_INVITES_GUARDIAN',
      inviterName: 'Trần Minh An',
      studentName: 'Trần Minh An',
      linkId: randomUUID(),
      code: '123456',
      expiresAt: new Date(Date.now() + 72 * 3_600_000).toISOString(),
    };
    const res = await http().post('/internal/family-invitations').send(mail).expect(200);
    expect(typeof res.body.sent).toBe('boolean');
    const users = await env.db.query('SELECT 1 FROM users WHERE email = $1', [to]);
    expect(users.rowCount).toBe(0);
    await http()
      .post('/internal/family-invitations')
      .send({ ...mail, code: 'abc' })
      .expect(400);
  });

  it("a role change revokes the user's existing ID tokens", async () => {
    const tutor = await registeredTutor();
    const firebase = app.get(FirebaseAuthService);
    await expect(firebase.verifyIdToken(tutor.token)).resolves.toBeDefined();

    const res = await http()
      .patch(`/users/${tutor.id}`)
      .set(ADMIN)
      .send({ role: 'STAFF' })
      .expect(200);
    expect(res.body.role).toBe('STAFF');

    await expect(firebase.verifyIdToken(tutor.token)).rejects.toMatchObject({
      code: 'auth/id-token-revoked',
    });
    const fresh = await signIn(tutor.email);
    expect(claimsOf(fresh.idToken)).toMatchObject({ role: 'STAFF', userId: tutor.id });
  });

  it('refuses to disable a Tutor who still owns an open Class (BR-CL-08)', async () => {
    const tutor = await registeredTutor();
    tutorsWithOpenClasses.add(tutor.id);
    const res = await http()
      .patch(`/users/${tutor.id}`)
      .set(ADMIN)
      .send({ status: 'DISABLED' })
      .expect(409);
    expect(res.body.openClassIds).toHaveLength(1);
    const row = await env.db.query('SELECT status FROM users WHERE id = $1', [tutor.id]);
    expect(row.rows[0].status).toBe('ACTIVE');
  });

  it('disables a Tutor without open Classes (sign-in blocked, sessions revoked) and re-enables', async () => {
    const tutor = await registeredTutor();
    await http().patch(`/users/${tutor.id}`).set(ADMIN).send({ status: 'DISABLED' }).expect(200);

    await expect(signIn(tutor.email)).rejects.toThrow(/USER_DISABLED/);
    await expect(app.get(FirebaseAuthService).verifyIdToken(tutor.token)).rejects.toBeDefined();

    await http().patch(`/users/${tutor.id}`).set(ADMIN).send({ status: 'ACTIVE' }).expect(200);
    await expect(signIn(tutor.email)).resolves.toBeDefined();
  });

  it('an Admin lists users by role and status', async () => {
    const tutor = await registeredTutor();
    const ids = async (query: object) =>
      (await http().get('/users').query(query).set(ADMIN).expect(200)).body.map(
        (u: { id: string }) => u.id,
      );
    expect(await ids({ role: 'TUTOR' })).toContain(tutor.id);
    expect(await ids({ role: 'PARENT' })).not.toContain(tutor.id);
    expect(await ids({ role: 'TUTOR', status: 'DISABLED' })).not.toContain(tutor.id);
    await http().patch(`/users/${tutor.id}`).set(ADMIN).send({ status: 'DISABLED' }).expect(200);
    expect(await ids({ role: 'TUTOR', status: 'DISABLED' })).toContain(tutor.id);
    await http().get('/users').set(TUTOR).expect(403);
    await http().get('/users').query({ role: 'OWNER' }).set(ADMIN).expect(400);
    // Only the given ids (the rows the Tutor review page shows).
    expect(await ids({ role: 'TUTOR', ids: `${tutor.id},${randomUUID()}` })).toEqual([tutor.id]);
    await http().get('/users').query({ ids: 'nope' }).set(ADMIN).expect(400);
  });

  it('only an Admin may administer users, and not their own account', async () => {
    const tutor = await registeredTutor();
    await http().get(`/users/${tutor.id}`).set(TUTOR).expect(403);
    await http().get(`/users/${tutor.id}`).set(ADMIN).expect(200);
    await http().patch(`/users/${tutor.id}`).set(TUTOR).send({ role: 'ADMIN' }).expect(403);
    await http().patch(`/users/${tutor.id}`).set(ADMIN).send({}).expect(400);
    // ADMIN comes only from ADMIN_EMAILS (ADR-0004): never granted here, and nothing is recorded.
    await http().patch(`/users/${tutor.id}`).set(ADMIN).send({ role: 'ADMIN' }).expect(400);
    const row = await env.db.query('SELECT role FROM users WHERE id = $1', [tutor.id]);
    expect(row.rows[0].role).toBe('TUTOR');
    await http()
      .patch(`/users/${ADMIN['x-user-id']}`)
      .set(ADMIN)
      .send({ status: 'DISABLED' })
      .expect(400);
  });

  /** Change records of one entity (ADR-0005), oldest first. */
  const changeRecords = async (entityId: string) =>
    (
      await env.db.query(
        `SELECT actor_id, actor_role, action, changes FROM audit_log
          WHERE entity_id = $1 ORDER BY occurred_at, id`,
        [entityId],
      )
    ).rows;

  it('Change records: registration, invitation, acceptance and admin changes; never the uid or email', async () => {
    const tutor = await registeredTutor();
    await http().patch(`/users/${tutor.id}`).set(ADMIN).send({ role: 'STAFF' }).expect(200);
    await http().patch(`/users/${tutor.id}`).set(TUTOR).send({ role: 'TUTOR' }).expect(403);

    const userRecords = await changeRecords(tutor.id);
    expect(userRecords.map((r) => [r.action, r.actor_id, r.actor_role])).toEqual([
      ['user.register', tutor.id, 'TUTOR'],
      ['user.update', ADMIN['x-user-id'], 'ADMIN'],
    ]);
    expect(userRecords[0].changes).toMatchObject({
      email: { to: '[personal]' },
      firebaseUid: { to: '[personal]' },
      role: { to: 'TUTOR' },
    });
    expect(userRecords[1].changes).toEqual({ role: { from: 'TUTOR', to: 'STAFF' } });

    const parentEmail = uniqueEmail('parent');
    const { body } = await invite(parentEmail).expect(201);
    const [created] = await changeRecords(body.invitationId);
    expect(created).toMatchObject({ action: 'invitation.create', actor_id: TUTOR['x-user-id'] });
    expect(created.changes.tokenHash).toEqual({ to: '[secret]' });
    expect((await accept(tokenOf(body.acceptUrl), parentEmail)).status).toBe(200);
    const parentRecords = await changeRecords(body.userId);
    expect(parentRecords.map((r) => [r.action, r.actor_id, r.actor_role])).toEqual([
      ['invitation.accept', body.userId, 'PARENT'],
    ]);
    expect(parentRecords[0].changes).toEqual({
      status: { from: 'PENDING', to: 'ACTIVE' },
      firebaseUid: { from: null, to: '[personal]' },
    });
    expect(JSON.stringify([...userRecords, created, ...parentRecords])).not.toContain(tutor.email);
  });
});
