/** Shared setup for student-service integration tests: a throwaway database from the real migrations. */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';
import { CurrentTutors } from '../src/students/class.client';

const PG = process.env.TEST_STUDENT_PG ?? 'postgresql://student:student@localhost:5432';

export const as = (role: string, id: string = randomUUID()) => ({
  'x-user-id': id,
  'x-user-role': role,
});

/**
 * Stands in for class-service's "who teaches this Student now" (docs/08 P1). Nobody, unless a
 * test says otherwise, so a Tutor changes the Students they added, as before P1.
 */
export class FakeCurrentTutors extends CurrentTutors {
  readonly now = new Map<string, string[]>();
  async of(studentId: string): Promise<string[]> {
    return this.now.get(studentId) ?? [];
  }
}

export interface TestDb {
  db: Pool;
  close(): Promise<void>;
}

/**
 * Creates the database, applies every migration and points DATABASE_URL at it. `seed` runs just
 * before the migration named `seed.before`, to check that a migration moves existing data.
 */
export async function createTestDb(
  prefix: string,
  seed?: { before: string; run: (db: Pool) => Promise<void> },
): Promise<TestDb> {
  const name = `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const admin = new Pool({ connectionString: `${PG}/student_db` });
  await admin.query(`CREATE DATABASE ${name}`);
  const db = new Pool({ connectionString: `${PG}/${name}` });
  const migrations = join(__dirname, '../prisma/migrations');
  for (const dir of readdirSync(migrations)
    .filter((d) => /^\d+_/.test(d))
    .sort()) {
    if (seed && dir === seed.before) await seed.run(db);
    await db.query(readFileSync(join(migrations, dir, 'migration.sql'), 'utf8'));
  }
  process.env.DATABASE_URL = `${PG}/${name}`;
  delete process.env.RABBITMQ_URL;
  delete process.env.BILLING_SERVICE_URL;
  return {
    db,
    async close() {
      await db.end();
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}
