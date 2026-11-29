-- docs/10: the Student's activity timeline (read / unread per account), the Tutor's home, the
-- calendar and the grades page. New tables; the timeline is backfilled from what this service
-- already holds (Sessions held with Attendance, Session notes with a summary, materials,
-- assignments, graded and returned work), marked `backfilled` so none of it counts as unread.
-- Leave requests and confirmations arrive from schedule-service's own backfill
-- (LeaveRequestChanged, SessionConfirmationChanged), with the time each status was reached.

-- CreateTable
CREATE TABLE "leave_copies" (
    "leave_request_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "late" BOOLEAN NOT NULL,
    "session_start_at" TIMESTAMPTZ(6) NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_copies_pkey" PRIMARY KEY ("leave_request_id")
);

-- CreateTable
CREATE TABLE "confirmation_copies" (
    "confirmation_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "confirmation_copies_pkey" PRIMARY KEY ("confirmation_id")
);

-- CreateTable
CREATE TABLE "activity_items" (
    "id" UUID NOT NULL,
    "key" VARCHAR(200) NOT NULL,
    "class_id" UUID NOT NULL,
    "student_id" UUID,
    "kind" VARCHAR(30) NOT NULL,
    "ref_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "backfilled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "activity_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_reads" (
    "account_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_reads_pkey" PRIMARY KEY ("account_id","item_id")
);

-- CreateTable
CREATE TABLE "activity_read_marks" (
    "account_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "read_before" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "activity_read_marks_pkey" PRIMARY KEY ("account_id","student_id")
);

-- CreateIndex
CREATE INDEX "leave_copies_class_id_session_start_at_idx" ON "leave_copies"("class_id", "session_start_at");
CREATE INDEX "confirmation_copies_class_id_status_idx" ON "confirmation_copies"("class_id", "status");
CREATE UNIQUE INDEX "activity_items_key_key" ON "activity_items"("key");
CREATE INDEX "activity_items_class_id_occurred_at_idx" ON "activity_items"("class_id", "occurred_at");
CREATE INDEX "activity_items_student_id_occurred_at_idx" ON "activity_items"("student_id", "occurred_at");
CREATE INDEX "activity_items_ref_id_idx" ON "activity_items"("ref_id");

-- Backfill: Sessions held, one item per Student on the sheet.
INSERT INTO "activity_items" ("id", "key", "class_id", "student_id", "kind", "ref_id", "occurred_at", "data", "backfilled")
SELECT gen_random_uuid(), 'held:' || a.session_id || ':' || a.student_id, a.class_id, a.student_id,
       'SESSION_HELD', a.session_id, COALESCE(s.ends_at, a.changed_at),
       jsonb_build_object('sessionId', a.session_id, 'attendance', a.status,
                          'startsAt', to_char(COALESCE(s.starts_at, a.changed_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
       true
  FROM "attendance_records" a LEFT JOIN "class_sessions" s ON s.session_id = a.session_id
ON CONFLICT ("key") DO NOTHING;

-- Backfill: Session notes with a summary (for the whole Class).
INSERT INTO "activity_items" ("id", "key", "class_id", "student_id", "kind", "ref_id", "occurred_at", "data", "backfilled")
SELECT gen_random_uuid(), 'note:' || n.session_id, n.class_id, NULL, 'SESSION_NOTE', n.session_id,
       n.updated_at, jsonb_build_object('sessionId', n.session_id, 'topic', n.topic), true
  FROM "session_notes" n WHERE n.summary IS NOT NULL
ON CONFLICT ("key") DO NOTHING;

-- Backfill: materials and assignments (for the whole Class).
INSERT INTO "activity_items" ("id", "key", "class_id", "student_id", "kind", "ref_id", "occurred_at", "data", "backfilled")
SELECT gen_random_uuid(), 'material:' || m.id, m.class_id, NULL, 'MATERIAL', m.id, m.created_at,
       jsonb_build_object('materialId', m.id, 'title', m.title, 'materialKind', m.kind::text,
                          'sessionId', m.session_id), true
  FROM "materials" m
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "activity_items" ("id", "key", "class_id", "student_id", "kind", "ref_id", "occurred_at", "data", "backfilled")
SELECT gen_random_uuid(), 'assignment:' || x.id, x.class_id, NULL, 'ASSIGNMENT', x.id, x.created_at,
       jsonb_build_object('assignmentId', x.id, 'title', x.title,
                          'dueAt', to_char(x.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
       true
  FROM "assignments" x
ON CONFLICT ("key") DO NOTHING;

-- Backfill: graded and returned work (for the Student only).
INSERT INTO "activity_items" ("id", "key", "class_id", "student_id", "kind", "ref_id", "occurred_at", "data", "backfilled")
SELECT gen_random_uuid(),
       CASE WHEN s.status = 'GRADED' THEN 'graded:' ELSE 'returned:' END || s.id || ':' ||
         (extract(epoch FROM s.graded_at) * 1000)::bigint,
       x.class_id, s.student_id,
       CASE WHEN s.status = 'GRADED' THEN 'GRADED' ELSE 'RETURNED' END, s.id, s.graded_at,
       jsonb_build_object('assignmentId', x.id, 'submissionId', s.id, 'title', x.title,
                          'score', s.score, 'maxScore', x.max_score),
       true
  FROM "submissions" s JOIN "assignments" x ON x.id = s.assignment_id
 WHERE s.status IN ('GRADED', 'RETURNED') AND s.graded_at IS NOT NULL
ON CONFLICT ("key") DO NOTHING;
