-- docs/08 P1, step 1: which Tutors may see which Students, derived from enrollments.

-- CreateEnum
CREATE TYPE "TutorStudentSource" AS ENUM ('LEGACY', 'CREATED', 'ENROLLED');

-- CreateTable
CREATE TABLE "tutor_students" (
    "tutor_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "source" "TutorStudentSource" NOT NULL,
    "since" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tutor_students_pkey" PRIMARY KEY ("tutor_id","student_id")
);

-- CreateIndex
CREATE INDEX "tutor_students_student_id_idx" ON "tutor_students"("student_id");

-- AddForeignKey
ALTER TABLE "tutor_students" ADD CONSTRAINT "tutor_students_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: until now a Student had exactly one Tutor (students.tutor_id), and a Class only
-- took its own Tutor's Students, so that Tutor is everyone who taught them. Each keeps seeing
-- exactly the Students they saw before.
INSERT INTO "tutor_students" ("tutor_id", "student_id", "source", "since")
SELECT "tutor_id", "id", 'LEGACY', "created_at" FROM "students"
ON CONFLICT DO NOTHING;
