-- docs/10 (activity timeline, Tutor home): leave requests and Session confirmations are published
-- to academic-service (LeaveRequestChanged, SessionConfirmationChanged). This backfills one event
-- for every leave request and confirmation that already exists, with its current status and the
-- time it was reached (`changedAt`), so the timeline shows past ones where they happened.
--
-- As in 20261129100000_session_changed_backfill, the rows are dated 10 minutes ahead so
-- academic-service, deployed with this, has declared its queues first; `occurredAt` is now, so a
-- real change made in those 10 minutes is newer and wins.

-- AlterTable
ALTER TABLE "session_confirmations" ADD COLUMN "announced_status" "ConfirmationStatus",
ADD COLUMN "announced_due" TIMESTAMPTZ(6);

-- Backfill: leave requests.
WITH rows AS (
  SELECT l.*, s.starts_at, gen_random_uuid() AS event_id
    FROM leave_requests l JOIN sessions s ON s.id = l.session_id
)
INSERT INTO outbox_events (id, event_type, routing_key, payload, created_at)
SELECT r.event_id,
       'LeaveRequestChanged',
       'leave.changed',
       jsonb_build_object(
         'eventId', r.event_id,
         'eventType', 'LeaveRequestChanged',
         'occurredAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'correlationId', r.event_id,
         'version', 1,
         'data', jsonb_build_object(
           'leaveRequestId', r.id,
           'sessionId', r.session_id,
           'classId', r.class_id,
           'studentId', r.student_id,
           'status', r.status::text,
           'late', r.late,
           'sessionStartAt', to_char(r.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'changedAt', to_char(COALESCE(r.decided_at, r.submitted_at) AT TIME ZONE 'UTC',
                                'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
         )
       ),
       now() + interval '10 minutes'
  FROM rows r;

-- Backfill: Session confirmations (then they count as announced).
WITH rows AS (
  SELECT c.*, gen_random_uuid() AS event_id FROM session_confirmations c
)
INSERT INTO outbox_events (id, event_type, routing_key, payload, created_at)
SELECT r.event_id,
       'SessionConfirmationChanged',
       'session.confirmation-changed',
       jsonb_build_object(
         'eventId', r.event_id,
         'eventType', 'SessionConfirmationChanged',
         'occurredAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'correlationId', r.event_id,
         'version', 1,
         'data', jsonb_build_object(
           'confirmationId', r.id,
           'sessionId', r.session_id,
           'classId', r.class_id,
           'studentId', r.student_id,
           'status', r.status::text,
           'dueAt', to_char(r.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'changedAt', to_char(COALESCE(r.resolved_at, r.responded_at, r.opened_at) AT TIME ZONE 'UTC',
                                'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
         )
       ),
       now() + interval '10 minutes'
  FROM rows r;

UPDATE "session_confirmations" SET "announced_status" = "status", "announced_due" = "due_at";
