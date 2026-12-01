-- "Mã định danh" on the account (docs/11 §2, S2): a copy of a Tutor's GS code and a Student's HS
-- code, from TutorContactChanged / FamilyContactChanged (both backfilled by tutor-service and
-- student-service). Searchable from the Admin's lists.
ALTER TABLE "users" ADD COLUMN "code" VARCHAR(12);
CREATE INDEX "users_code_idx" ON "users"("code");
