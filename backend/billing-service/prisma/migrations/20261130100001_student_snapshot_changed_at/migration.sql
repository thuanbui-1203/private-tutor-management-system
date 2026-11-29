-- StudentCreated and StudentUpdated reach billing on separate queues, so an older one could
-- overwrite the Payer contact of a newer one (seen with the invoice e-mail, docs/10). The time
-- of the copied change is kept from now on; rows already here start from their last update.

-- AlterTable
ALTER TABLE "student_snapshots" ADD COLUMN "changed_at" TIMESTAMPTZ(6);

-- Backfill
UPDATE "student_snapshots" SET "changed_at" = "updated_at";
