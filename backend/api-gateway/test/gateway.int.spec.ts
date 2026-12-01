/**
 * Integration tests for #8 against the Firebase Auth emulator, Redis, and fake
 * downstream services:
 *   docker compose up -d redis && pnpm emulators   # in another terminal
 *   pnpm --filter @tms/api-gateway test:int
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import request from 'supertest';

const EMULATOR = process.env.TEST_AUTH_EMULATOR ?? '127.0.0.1:9099';
const PROJECT = 'demo-tms';
const REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379';
const SERVICES = ['identity', 'student', 'class', 'schedule', 'billing', 'audit', 'tutor'] as const;
/** Every byte value, a few times over: a binary body must cross the proxy unchanged. */
const BINARY = Buffer.concat([
  Buffer.from('%PDF-1.4\n'),
  ...Array.from({ length: 64 }, (_, i) =>
    Buffer.from(Array.from({ length: 256 }, (_, b) => (b + i) % 256)),
  ),
]);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Seen {
  service: string;
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

async function emulator(path: string, body: unknown) {
  const res = await fetch(`http://${EMULATOR}/identitytoolkit.googleapis.com/v1/${path}?key=fake`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: ${await res.text()}`);
  return (await res.json()) as { idToken: string; localId: string };
}

/** Signs in with the emulator's fake Google. */
function google(email: string, emailVerified = true) {
  const idp = JSON.stringify({ sub: `google-${email}`, email, email_verified: emailVerified });
  return emulator('accounts:signInWithIdp', {
    postBody: `id_token=${encodeURIComponent(idp)}&providerId=google.com`,
    requestUri: 'http://localhost',
    returnSecureToken: true,
    returnIdpCredential: true,
  });
}

/** An unsigned token like the emulator issues, with arbitrary claims (forged / expired). */
function craftToken(claims: Record<string, unknown>) {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT,
    auth_time: now,
    iat: now,
    exp: now + 3600,
    sub: 'no-such-user',
    user_id: 'no-such-user',
    ...claims,
  })}.`;
}

describe('API gateway (#8)', () => {
  const seen: Seen[] = [];
  const upstreams: Server[] = [];
  const firebaseAuth = () => getAuth(getApps()[0] ?? initializeApp({ projectId: PROJECT }));

  async function bootGateway(env: Record<string, string>) {
    Object.assign(process.env, env);
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = moduleRef.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    return app;
  }

  /** An emulator account with (optionally) the userId + role claims Identity would set. */
  async function account(claims?: { role: string }) {
    const email = `gw.${randomUUID().slice(0, 8)}@example.com`;
    const created = await google(email);
    const userId = randomUUID();
    if (claims)
      await firebaseAuth().setCustomUserClaims(created.localId, { userId, role: claims.role });
    const { idToken } = await google(email);
    return { uid: created.localId, userId, idToken };
  }

  let app: INestApplication;

  beforeAll(async () => {
    process.env.FIREBASE_AUTH_EMULATOR_HOST = EMULATOR;
    process.env.FIREBASE_PROJECT_ID = PROJECT;
    const urls: Record<string, string> = {};
    for (const service of SERVICES) {
      const server = createServer((req, res) => {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          seen.push({ service, method: req.method!, path: req.url!, headers: req.headers, body });
          if (req.url!.endsWith('/file')) {
            // A stored file, as tutor-service sends a credential's scan.
            res.writeHead(200, {
              'content-type': 'application/pdf',
              'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent('bằng.pdf')}`,
              'content-length': String(BINARY.length),
            });
            return void res.end(BINARY);
          }
          res.writeHead(200, { 'content-type': 'application/json', 'x-upstream': service });
          res.end(JSON.stringify({ service }));
        });
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      upstreams.push(server);
      urls[`${service.toUpperCase()}_SERVICE_URL`] =
        `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    }
    app = await bootGateway({
      ...urls,
      REDIS_URL,
      RATE_LIMIT_PREFIX: `rl-test-${randomUUID()}`,
      RATE_LIMIT_IP_PER_MINUTE: '1000',
      RATE_LIMIT_USER_PER_MINUTE: '1000',
    });
  });

  afterAll(async () => {
    await app?.close();
    for (const s of upstreams) await new Promise((r) => s.close(r));
    await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT}/accounts`, {
      method: 'DELETE',
    });
  });

  const http = () => request(app.getHttpServer());
  const last = () => seen[seen.length - 1];

  it('rejects a missing, junk, forged or expired token with 401', async () => {
    const before = seen.length;
    await http().get('/api/users/me').expect(401);
    await http().get('/api/users/me').set('authorization', 'Bearer junk').expect(401);
    const forged = craftToken({ userId: randomUUID(), role: 'ADMIN' }); // account does not exist
    await http().get('/api/users/me').set('authorization', `Bearer ${forged}`).expect(401);
    const { uid } = await account({ role: 'TUTOR' });
    const now = Math.floor(Date.now() / 1000);
    const expired = craftToken({
      sub: uid,
      user_id: uid,
      iat: now - 7200,
      auth_time: now - 7200,
      exp: now - 3600,
    });
    await http().get('/api/users/me').set('authorization', `Bearer ${expired}`).expect(401);
    expect(seen.length).toBe(before); // nothing reached a service
  });

  it('accepts a password account only once its e-mail is verified, whatever its claims (ADR-0004)', async () => {
    const before = seen.length;
    const email = `pw.${randomUUID().slice(0, 8)}@example.com`;
    const credentials = { email, password: 'secret123', returnSecureToken: true };
    const { localId } = await emulator('accounts:signUp', credentials);
    await firebaseAuth().setCustomUserClaims(localId, { userId: randomUUID(), role: 'ADMIN' });
    const unproven = await emulator('accounts:signInWithPassword', credentials);
    await http().get('/api/users').set('authorization', `Bearer ${unproven.idToken}`).expect(401);

    const unverified = await google(`uv.${randomUUID().slice(0, 8)}@example.com`, false);
    await http()
      .post('/api/auth/register')
      .set('authorization', `Bearer ${unverified.idToken}`)
      .expect(401);
    // No e-mail at all.
    const anonymous = await emulator('accounts:signUp', { returnSecureToken: true });
    await http()
      .get('/api/users/me')
      .set('authorization', `Bearer ${anonymous.idToken}`)
      .expect(401);
    expect(seen.length).toBe(before);

    // The person opened the verification link: a new token says so.
    await firebaseAuth().updateUser(localId, { emailVerified: true });
    const { idToken } = await emulator('accounts:signInWithPassword', credentials);
    await http().get('/api/users').set('authorization', `Bearer ${idToken}`).expect(200);

    process.env.AUTH_SIGN_IN_PROVIDERS = 'google.com'; // Google only
    try {
      await http().get('/api/users').set('authorization', `Bearer ${idToken}`).expect(401);
    } finally {
      delete process.env.AUTH_SIGN_IN_PROVIDERS;
    }
  });

  it('rejects a revoked token with 401', async () => {
    const user = await account({ role: 'TUTOR' });
    await http().get('/api/users/me').set('authorization', `Bearer ${user.idToken}`).expect(200);
    await wait(1100); // revocation is compared in whole seconds
    await firebaseAuth().revokeRefreshTokens(user.uid);
    await http().get('/api/users/me').set('authorization', `Bearer ${user.idToken}`).expect(401);
  });

  it('forwards the userId claim (not the Firebase uid) and overwrites spoofed identity headers', async () => {
    const user = await account({ role: 'TUTOR' });
    const correlationId = randomUUID();
    const res = await http()
      .get('/api/students?status=ACTIVE')
      .set('authorization', `Bearer ${user.idToken}`)
      .set('x-user-id', randomUUID())
      .set('x-user-role', 'ADMIN')
      .set('x-correlation-id', correlationId)
      .expect(200);
    expect(res.headers['x-upstream']).toBe('student');
    expect(res.headers['x-correlation-id']).toBe(correlationId);
    const got = last();
    expect(got).toMatchObject({ service: 'student', path: '/students?status=ACTIVE' });
    expect(got.headers['x-user-id']).toBe(user.userId);
    expect(got.headers['x-user-id']).not.toBe(user.uid);
    expect(got.headers['x-user-role']).toBe('TUTOR');
    expect(got.headers['x-correlation-id']).toBe(correlationId);
    expect(got.headers.authorization).toBeUndefined(); // services rely on X-User-*, not the token
  });

  it('forwards a STAFF role claim (docs/08 C2); the services decide what Staff may do', async () => {
    const staff = await account({ role: 'STAFF' });
    await http()
      .get('/api/billing/payroll/runs')
      .set('authorization', `Bearer ${staff.idToken}`)
      .expect(200);
    expect(last()).toMatchObject({ service: 'billing', path: '/billing/payroll/runs' });
    expect(last().headers['x-user-id']).toBe(staff.userId);
    expect(last().headers['x-user-role']).toBe('STAFF');
  });

  it('requires the role claims, except on register (which gets the token, not X-User-*)', async () => {
    const fresh = await account(); // signed up in Firebase, not registered with Identity yet
    await http().get('/api/users/me').set('authorization', `Bearer ${fresh.idToken}`).expect(403);
    await http()
      .post('/api/auth/register')
      .set('authorization', `Bearer ${fresh.idToken}`)
      .expect(200);
    expect(last()).toMatchObject({ service: 'identity', method: 'POST', path: '/auth/register' });
    expect(last().headers.authorization).toBe(`Bearer ${fresh.idToken}`);
    expect(last().headers['x-user-id']).toBeUndefined();
  });

  it('invitation accept needs a Google sign-in and passes the token on, body intact', async () => {
    await http().post('/api/auth/invitations/tok123/accept').expect(401);
    const invitee = await account(); // no role yet
    await http()
      .post('/api/auth/invitations/tok123/accept')
      .set('authorization', `Bearer ${invitee.idToken}`)
      .set('x-user-id', randomUUID()) // spoofing attempt
      .send({ hello: 'there' })
      .expect(200);
    expect(last()).toMatchObject({ service: 'identity', path: '/auth/invitations/tok123/accept' });
    expect(JSON.parse(last().body)).toEqual({ hello: 'there' });
    expect(last().headers.authorization).toBe(`Bearer ${invitee.idToken}`);
    expect(last().headers['x-user-id']).toBeUndefined();
  });

  it('routes path exceptions to the owning service', async () => {
    const { idToken } = await account({ role: 'PARENT' });
    const auth = { authorization: `Bearer ${idToken}` };
    expect((await http().get('/api/students/1/classes').set(auth)).headers['x-upstream']).toBe(
      'class',
    );
    expect((await http().get('/api/students/1/attendance').set(auth)).headers['x-upstream']).toBe(
      'schedule',
    );
    expect((await http().get('/api/billing/invoices').set(auth)).headers['x-upstream']).toBe(
      'billing',
    );
  });

  it('hides /internal, answers 501 outside the MVP and 404 for unknown paths', async () => {
    const { idToken } = await account({ role: 'ADMIN' });
    const auth = { authorization: `Bearer ${idToken}` };
    await http().get('/api/internal/students/1').set(auth).expect(404);
    await http().post('/api/internal/invitations').expect(404);
    await http().get('/api/notifications/me').set(auth).expect(501);
    await http().get('/api/nope').set(auth).expect(404);
  });

  it('forwards public search without a token as a guest (docs/10), never a spoofed identity', async () => {
    for (const path of ['/classes/catalog?subject=to', '/tutors/directory', '/price-list']) {
      await http()
        .get(`/api${path}`)
        .set('x-user-id', randomUUID())
        .set('x-user-role', 'ADMIN')
        .expect(200);
      expect(last().path).toBe(path);
      expect(last().headers['x-user-id']).toBeUndefined();
      expect(last().headers['x-user-role']).toBeUndefined();
    }
    const id = randomUUID();
    await http().get(`/api/tutors/directory/${id}`).expect(200);
    expect(last().service).toBe('tutor');
    // Only reading is public; anything else still needs a token.
    await http().post('/api/price-list').expect(401);
    await http().get('/api/classes').expect(401);
    await http().get('/api/tutors/me').expect(401);
  });

  it('authenticates a caller with a token on the public search as usual', async () => {
    const { userId, idToken } = await account({ role: 'PARENT' });
    await http().get('/api/classes/catalog').set('authorization', `Bearer ${idToken}`).expect(200);
    expect(last().headers['x-user-id']).toBe(userId);
    expect(last().headers['x-user-role']).toBe('PARENT');
    await http().get('/api/classes/catalog').set('authorization', 'Bearer junk').expect(401);
  });

  it('treats a signed-in account without a role as a guest on the public search', async () => {
    const pending = await account(); // mid-registration: no role yet
    const auth = { authorization: `Bearer ${pending.idToken}` };
    await http().get('/api/tutors/directory').set(auth).expect(200);
    expect(last().headers['x-user-id']).toBeUndefined();
    expect(last().headers['x-user-role']).toBeUndefined();
    // Anything that is not public search still needs a role.
    await http().get('/api/classes').set(auth).expect(403);
  });

  it('answers 502 when the service is down', async () => {
    const { idToken } = await account({ role: 'TUTOR' });
    const billing = upstreams[SERVICES.indexOf('billing')];
    await new Promise((r) => billing.close(r));
    await http().get('/api/billing/invoices').set('authorization', `Bearer ${idToken}`).expect(502);
  });

  it('streams a credential file byte for byte, its name readable by the frontend', async () => {
    const { idToken } = await account({ role: 'ADMIN' });
    const res = await http()
      .get(`/api/tutors/${randomUUID()}/credentials/${randomUUID()}/file`)
      .set('authorization', `Bearer ${idToken}`)
      .set('origin', 'http://localhost:5173')
      .buffer(true)
      .parse((r, done) => {
        const parts: Buffer[] = [];
        r.on('data', (c: Buffer) => parts.push(c));
        r.on('end', () => done(null, Buffer.concat(parts)));
      })
      .expect(200);
    expect(last().service).toBe('tutor');
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(Buffer.compare(res.body as Buffer, BINARY)).toBe(0);
    expect(res.headers['content-disposition']).toContain("filename*=UTF-8''b%E1%BA%B1ng.pdf");
    // Without this, fetch() in the browser cannot read the file name (cross-origin API).
    expect(res.headers['access-control-expose-headers']).toContain('content-disposition');
  });

  it('answers CORS preflight for the frontend origin', async () => {
    const res = await http()
      .options('/api/users/me')
      .set('origin', 'http://localhost:5173')
      .set('access-control-request-method', 'GET');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });
});

describe('API gateway rate limiting (#8)', () => {
  it('returns 429 with Retry-After once an IP exceeds its per-minute budget', async () => {
    Object.assign(process.env, {
      REDIS_URL,
      RATE_LIMIT_PREFIX: `rl-test-${randomUUID()}`,
      RATE_LIMIT_IP_PER_MINUTE: '3',
    });
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = moduleRef.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 4; i++)
        statuses.push((await request(app.getHttpServer()).get('/api/users/me')).status);
      expect(statuses).toEqual([401, 401, 401, 429]);
      const limited = await request(app.getHttpServer()).get('/api/users/me');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    } finally {
      await app.close();
    }
  });

  it('limits guests of the public search more tightly, per IP (docs/10)', async () => {
    Object.assign(process.env, {
      REDIS_URL,
      RATE_LIMIT_PREFIX: `rl-test-${randomUUID()}`,
      RATE_LIMIT_IP_PER_MINUTE: '100',
      RATE_LIMIT_GUEST_PER_MINUTE: '2',
      CLASS_SERVICE_URL: 'http://127.0.0.1:9', // nothing listens: 502 once past the limit
    });
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = moduleRef.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 3; i++)
        statuses.push((await request(app.getHttpServer()).get('/api/classes/catalog')).status);
      expect(statuses.slice(0, 2).every((s) => s !== 429)).toBe(true);
      expect(statuses[2]).toBe(429);
      // A signed-in route is not counted against the guest budget.
      expect((await request(app.getHttpServer()).get('/api/users/me')).status).toBe(401);
    } finally {
      await app.close();
      delete process.env.RATE_LIMIT_GUEST_PER_MINUTE;
    }
  });
});
