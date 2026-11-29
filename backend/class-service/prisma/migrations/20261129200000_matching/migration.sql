-- docs/08 P4 (§4.2, C3): LearningRequests worked by Staff. Matches (1–3 proposed Tutors), the free
-- TRIAL Class of a match, the Tutor's assessment, the family's fit feedback, and every status step.
--
-- Data already there:
-- - every Class is REGULAR (the column default);
-- - a P3 request (made from an approved proposal) gets the subject of the Class it names, and one
--   step for how it began: SUBMITTED by the Parent who approved the proposal, at its creation;
--   its Student's name is filled in when Staff take it (it was never copied before).

-- CreateEnum
CREATE TYPE "ClassKind" AS ENUM ('REGULAR', 'TRIAL');

-- CreateEnum
CREATE TYPE "LearningMode" AS ENUM ('OFFLINE', 'ONLINE', 'HYBRID');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('PROPOSED', 'CHOSEN', 'NOT_CHOSEN', 'ENDED', 'ENROLLED');

-- AlterTable
ALTER TABLE "classes" ADD COLUMN     "kind" "ClassKind" NOT NULL DEFAULT 'REGULAR';

-- AlterTable
ALTER TABLE "learning_requests" ADD COLUMN     "assigned_to" UUID,
ADD COLUMN     "budget" INTEGER,
ADD COLUMN     "cancel_reason" VARCHAR(500),
ADD COLUMN     "enrollment_id" UUID,
ADD COLUMN     "goal" VARCHAR(1000),
ADD COLUMN     "grade" SMALLINT,
ADD COLUMN     "mode" "LearningMode",
ADD COLUMN     "preferred_slots" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "province_code" INTEGER,
ADD COLUMN     "student_name" VARCHAR(100),
ADD COLUMN     "subject" VARCHAR(50),
ADD COLUMN     "tutor_wishes" VARCHAR(500),
ADD COLUMN     "ward_code" INTEGER;

-- CreateTable
CREATE TABLE "learning_matches" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "tutor_id" UUID NOT NULL,
    "pay_rate" INTEGER NOT NULL,
    "note" VARCHAR(500),
    "status" "MatchStatus" NOT NULL DEFAULT 'PROPOSED',
    "proposed_by" UUID NOT NULL,
    "trial_class_id" UUID,
    "assessment" VARCHAR(2000),
    "plan" VARCHAR(2000),
    "assessed_at" TIMESTAMPTZ(6),
    "end_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "learning_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trial_feedback" (
    "match_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" VARCHAR(20) NOT NULL,
    "fit" SMALLINT NOT NULL,
    "comment" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "trial_feedback_pkey" PRIMARY KEY ("match_id","user_id")
);

-- CreateTable
CREATE TABLE "learning_request_steps" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "from_status" "LearningRequestStatus",
    "to_status" "LearningRequestStatus" NOT NULL,
    "actor_id" UUID NOT NULL,
    "actor_role" VARCHAR(20) NOT NULL,
    "note" VARCHAR(500),
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "learning_request_steps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "learning_matches_trial_class_id_key" ON "learning_matches"("trial_class_id");

-- CreateIndex
CREATE INDEX "learning_matches_request_id_idx" ON "learning_matches"("request_id");

-- CreateIndex
CREATE INDEX "learning_matches_tutor_id_created_at_idx" ON "learning_matches"("tutor_id", "created_at");

-- CreateIndex
CREATE INDEX "learning_request_steps_request_id_at_idx" ON "learning_request_steps"("request_id", "at");

-- AddForeignKey
ALTER TABLE "learning_matches" ADD CONSTRAINT "learning_matches_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "learning_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trial_feedback" ADD CONSTRAINT "trial_feedback_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "learning_matches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_request_steps" ADD CONSTRAINT "learning_request_steps_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "learning_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Fit is 1–5; the pay of a match is a positive whole number of VND.
ALTER TABLE "trial_feedback" ADD CONSTRAINT "trial_feedback_fit_range" CHECK ("fit" BETWEEN 1 AND 5);
ALTER TABLE "learning_matches" ADD CONSTRAINT "learning_matches_pay_rate_positive" CHECK ("pay_rate" > 0);

-- A Tutor is proposed at most once at a time for a request (a switched-away one may come back).
CREATE UNIQUE INDEX "learning_matches_one_live_per_tutor"
    ON "learning_matches"("request_id", "tutor_id")
    WHERE "status" IN ('PROPOSED', 'CHOSEN');

-- Backfill: P3 requests.
UPDATE "learning_requests" r
   SET "subject" = c."subject"
  FROM "classes" c
 WHERE c."id" = r."class_id" AND r."subject" IS NULL;

INSERT INTO "learning_request_steps" ("id", "request_id", "from_status", "to_status", "actor_id", "actor_role", "at")
SELECT gen_random_uuid(), r."id", NULL, r."status", r."created_by", 'PARENT', r."created_at"
  FROM "learning_requests" r;
