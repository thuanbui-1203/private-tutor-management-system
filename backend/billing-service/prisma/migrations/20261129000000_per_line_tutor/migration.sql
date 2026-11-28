-- docs/08 P1: a Student belongs to the centre and may learn from several Tutors, so Billing no
-- longer keeps one Tutor per Student or per Invoice. The Tutor stays on each line
-- (invoice_items.tutor_id, already filled for every existing line: until now each line's Class
-- Tutor was also the Student's Tutor), and that is what scopes what a Tutor sees.
-- Nothing to backfill: an Invoice a Tutor could see before has at least one of their lines,
-- except an empty one (a draft with no line yet, or voided at zero), which shows nothing anyway.

-- AlterTable: balance carried between months belongs to no single Class or Tutor.
ALTER TABLE "invoice_items" ALTER COLUMN "tutor_id" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "invoice_items_tutor_id_invoice_id_idx" ON "invoice_items"("tutor_id", "invoice_id");

-- DropIndex
DROP INDEX "invoices_tutor_id_period_idx";

-- AlterTable
ALTER TABLE "invoices" DROP COLUMN "tutor_id";

-- AlterTable
ALTER TABLE "student_snapshots" DROP COLUMN "tutor_id";
