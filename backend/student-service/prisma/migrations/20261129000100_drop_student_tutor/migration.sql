-- docs/08 P1, last step: a Student belongs to the centre (C9). Every read now goes through
-- tutor_students (backfilled by the previous migration), so the column goes.

-- DropIndex
DROP INDEX "students_tutor_id_idx";

-- AlterTable
ALTER TABLE "students" DROP COLUMN "tutor_id";
