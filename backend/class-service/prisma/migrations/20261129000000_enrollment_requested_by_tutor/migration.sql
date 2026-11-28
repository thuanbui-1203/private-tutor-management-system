-- docs/08 P1: Students belong to the centre. A Tutor may enroll only a Student they teach or
-- added; remember who asked so a PENDING enrollment is checked against the same Tutor later.

-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN     "requested_by_tutor" UUID;

-- A PENDING enrollment was made while student-service could not answer, so nobody has checked
-- it yet. Charge it to the class's Tutor: the reconcile job then runs the normal Tutor check
-- instead of treating NULL ("Admin / Staff asked") as already allowed. Rows past PENDING were
-- checked against the old students.tutor_id when they were admitted and stay NULL.
UPDATE "enrollments" e
   SET "requested_by_tutor" = c."tutor_id"
  FROM "classes" c
 WHERE c."id" = e."class_id"
   AND e."status" = 'PENDING';
