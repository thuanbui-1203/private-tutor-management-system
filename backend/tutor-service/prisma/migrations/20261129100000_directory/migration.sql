-- docs/08 P3 (§4.1): the public directory of VERIFIED Tutors.
--
-- A certificate may carry a score; credentials added before have none (NULL), shown without one.
-- tutor_sessions is a copy of the Sessions from SessionChanged; schedule-service's migration of
-- the same date publishes one for every Session still to come and every COMPLETED one, which
-- fills it for the Sessions that existed before P3.


-- AlterTable
ALTER TABLE "credentials" ADD COLUMN     "score" VARCHAR(20);

-- CreateTable
CREATE TABLE "tutor_sessions" (
    "session_id" UUID NOT NULL,
    "tutor_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "present_student_ids" UUID[],
    "changed_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tutor_sessions_pkey" PRIMARY KEY ("session_id")
);

-- CreateIndex
CREATE INDEX "tutor_sessions_tutor_id_starts_at_idx" ON "tutor_sessions"("tutor_id", "starts_at");

-- CreateIndex
CREATE INDEX "tutor_sessions_tutor_id_status_idx" ON "tutor_sessions"("tutor_id", "status");

