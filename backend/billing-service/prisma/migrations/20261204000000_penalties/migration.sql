-- docs/11 §5 (S4): a violation's penalty is taken from the Tutor's pay of the month it happened
-- (TutorPenaltyApplied): one PENALTY line per violation, negative, `session_id` = the violation.
ALTER TYPE "WorkItemKind" ADD VALUE IF NOT EXISTS 'PENALTY';
ALTER TABLE "work_items" ADD COLUMN "note" VARCHAR(200);

-- The new enum value cannot be used in this transaction: compare as text.
ALTER TABLE "work_items" DROP CONSTRAINT "work_items_amount";
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_amount" CHECK (
  "kind"::text IN ('ADJUSTMENT', 'PENALTY') OR "amount" IS NULL
  OR "amount" = CASE
    WHEN NOT "attended" THEN 0
    WHEN "hourly" THEN round("rate" * "minutes" / 60.0)
    ELSE "rate"
  END
);
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_penalty_negative"
  CHECK ("kind"::text <> 'PENALTY' OR ("amount" < 0 AND NOT "attended"));

-- Pay follows each Session's own Tutor (BR-CL-08: a Class may move to another Tutor), from
-- SessionChanged; NULL for Sessions copied before this (the Class's Tutor then).
ALTER TABLE "session_times" ADD COLUMN "tutor_id" UUID;
