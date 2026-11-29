-- docs/08 P4 fix: a Tutor's pay is an Admin's decision (P0: Staff never touch payroll). Staff
-- propose Tutors without a rate; an Admin sets it (PUT /learning-requests/{id}/matches/{mid}/pay-rate)
-- before the trial can be scheduled, and is recorded as the one who set it.
--
-- Data already there:
-- - a match whose trial already exists keeps its rate (billing already holds it as the trial
--   Class's PayRate; an Admin changes it there), recorded as set by whoever proposed it;
-- - a live match (PROPOSED / CHOSEN) without a trial loses its rate: it was not set by an Admin
--   as far as we can tell, so an Admin sets it before the trial;
-- - a match that ended without a trial keeps its rate as history, set by its proposer.

-- AlterTable
ALTER TABLE "learning_matches" ALTER COLUMN "pay_rate" DROP NOT NULL,
ADD COLUMN     "pay_rate_set_by" UUID;

-- Backfill
UPDATE "learning_matches"
SET "pay_rate" = NULL
WHERE "trial_class_id" IS NULL AND "status" IN ('PROPOSED', 'CHOSEN');

UPDATE "learning_matches"
SET "pay_rate_set_by" = "proposed_by"
WHERE "pay_rate" IS NOT NULL;

-- A rate and who set it go together.
ALTER TABLE "learning_matches" ADD CONSTRAINT "learning_matches_pay_rate_set_by"
  CHECK (("pay_rate" IS NULL) = ("pay_rate_set_by" IS NULL));
