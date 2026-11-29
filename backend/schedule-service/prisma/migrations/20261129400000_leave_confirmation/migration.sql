-- docs/08 P6 (§5.2, C4–C6): leave requests, the family's confirmation of a taught Session within
-- 48 hours (with a dispute that Staff resolve), and ratings of Tutors moderated by Staff.
--
-- Data already there: a Session taught before P6 (it has Attendance) never asks its family for a
-- confirmation: it is CLEARED, and one SessionReviewChanged per such Session tells billing that
-- its work may be paid as before. The rows are dated 10 minutes ahead (created_at): the outbox
-- relay publishes nothing dated in the future, so billing, deployed together with this, has
-- declared its queue first. `occurredAt` is now: a real change made later is newer.

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('AWAITING', 'DISPUTED', 'CLEARED');

-- CreateEnum
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING_PARENT', 'ACCEPTED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ConfirmationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'AUTO_CONFIRMED', 'DISPUTED', 'UPHELD', 'DISMISSED');

-- CreateEnum
CREATE TYPE "RatingStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "notes_at" TIMESTAMPTZ(6),
ADD COLUMN     "review_status" "ReviewStatus";

-- CreateTable
CREATE TABLE "leave_requests" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "status" "LeaveStatus" NOT NULL,
    "late" BOOLEAN NOT NULL,
    "submitted_by" UUID NOT NULL,
    "submitted_role" VARCHAR(10) NOT NULL,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(500),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_confirmations" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "tutor_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "status" "ConfirmationStatus" NOT NULL DEFAULT 'PENDING',
    "opened_at" TIMESTAMPTZ(6) NOT NULL,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "responded_by" UUID,
    "responded_at" TIMESTAMPTZ(6),
    "dispute_reason" VARCHAR(1000),
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "resolution_note" VARCHAR(1000),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "session_confirmations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tutor_ratings" (
    "id" UUID NOT NULL,
    "confirmation_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "tutor_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "month" CHAR(7) NOT NULL,
    "score" SMALLINT NOT NULL,
    "comment" VARCHAR(1000),
    "status" "RatingStatus" NOT NULL DEFAULT 'PENDING',
    "submitted_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "moderated_by" UUID,
    "moderated_at" TIMESTAMPTZ(6),
    "moderation_note" VARCHAR(500),

    CONSTRAINT "tutor_ratings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tutor_ratings_score_check" CHECK ("score" BETWEEN 1 AND 5)
);

-- CreateIndex
CREATE INDEX "leave_requests_session_id_idx" ON "leave_requests"("session_id");

-- CreateIndex
CREATE INDEX "leave_requests_student_id_submitted_at_idx" ON "leave_requests"("student_id", "submitted_at");

-- CreateIndex
CREATE INDEX "leave_requests_status_idx" ON "leave_requests"("status");

-- At most one live request per Session and Student (not expressible in the Prisma schema).
CREATE UNIQUE INDEX "leave_requests_live_key" ON "leave_requests"("session_id", "student_id")
    WHERE "status" IN ('PENDING_PARENT', 'ACCEPTED');

-- CreateIndex
CREATE INDEX "session_confirmations_status_due_at_idx" ON "session_confirmations"("status", "due_at");

-- CreateIndex
CREATE INDEX "session_confirmations_student_id_idx" ON "session_confirmations"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "session_confirmations_session_id_student_id_key" ON "session_confirmations"("session_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "tutor_ratings_confirmation_id_key" ON "tutor_ratings"("confirmation_id");

-- CreateIndex
CREATE INDEX "tutor_ratings_status_created_at_idx" ON "tutor_ratings"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "tutor_ratings_student_id_tutor_id_month_key" ON "tutor_ratings"("student_id", "tutor_id", "month");

-- Backfill: Sessions taught before P6 are CLEARED.
UPDATE sessions s
   SET review_status = 'CLEARED'
 WHERE EXISTS (SELECT 1 FROM attendances a WHERE a.session_id = s.id);

WITH rows AS (
  SELECT s.id, s.class_id, gen_random_uuid() AS event_id
    FROM sessions s
   WHERE s.review_status = 'CLEARED'
)
INSERT INTO outbox_events (id, event_type, routing_key, payload, created_at)
SELECT r.event_id,
       'SessionReviewChanged',
       'session.review-changed',
       jsonb_build_object(
         'eventId', r.event_id,
         'eventType', 'SessionReviewChanged',
         'occurredAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'correlationId', r.event_id,
         'version', 1,
         'data', jsonb_build_object(
           'sessionId', r.id,
           'classId', r.class_id,
           'status', 'CLEARED'
         )
       ),
       now() + interval '10 minutes'
  FROM rows r;
