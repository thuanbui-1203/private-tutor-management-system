-- docs/08 P1: Students belong to the centre. A Tutor may enroll only a Student they teach or
-- added; remember who asked so a PENDING enrollment is checked against the same Tutor later.
-- Existing rows stay NULL: they were all checked against the old students.tutor_id already.

-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN     "requested_by_tutor" UUID;
