-- academic-service (docs/08 §5.1, P5): Session notes, materials, assignments, submissions and
-- grades, and the copies of Classes, Rosters, Sessions and Attendance that decide who sees what
-- (BR-AC-03). A new database: nothing to move. The copies of Classes made before this service
-- existed are filled on first access from class-service and schedule-service
-- (GET /internal/classes/{id}/roster and /sessions), then kept up to date by events.

-- CreateEnum
CREATE TYPE "MaterialKind" AS ENUM ('FILE', 'LINK');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('SUBMITTED', 'LATE', 'RETURNED', 'GRADED');

-- CreateEnum
CREATE TYPE "FileStatus" AS ENUM ('UPLOADING', 'READY');

-- CreateEnum
CREATE TYPE "FilePurpose" AS ENUM ('MATERIAL', 'ASSIGNMENT', 'SUBMISSION', 'FEEDBACK');

-- CreateTable
CREATE TABLE "academic_classes" (
    "class_id" UUID NOT NULL,
    "tutor_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL DEFAULT 'REGULAR',
    "open" BOOLEAN NOT NULL DEFAULT true,
    "synced_at" TIMESTAMPTZ(6),
    "meeting_url" VARCHAR(500),
    "changed_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "academic_classes_pkey" PRIMARY KEY ("class_id")
);

-- CreateTable
CREATE TABLE "class_members" (
    "class_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "student_name" VARCHAR(100) NOT NULL,
    "joined_at" DATE NOT NULL,
    "left_at" DATE,
    "changed_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "class_members_pkey" PRIMARY KEY ("class_id","student_id")
);

-- CreateTable
CREATE TABLE "class_sessions" (
    "session_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "class_sessions_pkey" PRIMARY KEY ("session_id")
);

-- CreateTable
CREATE TABLE "attendance_records" (
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "date" DATE NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("session_id","student_id")
);

-- CreateTable
CREATE TABLE "session_notes" (
    "session_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "topic" VARCHAR(200),
    "summary" VARCHAR(4000),
    "homework" VARCHAR(2000),
    "meeting_url" VARCHAR(500),
    "author_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "session_notes_pkey" PRIMARY KEY ("session_id")
);

-- CreateTable
CREATE TABLE "materials" (
    "id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "session_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "kind" "MaterialKind" NOT NULL,
    "url" VARCHAR(1000),
    "note" VARCHAR(1000),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assignments" (
    "id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "session_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "instructions" VARCHAR(5000) NOT NULL,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "allow_late" BOOLEAN NOT NULL DEFAULT false,
    "max_score" SMALLINT NOT NULL DEFAULT 10,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submissions" (
    "id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "text" VARCHAR(10000),
    "status" "SubmissionStatus" NOT NULL,
    "on_time" BOOLEAN NOT NULL,
    "attempts" SMALLINT NOT NULL DEFAULT 1,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL,
    "submitted_by" UUID NOT NULL,
    "acted_by" UUID,
    "score" DECIMAL(5,2),
    "comment" VARCHAR(4000),
    "graded_by" UUID,
    "graded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stored_files" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "mime" VARCHAR(100) NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "location" VARCHAR(100) NOT NULL,
    "chunks" INTEGER NOT NULL,
    "key_version" VARCHAR(10) NOT NULL,
    "status" "FileStatus" NOT NULL DEFAULT 'UPLOADING',
    "purpose" "FilePurpose",
    "class_id" UUID,
    "parent_id" UUID,
    "student_id" UUID,
    "attached_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "stored_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "academic_classes_tutor_id_idx" ON "academic_classes"("tutor_id");

-- CreateIndex
CREATE INDEX "class_members_student_id_idx" ON "class_members"("student_id");

-- CreateIndex
CREATE INDEX "class_sessions_class_id_starts_at_idx" ON "class_sessions"("class_id", "starts_at");

-- CreateIndex
CREATE INDEX "attendance_records_student_id_date_idx" ON "attendance_records"("student_id", "date");

-- CreateIndex
CREATE INDEX "session_notes_class_id_idx" ON "session_notes"("class_id");

-- CreateIndex
CREATE INDEX "materials_class_id_created_at_idx" ON "materials"("class_id", "created_at");

-- CreateIndex
CREATE INDEX "assignments_class_id_due_at_idx" ON "assignments"("class_id", "due_at");

-- CreateIndex
CREATE INDEX "submissions_student_id_idx" ON "submissions"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "submissions_assignment_id_student_id_key" ON "submissions"("assignment_id", "student_id");

-- CreateIndex
CREATE INDEX "stored_files_status_created_at_idx" ON "stored_files"("status", "created_at");

-- CreateIndex
CREATE INDEX "stored_files_owner_id_idx" ON "stored_files"("owner_id");

-- CreateIndex
CREATE INDEX "stored_files_parent_id_idx" ON "stored_files"("parent_id");

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
