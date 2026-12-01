/** Shared setup for tutor-service integration tests: a throwaway database from the real migrations. */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

const PG = process.env.TEST_TUTOR_PG ?? 'postgresql://tutor:tutor@localhost:5432';

export const as = (role: string, id: string = randomUUID()) => ({
  'x-user-id': id,
  'x-user-role': role,
});

export interface TestDb {
  db: Pool;
  close(): Promise<void>;
}

/**
 * Creates the database, applies every migration and points DATABASE_URL at it. `beforeMigration`
 * runs against the database just before the named migration, to seed rows that existed then.
 */
export async function createTestDb(
  prefix: string,
  beforeMigration: Record<string, (db: Pool) => Promise<void>> = {},
): Promise<TestDb> {
  const name = `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const admin = new Pool({ connectionString: `${PG}/tutor_db` });
  await admin.query(`CREATE DATABASE ${name}`);
  const db = new Pool({ connectionString: `${PG}/${name}` });
  const migrations = join(__dirname, '../prisma/migrations');
  for (const dir of readdirSync(migrations)
    .filter((d) => /^\d+_/.test(d))
    .sort()) {
    await beforeMigration[dir]?.(db);
    await db.query(readFileSync(join(migrations, dir, 'migration.sql'), 'utf8'));
  }
  process.env.DATABASE_URL = `${PG}/${name}`;
  delete process.env.RABBITMQ_URL;
  process.env.NODE_ENV = 'test';
  return {
    db,
    async close() {
      await db.end();
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}

/** An applicant's CV (docs/11 §4): a credential of kind CV with a small PDF. */
export const cvCredential = () => ({
  kind: 'CV',
  title: 'CV',
  issuer: 'Tự khai',
  country: 'VN',
  file: {
    name: 'cv.pdf',
    contentBase64: Buffer.from('%PDF-1.4\nso yeu ly lich\n%%EOF\n').toString('base64'),
  },
});

/**
 * Takes a submitted applicant through recruitment up to the hire (docs/11 §4): CV round, the
 * invitation, both rounds passed. `post` sends as an Admin and expects 200.
 */
export async function recruit(post: (path: string, body: object) => Promise<unknown>, id: string) {
  const day = 86_400_000;
  await post(`/tutors/${id}/recruitment/cv`, {});
  await post(`/tutors/${id}/recruitment/invite`, {
    interviewAt: new Date(Date.now() + day).toISOString(),
    trialAt: new Date(Date.now() + 2 * day).toISOString(),
    trialSubject: 'Toán',
  });
  for (const round of ['INTERVIEW', 'TRIAL'])
    await post(`/tutors/${id}/recruitment/results`, { round, result: 'PASSED' });
}
