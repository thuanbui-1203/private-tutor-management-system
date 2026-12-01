/**
 * SessionChanged backfill (docs/08 §4.1, P3): the migration publishes the state of every Session
 * the catalog and the Tutor directory need, for Sessions that existed before the event did.
 *   docker compose up -d postgres && pnpm --filter @tms/schedule-service test:int
 */
import { randomUUID } from 'node:crypto';
import { parseEvent } from '@tms/contracts';
import type { Pool } from 'pg';
import { createTestDb, type TestDb } from './support';

const HOUR = 3_600_000;
const BACKFILL = '20261129100000_session_changed_backfill';
const FOR_BILLING = '20261202000000_session_times_for_billing';

describe('Schedule: SessionChanged backfill migration (docs/08 P3)', () => {
  let env: TestDb;
  /** The events the P3 backfill wrote, before the docs/11 S2 one adds its own. */
  let p3Events: string[] = [];
  const tutorId = randomUUID();
  const classId = randomUUID();
  const [an, binh, chi] = [randomUUID(), randomUUID(), randomUUID()];
  const ids = {
    future: randomUUID(),
    underWay: randomUUID(),
    completed: randomUUID(),
    cancelled: randomUUID(),
    oldScheduled: randomUUID(),
  };

  async function session(db: Pool, id: string, startsAt: Date, status: string) {
    const endsAt = new Date(startsAt.getTime() + 90 * 60_000);
    const vn = (d: Date) => new Date(d.getTime() + 7 * HOUR).toISOString();
    await db.query(
      `INSERT INTO sessions (id, class_id, tutor_id, date, start_time, end_time, starts_at, ends_at, status, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())`,
      [
        id,
        classId,
        tutorId,
        vn(startsAt).slice(0, 10),
        vn(startsAt).slice(11, 16),
        vn(endsAt).slice(11, 16),
        startsAt,
        endsAt,
        status,
      ],
    );
  }

  beforeAll(async () => {
    env = await createTestDb('schedule_backfill_it', {
      [BACKFILL]: async (db) => {
        const now = Date.now();
        await session(db, ids.future, new Date(now + 3 * 24 * HOUR), 'SCHEDULED');
        await session(db, ids.underWay, new Date(now - 30 * 60_000), 'IN_PROGRESS');
        await session(db, ids.completed, new Date(now - 7 * 24 * HOUR), 'COMPLETED');
        await session(db, ids.cancelled, new Date(now + 2 * 24 * HOUR), 'CANCELLED');
        // Over and never recorded: not a free-slot or stats matter.
        await session(db, ids.oldScheduled, new Date(now - 3 * 24 * HOUR), 'SCHEDULED');
        for (const [studentId, status] of [
          [an, 'PRESENT'],
          [binh, 'LATE'],
          [chi, 'ABSENT'],
        ]) {
          await db.query(
            `INSERT INTO attendances (session_id, student_id, status, recorded_by, updated_at)
             VALUES ($1, $2, $3, $4, now())`,
            [ids.completed, studentId, status, tutorId],
          );
        }
      },
      [FOR_BILLING]: async (db) => {
        p3Events = (
          await db.query(`SELECT id::text FROM outbox_events WHERE event_type = 'SessionChanged'`)
        ).rows.map((r) => r.id);
      },
    });
  });

  afterAll(async () => {
    await env?.close();
  });

  it('publishes a valid SessionChanged for each Session still to come and each COMPLETED one', async () => {
    const { rows } = await env.db.query(
      `SELECT id::text, routing_key, payload, created_at > now() + interval '9 minutes' AS delayed
         FROM outbox_events WHERE event_type = 'SessionChanged' AND id = ANY($1::uuid[])`,
      [p3Events],
    );
    const bySession = new Map(
      rows.map((r) => {
        const event = parseEvent(r.payload); // the same check a consumer makes
        expect(event.eventId).toBe(r.id);
        expect(r.routing_key).toBe('session.changed');
        // Published only once the new consumers have declared their queues.
        expect(r.delayed).toBe(true);
        return [(event.data as { sessionId: string }).sessionId, event.data];
      }),
    );
    expect([...bySession.keys()].sort()).toEqual([ids.future, ids.underWay, ids.completed].sort());
    expect(bySession.get(ids.future)).toMatchObject({
      classId,
      tutorId,
      status: 'SCHEDULED',
      presentStudentIds: [],
    });
    expect(bySession.get(ids.underWay)).toMatchObject({ status: 'IN_PROGRESS' });
    const completed = bySession.get(ids.completed) as { presentStudentIds: string[] };
    expect(completed).toMatchObject({ status: 'COMPLETED' });
    expect([...completed.presentStudentIds].sort()).toEqual([an, binh].sort());
  });

  it('docs/11 S2: publishes every Session billing may pay, past ones too, with its scheduled end', async () => {
    const { rows } = await env.db.query(
      `SELECT payload, created_at > now() + interval '9 minutes' AS delayed
         FROM outbox_events WHERE event_type = 'SessionChanged' AND NOT (id = ANY($1::uuid[]))`,
      [p3Events],
    );
    const bySession = new Map(
      rows.map((r) => {
        expect(r.delayed).toBe(true);
        const event = parseEvent(r.payload);
        return [(event.data as { sessionId: string }).sessionId, event.data];
      }),
    );
    expect([...bySession.keys()].sort()).toEqual(
      [ids.future, ids.underWay, ids.completed, ids.oldScheduled].sort(),
    );
    const old = bySession.get(ids.oldScheduled) as { startAt: string; endAt: string };
    expect(Date.parse(old.endAt) - Date.parse(old.startAt)).toBe(90 * 60_000);
  });
});
