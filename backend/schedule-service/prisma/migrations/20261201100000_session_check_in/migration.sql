-- docs/11 §4.2 (#98): the Tutor's Join / Start / End presses and who cancelled a Session when.
-- Data already there stays NULL: violations are only detected for Sessions from now on.

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "cancelled_at" TIMESTAMPTZ(6),
ADD COLUMN     "cancelled_by" UUID,
ADD COLUMN     "cancelled_by_role" VARCHAR(10),
ADD COLUMN     "joined_at" TIMESTAMPTZ(6),
ADD COLUMN     "started_at" TIMESTAMPTZ(6),
ADD COLUMN     "ended_at" TIMESTAMPTZ(6);
