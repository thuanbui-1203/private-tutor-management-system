-- docs/08 P3 (§4.1): the catalog of open Classes, favourites, proposals to Parents and the first
-- LearningRequests.
--
-- Classes made before P3 have no grades, mode, place or description: they stay NULL (nothing to
-- derive them from). Such a Class is still listed in the catalog; a filter on grade, mode or
-- place only matches Classes that say it. Their weekday / time comes from class_sessions, which
-- schedule-service's SessionChanged backfill (its migration of the same date) fills.

-- CreateEnum
CREATE TYPE "ClassMode" AS ENUM ('OFFLINE', 'ONLINE');

-- CreateEnum
CREATE TYPE "FavouriteKind" AS ENUM ('CLASS', 'TUTOR');

-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED');

-- CreateEnum
CREATE TYPE "LearningRequestStatus" AS ENUM ('SUBMITTED', 'MATCHING', 'PROPOSED', 'TRIAL_SCHEDULED', 'TRIAL_DONE', 'ENROLLED', 'CANCELLED');

-- AlterTable
ALTER TABLE "classes" ADD COLUMN     "description" VARCHAR(1000),
ADD COLUMN     "grade_from" SMALLINT,
ADD COLUMN     "grade_to" SMALLINT,
ADD COLUMN     "mode" "ClassMode",
ADD COLUMN     "province_code" INTEGER,
ADD COLUMN     "ward_code" INTEGER;

-- CreateTable
CREATE TABLE "class_sessions" (
    "session_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "class_sessions_pkey" PRIMARY KEY ("session_id")
);

-- CreateTable
CREATE TABLE "favourites" (
    "user_id" UUID NOT NULL,
    "kind" "FavouriteKind" NOT NULL,
    "target_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "favourites_pkey" PRIMARY KEY ("user_id","kind","target_id")
);

-- CreateTable
CREATE TABLE "parent_proposals" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "proposed_by" UUID NOT NULL,
    "class_id" UUID,
    "tutor_id" UUID,
    "message" VARCHAR(500),
    "status" "ProposalStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decline_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "parent_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_requests" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "class_id" UUID,
    "tutor_id" UUID,
    "note" VARCHAR(500),
    "status" "LearningRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "created_by" UUID NOT NULL,
    "proposal_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "learning_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "class_sessions_class_id_starts_at_idx" ON "class_sessions"("class_id", "starts_at");

-- CreateIndex
CREATE INDEX "parent_proposals_student_id_created_at_idx" ON "parent_proposals"("student_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "learning_requests_proposal_id_key" ON "learning_requests"("proposal_id");

-- CreateIndex
CREATE INDEX "learning_requests_student_id_created_at_idx" ON "learning_requests"("student_id", "created_at");

-- CreateIndex
CREATE INDEX "learning_requests_status_created_at_idx" ON "learning_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "classes_status_subject_idx" ON "classes"("status", "subject");

-- AddForeignKey
ALTER TABLE "learning_requests" ADD CONSTRAINT "learning_requests_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "parent_proposals"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A proposal names exactly one Class or one Tutor.
ALTER TABLE "parent_proposals" ADD CONSTRAINT "parent_proposals_one_target"
    CHECK (("class_id" IS NULL) <> ("tutor_id" IS NULL));
