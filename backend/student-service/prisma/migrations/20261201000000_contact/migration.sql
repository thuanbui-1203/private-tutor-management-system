-- Contact details (docs/11 S1): a Student may have their own Vietnamese mobile and province, a
-- Parent a province (their phone was already required).
ALTER TABLE "students" ADD COLUMN "phone" VARCHAR(10);
ALTER TABLE "students" ADD COLUMN "province_code" SMALLINT;
ALTER TABLE "parents" ADD COLUMN "province_code" SMALLINT;

-- Backfill: identity-service keeps a copy of the name and phone on the account
-- (FamilyContactChanged). One event per account: a Student's own record, and a Parent's first
-- record (the one PUT /parents/me edits). Phones that are not 10 digits are left out. Dated
-- 10 minutes ahead so identity-service, deployed together with this, has declared its queue.
WITH accounts AS (
  SELECT s.user_id, 'STUDENT' AS role, s.full_name, s.phone, s.province_code
    FROM students s
   WHERE s.user_id IS NOT NULL AND s.anonymised_at IS NULL
  UNION ALL
  (SELECT DISTINCT ON (p.user_id) p.user_id, 'PARENT', p.full_name, p.phone, p.province_code
     FROM parents p
    WHERE p.user_id IS NOT NULL
    ORDER BY p.user_id, p.created_at)
), rows AS (
  SELECT a.*, gen_random_uuid() AS event_id FROM accounts a
)
INSERT INTO outbox_events (id, event_type, routing_key, payload, created_at)
SELECT r.event_id,
       'FamilyContactChanged',
       'family.contact-changed',
       jsonb_build_object(
         'eventId', r.event_id,
         'eventType', 'FamilyContactChanged',
         'occurredAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'correlationId', r.event_id,
         'version', 1,
         'data', jsonb_build_object(
           'userId', r.user_id,
           'role', r.role,
           'fullName', r.full_name,
           'phone', CASE WHEN r.phone ~ '^0[0-9]{9}$' THEN r.phone END,
           'provinceCode', r.province_code
         )
       ),
       now() + interval '10 minutes'
  FROM rows r;
