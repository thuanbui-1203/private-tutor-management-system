/**
 * P7 of the centre model (docs/08 §6): `pnpm seed:demo` builds the whole demo story on a fresh
 * stack, through the gateway like a real user, and a second run changes nothing. The story is then
 * read back the way the demo shows it, including the centre console Staff land on.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client, GATEWAY, signedIn, type Json } from './support';

const EMULATOR_HOST = (process.env.E2E_EMULATOR ?? 'http://127.0.0.1:29099').replace(
  /^https?:\/\//,
  '',
);

/**
 * Runs the seed as its own process. Not spawnSync: a blocked event loop cannot see the gateway
 * close this process's idle keep-alive sockets, and the next request would reuse a dead one.
 */
function seed(args: string[] = [], env: Record<string, string> = {}): Promise<string> {
  return new Promise((done, fail) => {
    execFile(
      process.execPath,
      [resolve(__dirname, '../../../scripts/seed-demo.mjs'), ...args],
      {
        env: {
          ...process.env,
          DEMO_GATEWAY: GATEWAY,
          FIREBASE_AUTH_EMULATOR_HOST: EMULATOR_HOST,
          ...env,
        },
        encoding: 'utf8',
        timeout: 10 * 60_000,
        maxBuffer: 10 * 1024 * 1024,
      },
      (err, stdout, stderr) =>
        err ? fail(new Error(`seed:demo failed\n${stdout}\n${stderr}`)) : done(stdout),
    );
  });
}

