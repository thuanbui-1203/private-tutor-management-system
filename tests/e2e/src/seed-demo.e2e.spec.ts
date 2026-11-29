/**
 * P7 of the centre model (docs/08 §6): `pnpm seed:demo` builds the whole demo story on a fresh
 * stack, through the gateway like a real user, and a second run changes nothing. The story is then
 * read back the way the demo shows it, including the centre console Staff land on.
 */
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { GATEWAY, signedIn, type Client, type Json } from './support';

const EMULATOR_HOST = (process.env.E2E_EMULATOR ?? 'http://127.0.0.1:29099').replace(
  /^https?:\/\//,
  '',
);

/**
 * Runs the seed as its own process. Not spawnSync: a blocked event loop cannot see the gateway
 * close this process's idle keep-alive sockets, and the next request would reuse a dead one.
 */
function seed(): Promise<string> {
  return new Promise((done, fail) => {
    execFile(
      process.execPath,
      [resolve(__dirname, '../../../scripts/seed-demo.mjs')],
      {
        env: { ...process.env, DEMO_GATEWAY: GATEWAY, FIREBASE_AUTH_EMULATOR_HOST: EMULATOR_HOST },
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
});
