/** Shared setup for class-service integration tests: a throwaway database from the real migrations. */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

const PG = process.env.TEST_CLASS_PG ?? 'postgresql://class:class@localhost:5432';

export const as = (role: string, id: string = randomUUID()) => ({
  'x-user-id': id,
  'x-user-role': role,
});

/**
 * Who creates a test Class: a Tutor's Class takes the centre's listed price (docs/08 C10), so a
 * fixture with its own fee is created by an Admin for that Tutor; anyone else creates it as is.
 */
export const creator = (owner: Record<string, string>) =>
  owner['x-user-role'] === 'TUTOR'
    ? { headers: as('ADMIN'), body: { tutorId: owner['x-user-id'] } }
    : { headers: owner, body: {} };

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
  const admin = new Pool({ connectionString: `${PG}/class_db` });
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
  // BR-TU-01 has its own test; the others are about enrollment, not Tutor verification.
  process.env.REQUIRE_VERIFIED_TUTOR = 'false';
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
