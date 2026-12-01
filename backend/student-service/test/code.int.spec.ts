/**
 * Student code HS.<YY><XXX> (docs/11 §2, S2): drawn when a record is created, backfilled for the
 * records that existed before, found by the search, copied to the account for identity-service;
 * and the centre's "Xem thông tin" of a Student's or Parent's account (docs/11 §8).
 *   docker compose up -d postgres && pnpm --filter @tms/student-service test:int
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { yearDigits } from '@tms/contracts';
import { CurrentTutors } from '../src/students/class.client';
import { as, createTestDb, FakeCurrentTutors, type TestDb } from './support';

const OLD_STUDENT = randomUUID();
const OLD_USER = randomUUID();
const PARENT_USER = randomUUID();
const adultDob = `${new Date().getFullYear() - 20}-01-01`;

jest.setTimeout(30_000);

describe('Student code (docs/11 §2)', () => {
  let env: TestDb;
  let app: INestApplication;
  const staff = as('STAFF');

  beforeAll(async () => {
    env = await createTestDb('student_code_it', {
      before: '20261202000000_student_code',
      run: async (db) => {
        const parentId = randomUUID();
        await db.query(
          `INSERT INTO students (id, user_id, full_name, dob, payer, created_at, updated_at)
           VALUES ($1, $2, 'Trần Cũ', '2010-05-05', 'PRIMARY_PARENT', '2025-03-01T00:00:00Z', now())`,
          [OLD_STUDENT, OLD_USER],
        );
        await db.query(
          `INSERT INTO parents (id, user_id, full_name, phone, email, created_by, created_at, updated_at)
           VALUES ($1, $2, 'Trần Mẹ', '0901234567', 'me@example.com', $2, now(), now())`,
          [parentId, PARENT_USER],
        );
        await db.query(
          `INSERT INTO student_parents (student_id, parent_id, is_primary) VALUES ($1, $2, true)`,
          [OLD_STUDENT, parentId],
        );
      },
    });
    const { AppModule } = await import('../src/app.module');
    app = (
      await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(CurrentTutors)
        .useValue(new FakeCurrentTutors())
        .compile()
    ).createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await env?.close();
  });

  const http = () => request(app.getHttpServer());

  it('a new Student gets a code of this year, different from the others', async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const { body } = await http()
        .post('/students')
        .set(staff)
        .send({
          fullName: `Học sinh ${i}`,
          dob: adultDob,
          payer: 'SELF',
          email: `hs${i}@example.com`,
          parents: [],
        })
        .expect(201);
      expect(body.code).toMatch(new RegExp(`^HS\\.${yearDigits(new Date())}\\d{3}$`));
      codes.add(body.code);
    }
    expect(codes.size).toBe(3);
  });

  it('the backfill numbered the old records by their year, and told identity-service', async () => {
    const { body } = await http().get(`/students/${OLD_STUDENT}`).set(staff).expect(200);
    expect(body.code).toMatch(/^HS\.25\d{3}$/);
    const { rows } = await env.db.query(
      `SELECT payload->'data' AS d FROM outbox_events WHERE event_type = 'FamilyContactChanged'
        AND payload->'data'->>'userId' = $1`,
      [OLD_USER],
    );
    expect(rows.at(-1).d).toMatchObject({ role: 'STUDENT', code: body.code });

    const found = await http().get('/students').query({ q: body.code }).set(staff).expect(200);
    expect(found.body.items.map((s: { id: string }) => s.id)).toEqual([OLD_STUDENT]);
  });

  it('"Xem thông tin" of an account: the Student record, or the Parent with their children', async () => {
    const student = await http().get(`/students/accounts/${OLD_USER}`).set(staff).expect(200);
    expect(student.body).toMatchObject({ role: 'STUDENT', student: { id: OLD_STUDENT } });
    const parent = await http()
      .get(`/students/accounts/${PARENT_USER}`)
      .set(as('ADMIN'))
      .expect(200);
    expect(parent.body).toMatchObject({
      role: 'PARENT',
      parent: { fullName: 'Trần Mẹ', phone: '0901234567', email: 'me@example.com' },
      children: [{ id: OLD_STUDENT, isPrimary: true, code: student.body.student.code }],
    });
    await http().get(`/students/accounts/${randomUUID()}`).set(staff).expect(404);
    await http().get(`/students/accounts/${OLD_USER}`).set(as('TUTOR')).expect(403);
  });
});
