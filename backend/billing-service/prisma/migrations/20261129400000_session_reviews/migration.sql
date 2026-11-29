-- docs/08 P6 (§5.2, C6): a Session's work is paid only once the family's confirmation is settled
-- (SessionReviewChanged from schedule-service: CLEARED).
--
-- Data already there: every Session with work before P6 never asked its family, so it is CLEARED.
-- `occurred_at` is the epoch, so any real event (schedule-service's own backfill included) wins.

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('AWAITING', 'DISPUTED', 'CLEARED');

-- CreateTable
CREATE TABLE "session_reviews" (
    "session_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "status" "ReviewStatus" NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "session_reviews_pkey" PRIMARY KEY ("session_id")
);

-- Backfill.
INSERT INTO session_reviews (session_id, class_id, status, occurred_at)
SELECT DISTINCT ON (session_id) session_id, class_id, 'CLEARED'::"ReviewStatus", 'epoch'::timestamptz
  FROM work_items
 ORDER BY session_id;
