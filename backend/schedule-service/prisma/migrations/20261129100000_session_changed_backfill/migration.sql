-- SessionChanged backfill (docs/08 §4.1, P3). class-service (catalog) and tutor-service (free
-- slots, stats) keep a copy of the Sessions from SessionChanged; this publishes one for every
-- Session they need that already exists: the ones not yet over (SCHEDULED, IN_PROGRESS) and the
-- COMPLETED ones (sessions taught, Students taught).
--
-- The rows are dated 10 minutes ahead (created_at): the outbox relay publishes nothing dated in
-- the future, so class-service and tutor-service, deployed together with this, have declared
-- their queues before these are published. `occurredAt` is now: a real change made in those
-- 10 minutes is newer and is never overwritten by the backfill.
WITH rows AS (
  SELECT s.*, gen_random_uuid() AS event_id
    FROM sessions s
   WHERE s.status = 'COMPLETED'
      OR (s.status IN ('SCHEDULED', 'IN_PROGRESS') AND s.ends_at > now())
)
INSERT INTO outbox_events (id, event_type, routing_key, payload, created_at)
SELECT r.event_id,
       'SessionChanged',
       'session.changed',
       jsonb_build_object(
         'eventId', r.event_id,
         'eventType', 'SessionChanged',
         'occurredAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'correlationId', r.event_id,
         'version', 1,
         'data', jsonb_build_object(
           'sessionId', r.id,
           'classId', r.class_id,
           'tutorId', r.tutor_id,
           'startAt', to_char(r.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'endAt', to_char(r.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'status', r.status::text,
           'presentStudentIds', CASE
             WHEN r.status = 'COMPLETED' THEN COALESCE(
               (SELECT jsonb_agg(DISTINCT a.student_id)
                  FROM attendances a
                 WHERE a.session_id = r.id AND a.status IN ('PRESENT', 'LATE')),
               '[]'::jsonb)
             ELSE '[]'::jsonb
           END
         )
       ),
       now() + interval '10 minutes'
  FROM rows r;
