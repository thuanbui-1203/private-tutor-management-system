-- The account's contact card (docs/11 S1): name, Vietnamese mobile and province. Staff and Admins
-- fill in their own; Tutors', Parents' and Students' come from tutor-service and student-service
-- (TutorContactChanged, FamilyContactChanged, both backfilled by those services' migrations).
ALTER TABLE "users" ADD COLUMN "full_name" VARCHAR(100);
ALTER TABLE "users" ADD COLUMN "phone" VARCHAR(10);
ALTER TABLE "users" ADD COLUMN "province_code" SMALLINT;