const ok = (r: { status: number; body: Json }, what: string) => {
  if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

describe('End-to-end: the demo data (docs/08 P7)', () => {
  let staff: Client;

  test(
    'seed:demo builds the centre story; running it again creates nothing',
    async () => {
      const first = await seed();
      expect(first).toContain('Done.');
      staff = await signedIn('giaovu@tms.demo');
      expect(ok(await staff.get('/users/me'), 'staff me').role).toBe('STAFF');

      // Linh signed up herself, her mother is linked as primary Parent; the request ended enrolled.
      const trang = await signedIn('ph.trang@tms.demo');
      const [linh] = ok(await trang.get('/parents/me/children'), 'children');
      expect(linh).toMatchObject({ fullName: 'Đỗ Khánh Linh' });
      const [request] = ok(await trang.get(`/learning-requests?studentId=${linh.id}`), 'requests');
      expect(request.status).toBe('ENROLLED');
      expect(request.steps.map((s: Json) => s.to)).toEqual([
        'SUBMITTED',
        'MATCHING',
        'PROPOSED',
        'PROPOSED',
        'TRIAL_SCHEDULED',
        'TRIAL_DONE',
        'ENROLLED',
      ]);
      // The trial cost the family nothing; the regular enrollment fee is paid.
      const invoices = ok(await staff.get(`/billing/invoices?studentId=${linh.id}`), 'invoices');
      expect(invoices).toEqual([expect.objectContaining({ kind: 'ENROLLMENT', status: 'PAID' })]);
      // The graded assignment and the approved leave request.
      const todo = ok(await trang.get(`/academic/students/${linh.id}/todo`), 'todo');
      expect(todo.done).toEqual([expect.objectContaining({ status: 'GRADED', score: 8.5 })]);
      const leave = ok(await trang.get(`/leave-requests?studentId=${linh.id}`), 'leave');
      expect(leave).toEqual([expect.objectContaining({ status: 'ACCEPTED', late: false })]);

      // An confirmed her Session; the rating of the Tutor waits for Staff.
      const an = await signedIn('hs.an@tms.demo');
      const anId = ok(await an.get('/students/me'), 'an').id;
      const confirmations = ok(await an.get(`/session-confirmations?studentId=${anId}`), 'conf');
      expect(confirmations).toEqual([expect.objectContaining({ status: 'CONFIRMED' })]);
      const ratings = ok(await staff.get('/tutor-ratings?status=PENDING'), 'ratings');
      expect(ratings).toEqual(expect.arrayContaining([expect.objectContaining({ score: 5 })]));

      const again = await seed();
      expect(again).toContain('Part 1 already there');
      expect(again).toContain('Part 2 already there');
      expect(ok(await trang.get(`/learning-requests?studentId=${linh.id}`), 'again')).toHaveLength(
        1,
      );
    },
    15 * 60_000,
  );

  test('the centre console counts what the demo left for Staff; Tutors get 403', async () => {
    const requests = ok(await staff.get('/learning-requests/dashboard'), 'requests');
    expect(requests.waitingForMatch).toBeGreaterThanOrEqual(1); // An's English request
    expect(requests.waiting.map((r: Json) => r.studentName)).toContain('Trần Bảo An');
    const sessions = ok(await staff.get('/sessions/dashboard'), 'sessions');
    expect(sessions.pendingRatings).toBeGreaterThanOrEqual(1);
    const tutors = ok(await staff.get('/tutors/dashboard'), 'tutors');
    expect(tutors.waitingReview).toBeGreaterThanOrEqual(1); // Cô Ngọc
    expect(tutors.waiting.map((t: Json) => t.displayName)).toContain('Cô Ngô Bích Ngọc');
    const invoices = ok(await staff.get('/billing/invoices/dashboard'), 'invoices');
    expect(invoices.awaitingPayment).toBeGreaterThanOrEqual(1); // Gia Bảo's unpaid fee

    const tutor = await signedIn('gv.hanh@tms.demo');
    for (const path of [
      '/learning-requests/dashboard',
      '/sessions/dashboard',
      '/tutors/dashboard',
      '/billing/invoices/dashboard',
    ])
      expect({ path, status: (await tutor.get(path)).status }).toEqual({ path, status: 403 });
  });

  /**
   * `--password` runs the code of `--real` (the VPS: e-mail + password accounts made by
   * firebase-admin, a reviewer disabled at the end) against the Auth emulator (docs/09).
   */
  describe('password mode (the --real code, on the emulator)', () => {
    const owner = { 'content-type': 'application/json', authorization: 'Bearer owner' };
    const admin = (path: string, body: unknown) =>
      fetch(`http://${EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/projects/demo-tms/${path}`, {
        method: 'POST',
        headers: owner,
        body: JSON.stringify(body),
      }).then((r) => r.json() as Promise<Json>);
    const lookup = async (email: string) =>
      ((await admin('accounts:lookup', { email: [email] })).users ?? [])[0] as Json | undefined;
    const withPassword = async (email: string, password: string) => {
      const r = await fetch(
        `http://${EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true }),
        },
      );
      const body = (await r.json()) as Json;
      return { status: r.status, client: new Client(body.idToken, email), body };
    };
    const dir = mkdtempSync(join(tmpdir(), 'tms-seed-'));
    const file = join(dir, 'demo-passwords.txt');
    const first = `first-${Math.random().toString(36).slice(2)}-password`;
    const second = `second-${Math.random().toString(36).slice(2)}-password`;

    test(
      'restores accounts the database outlived with their data, resets passwords, retires the reviewer',
      async () => {
        const trang = await signedIn('ph.trang@tms.demo');
        const [linh] = ok(await trang.get('/parents/me/children'), 'children');
        const anId = ok(await (await signedIn('hs.an@tms.demo')).get('/students/me'), 'an').id;
        // The Firebase accounts go; Identity and every service keep their rows (the VPS case).
        const gone = ['ph.trang@tms.demo', 'hs.an@tms.demo', 'gv.minh@tms.demo', 'ph.hoa@tms.demo'];
        for (const email of gone) {
          const u = await lookup(email);
          if (u) await admin('accounts:delete', { localId: u.localId });
          expect(await lookup(email)).toBeUndefined();
        }
        // Another secret in the file is kept (rotate-demo-passwords.mjs writes admin@tms.local's).
        writeFileSync(file, 'admin@tms.local: keep-me\n*@tms.demo: old\n');

        const out = await seed(['--password'], { DEMO_PASSWORD: first, DEMO_PASSWORD_FILE: file });
        expect(out).toContain('Part 1 already there');
        expect(out).toContain('Part 2 already there');
        expect(out).toContain('signed up again');
        expect(readFileSync(file, 'utf8')).toBe(`admin@tms.local: keep-me\n*@tms.demo: ${first}\n`);

        // Each account is back with its role and its old data, verified, with the password.
        for (const email of gone) {
          expect(await lookup(email)).toMatchObject({ emailVerified: true });
        }
        const parent = (await withPassword('ph.trang@tms.demo', first)).client;
        expect(ok(await parent.get('/users/me'), 'me').role).toBe('PARENT');
        expect(ok(await parent.get('/parents/me/children'), 'children')).toEqual([
          expect.objectContaining({ id: linh.id }),
        ]);
        const an = (await withPassword('hs.an@tms.demo', first)).client;
        expect(ok(await an.get('/students/me'), 'an').id).toBe(anId);
        const minh = (await withPassword('gv.minh@tms.demo', first)).client;
        expect(ok(await minh.get('/users/me'), 'minh').role).toBe('TUTOR');
        const staffPw = (await withPassword('giaovu@tms.demo', first)).client;
        expect(ok(await staffPw.get('/users/me'), 'staff').role).toBe('STAFF');

        // No standing extra Admin: the reviewer is disabled and has no claims any more.
        const reviewer = await lookup('reviewer@tms.demo');
        expect(reviewer).toMatchObject({ disabled: true });
        expect(reviewer.customAttributes ?? '{}').not.toContain('ADMIN');
        expect((await withPassword('reviewer@tms.demo', first)).status).toBe(400);

        // A second run with a new password: nothing new, the passwords are reset.
        const again = await seed(['--password'], {
          DEMO_PASSWORD: second,
          DEMO_PASSWORD_FILE: file,
        });
        expect(again).not.toContain('signed up again');
        expect((await withPassword('ph.trang@tms.demo', first)).status).toBe(400);
        const later = (await withPassword('ph.trang@tms.demo', second)).client;
        expect(ok(await later.get('/parents/me/children'), 'children')).toHaveLength(1);
        expect(
          ok(await later.get(`/learning-requests?studentId=${linh.id}`), 'requests'),
        ).toHaveLength(1);
        expect((await lookup('reviewer@tms.demo')).disabled).toBe(true);
        expect(readFileSync(file, 'utf8')).toContain(`*@tms.demo: ${second}`);
      },
      10 * 60_000,
    );

    test('--real refuses the emulator, a local gateway or a missing gateway', async () => {
      const refused = (env: Record<string, string>) =>
        seed(['--real'], { DEMO_PASSWORD_FILE: join(dir, 'never.txt'), ...env }).then(
          () => '',
          (err: Error) => err.message,
        );
      expect(await refused({})).toContain('unset FIREBASE_AUTH_EMULATOR_HOST');
      expect(await refused({ FIREBASE_AUTH_EMULATOR_HOST: '' })).toContain(
        'refuses a local gateway',
      );
      // Nothing was written: it stops before any account or password.
      expect(existsSync(join(dir, 'never.txt'))).toBe(false);
    });
  });
});
