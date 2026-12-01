-- Contact of a Tutor (docs/11 S1): a Vietnamese mobile and the province they live in, both
-- required to submit the profile from now on. Profiles already verified keep their status; the
-- Tutor fills them in on their next edit.
ALTER TABLE "tutor_profiles" ADD COLUMN "phone" VARCHAR(10);
ALTER TABLE "tutor_profiles" ADD COLUMN "province_code" SMALLINT;

-- Backfill: identity-service keeps a copy of the name on the account (TutorContactChanged), so
-- every existing named profile is published once. Dated 10 minutes ahead like the SessionChanged
-- backfill, so identity-service, deployed together with this, has declared its queue first.
WITH rows AS (
  SELECT p.tutor_id, p.display_name, gen_random_uuid() AS event_id
    FROM tutor_profiles p
   WHERE p.display_name IS NOT NULL
)
INSERT INTO outbox_events (id, event_type, routing_key, payload, created_at)
SELECT r.event_id,
       'TutorContactChanged',
       'tutor.contact-changed',
       jsonb_build_object(
         'eventId', r.event_id,
         'eventType', 'TutorContactChanged',
         'occurredAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'correlationId', r.event_id,
         'version', 1,
         'data', jsonb_build_object(
           'tutorId', r.tutor_id,
           'fullName', r.display_name,
           'phone', NULL,
           'provinceCode', NULL
         )
       ),
       now() + interval '10 minutes'
  FROM rows r;
