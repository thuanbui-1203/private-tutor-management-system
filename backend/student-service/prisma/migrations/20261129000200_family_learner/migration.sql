-- docs/08 P2: family links, learner profile, placement survey; Students who sign up themselves.
-- Existing Students were all added by a Tutor, Staff or an Admin, so self_registered defaults
-- to false for them; their learner profile is created the first time someone fills it in.
-- CreateEnum
CREATE TYPE "FamilyLinkDirection" AS ENUM ('PARENT_INVITES_CHILD', 'STUDENT_INVITES_GUARDIAN');

-- CreateEnum
CREATE TYPE "Programme" AS ENUM ('MOET', 'SPECIALIZED', 'INTERNATIONAL', 'BILINGUAL');

-- CreateEnum
CREATE TYPE "LearningMode" AS ENUM ('OFFLINE', 'ONLINE', 'HYBRID');

-- CreateEnum
CREATE TYPE "LearnerAreaKind" AS ENUM ('VN', 'ABROAD');

-- AlterTable
ALTER TABLE "students" ADD COLUMN     "self_registered" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "family_links" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "direction" "FamilyLinkDirection" NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "created_by" UUID NOT NULL,
    "sent_to" VARCHAR(255),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "failed_attempts" SMALLINT NOT NULL DEFAULT 0,
    "locked_at" TIMESTAMPTZ(6),
    "used_at" TIMESTAMPTZ(6),
    "used_by" UUID,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "family_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "family_code_failures" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "family_code_failures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_profiles" (
    "student_id" UUID NOT NULL,
    "programme" "Programme",
    "subject_levels" JSONB NOT NULL DEFAULT '[]',
    "goals" VARCHAR(1000),
    "area_kind" "LearnerAreaKind",
    "province_code" INTEGER,
    "ward_code" INTEGER,
    "country" CHAR(2),
    "timezone" VARCHAR(50),
    "mode" "LearningMode",
    "free_slots" JSONB NOT NULL DEFAULT '[]',
    "updated_by" UUID NOT NULL,
    "acted_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "learning_profiles_pkey" PRIMARY KEY ("student_id")
);

-- CreateTable
CREATE TABLE "placement_surveys" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "subject" VARCHAR(50) NOT NULL,
    "self_level" SMALLINT NOT NULL,
    "last_score" VARCHAR(20),
    "weak_areas" VARCHAR(1000),
    "goal" VARCHAR(1000),
    "learning_request_id" UUID,
    "submitted_by" UUID NOT NULL,
    "acted_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_surveys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "family_links_code_hash_idx" ON "family_links"("code_hash");

-- CreateIndex
CREATE INDEX "family_links_student_id_direction_idx" ON "family_links"("student_id", "direction");

-- CreateIndex
CREATE INDEX "family_code_failures_user_id_at_idx" ON "family_code_failures"("user_id", "at");

-- CreateIndex
CREATE INDEX "placement_surveys_student_id_created_at_idx" ON "placement_surveys"("student_id", "created_at");

-- AddForeignKey
ALTER TABLE "family_links" ADD CONSTRAINT "family_links_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_profiles" ADD CONSTRAINT "learning_profiles_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_surveys" ADD CONSTRAINT "placement_surveys_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

