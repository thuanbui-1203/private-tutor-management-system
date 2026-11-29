import type { SqlExecutor } from '@tms/common';

/**
 * What goes on a Student's activity timeline (docs/10, docs/02 §7). Every writer runs in the
 * transaction of the change it reports, so the timeline never shows what did not happen.
 */
export type ActivityKind =
  | 'SESSION_HELD'
  | 'SESSION_NOTE'
  | 'MATERIAL'
  | 'ASSIGNMENT'
  | 'GRADED'
  | 'RETURNED'
  | 'LEAVE'
  | 'CONFIRMATION';

export interface ActivityInput {
  /** Unique per fact: the same fact written twice (a redelivery) is one item. */
  key: string;
  classId: string;
  /** Null: for the whole Class, shown to every member who was in it then. */
  studentId: string | null;
  kind: ActivityKind;
  refId: string;
  occurredAt: Date | string;
  /** Public facts only: titles, statuses, times. Never a reason, a note or another Student. */
  data: Record<string, unknown>;
  /** A past fact replayed at deploy (a backfill): shown, but never counted unread. */
  backfilled?: boolean;
}

/**
 * True when an event reports a change made long before the event itself, which only happens
 * when a migration replays existing rows (e.g. 20261130100000_activity_events). Such items must
 * not light up every family's badge on deploy.
 */
export function isReplay(occurredAt: string, changedAt: string): boolean {
  return new Date(occurredAt).getTime() - new Date(changedAt).getTime() > 60 * 60 * 1000;
}

/** Adds an item; a second write of the same key only refreshes its data (e.g. a correction). */
export async function recordActivity(sql: SqlExecutor, item: ActivityInput): Promise<void> {
  await sql.$executeRawUnsafe(
    `INSERT INTO activity_items (id, key, class_id, student_id, kind, ref_id, occurred_at, data,
                                 backfilled)
     VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4, $5::uuid, $6::timestamptz, $7::jsonb, $8)
     ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data`,
    item.key,
    item.classId,
    item.studentId,
    item.kind,
    item.refId,
    typeof item.occurredAt === 'string' ? item.occurredAt : item.occurredAt.toISOString(),
    JSON.stringify(item.data),
    item.backfilled ?? false,
  );
}

/** Removes the items about something that no longer exists (a material, an assignment). */
export async function removeActivity(sql: SqlExecutor, refId: string): Promise<void> {
  await sql.$executeRawUnsafe(
    `DELETE FROM activity_reads WHERE item_id IN (SELECT id FROM activity_items WHERE ref_id = $1::uuid)`,
    refId,
  );
  await sql.$executeRawUnsafe(`DELETE FROM activity_items WHERE ref_id = $1::uuid`, refId);
}
