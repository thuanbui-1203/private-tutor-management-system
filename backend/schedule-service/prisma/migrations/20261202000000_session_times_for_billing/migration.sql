-- docs/11 §1 (S2): a Tutor is paid by the hour of SCHEDULED teaching, so billing-service now keeps
-- each Session's start and end from SessionChanged. This publishes one SessionChanged for every
-- Session billing may pay (COMPLETED, IN_PROGRESS, SCHEDULED), whatever its date. The other
-- consumers (class, tutor, academic) keep the newest copy, so receiving it again changes nothing.
--
-- Dated 10 minutes ahead like the P3 backfill: billing-service, deployed together with this, has
-- declared its queue before they are published. `occurredAt` is now: a real change made in those
-- 10 minutes is newer and is never overwritten.
WITH rows AS (
  SELECT s.*, gen_random_uuid() AS event_id
    FROM sessions s
   WHERE s.status IN ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED')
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
         || CASE WHEN r.started_at IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
              'startedAt', to_char(r.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) END
         || CASE WHEN r.ended_at IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
              'endedAt', to_char(r.ended_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) END
       ),
       now() + interval '10 minutes'
  FROM rows r;
