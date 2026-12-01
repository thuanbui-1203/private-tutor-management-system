-- Rank and code of a Tutor (docs/11 §1–§2, S2). A Tutor already VERIFIED (or verified once, then
-- suspended) counts as hired: rank C, a code GS.C.<YY><XXX> with YY = the year they were
-- verified (Vietnam time) and XXX drawn at random among the free numbers of that year.
CREATE TYPE "TutorRank" AS ENUM ('C', 'TC', 'TT');
CREATE TYPE "CodeChange" AS ENUM ('HIRED', 'RANK_UP');

ALTER TABLE "tutor_profiles" ADD COLUMN "rank" "TutorRank";
ALTER TABLE "tutor_profiles" ADD COLUMN "code_number" CHAR(5);
ALTER TABLE "tutor_profiles" ADD COLUMN "hired_at" TIMESTAMPTZ(6);
ALTER TABLE "tutor_profiles" ADD COLUMN "rank_changed_at" TIMESTAMPTZ(6);
CREATE UNIQUE INDEX "tutor_profiles_code_number_key" ON "tutor_profiles"("code_number");

CREATE TABLE "tutor_code_history" (
    "id" UUID NOT NULL,
    "tutor_id" UUID NOT NULL,
    "code" VARCHAR(12) NOT NULL,
    "rank" "TutorRank" NOT NULL,
    "change" "CodeChange" NOT NULL,
    "pay_from" CHAR(7) NOT NULL,
    "changed_by" UUID,
    "reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tutor_code_history_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "tutor_code_history_tutor_id_created_at_idx" ON "tutor_code_history"("tutor_id", "created_at");
ALTER TABLE "tutor_code_history" ADD CONSTRAINT "tutor_code_history_tutor_id_fkey"
  FOREIGN KEY ("tutor_id") REFERENCES "tutor_profiles"("tutor_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: number the hired Tutors of each year with a shuffled 000–999 (no collision by
-- construction). A year with more than 1000 hires leaves the rest without a code.
WITH hired AS (
  SELECT p.tutor_id,
         p.verified_at,
         to_char(p.verified_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YY') AS yy,
         row_number() OVER (
           PARTITION BY to_char(p.verified_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YY')
           ORDER BY random()
         ) AS n
    FROM tutor_profiles p
   WHERE p.verified_at IS NOT NULL AND p.code_number IS NULL
), numbers AS (
  SELECT lpad(x::text, 3, '0') AS xxx, row_number() OVER (ORDER BY random()) AS n
    FROM generate_series(0, 999) AS x
)
UPDATE tutor_profiles p
   SET rank = 'C',
       code_number = h.yy || nb.xxx,
       hired_at = h.verified_at,
       rank_changed_at = h.verified_at
  FROM hired h
  JOIN numbers nb ON nb.n = h.n
 WHERE p.tutor_id = h.tutor_id;

INSERT INTO tutor_code_history (id, tutor_id, code, rank, change, pay_from, created_at)
SELECT gen_random_uuid(), p.tutor_id, 'GS.C.' || p.code_number, 'C', 'HIRED',
       to_char(p.hired_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM'), p.hired_at
  FROM tutor_profiles p
 WHERE p.code_number IS NOT NULL;

-- identity-service copies the code onto the account (TutorContactChanged.code) for the Admin's
-- "Mã định danh" column and search. Dated 10 minutes ahead like the earlier backfills.
WITH rows AS (
  SELECT p.*, gen_random_uuid() AS event_id
    FROM tutor_profiles p
   WHERE p.code_number IS NOT NULL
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
           'phone', r.phone,
           'provinceCode', r.province_code,
           'code', 'GS.C.' || r.code_number
         )
       ),
       now() + interval '10 minutes'
  FROM rows r;
