-- Student code HS.<YY><XXX> (docs/11 §2, S2): YY = the year the record was created (Vietnam
-- time), XXX drawn at random among the free numbers of that year. Existing Students are numbered
-- with a shuffled 000–999 per year (no collision by construction); a year with more than 1000
-- records leaves the rest without a code.
ALTER TABLE "students" ADD COLUMN "code_number" CHAR(5);
CREATE UNIQUE INDEX "students_code_number_key" ON "students"("code_number");

WITH olds AS (
  SELECT s.id,
         to_char(s.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YY') AS yy,
         row_number() OVER (
           PARTITION BY to_char(s.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YY')
           ORDER BY random()
         ) AS n
    FROM students s
   WHERE s.code_number IS NULL
), numbers AS (
  SELECT lpad(x::text, 3, '0') AS xxx, row_number() OVER (ORDER BY random()) AS n
    FROM generate_series(0, 999) AS x
)
UPDATE students s
   SET code_number = o.yy || nb.xxx
  FROM olds o
  JOIN numbers nb ON nb.n = o.n
 WHERE s.id = o.id;

-- identity-service copies a Student account's code (FamilyContactChanged.code) for the Admin's
-- "Mã định danh" column and search. Dated 10 minutes ahead like the earlier backfills.
WITH rows AS (
  SELECT s.*, gen_random_uuid() AS event_id
    FROM students s
   WHERE s.user_id IS NOT NULL AND s.anonymised_at IS NULL AND s.code_number IS NOT NULL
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
           'role', 'STUDENT',
           'fullName', r.full_name,
           'phone', CASE WHEN r.phone ~ '^0[0-9]{9}$' THEN r.phone END,
           'provinceCode', r.province_code,
           'code', 'HS.' || r.code_number
         )
       ),
       now() + interval '10 minutes'
  FROM rows r;
