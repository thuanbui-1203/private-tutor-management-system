-- docs/11 §5 (S4): Tutor violations, detected by the system or recorded by hand, with the
-- Tutor's explanation, the Admin's decision, the penalty and the dismissal alert.
CREATE TYPE "ViolationType" AS ENUM ('LATE_START', 'EARLY_END', 'NOTES_MISSING', 'HOMEWORK_UNGRADED', 'LATE_CANCEL', 'PAID_LEAVE', 'UNEXCUSED_ABSENCE', 'ATTITUDE', 'ABANDON_CLASS', 'QUIT');
CREATE TYPE "ViolationSeverity" AS ENUM ('LIGHT', 'LEAVE', 'HEAVY');
CREATE TYPE "ViolationStatus" AS ENUM ('AWAITING_EXPLANATION', 'PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'AUTO_PENALIZED');
CREATE TYPE "ViolationOutcome" AS ENUM ('NONE', 'WARNING', 'FINE', 'DISMISSAL', 'ADMIN_DECIDES');
CREATE TYPE "DismissalDecision" AS ENUM ('DISMISSED', 'KEPT');

CREATE TABLE "tutor_violations" (
    "id" UUID NOT NULL,
    "tutor_id" UUID NOT NULL,
    "type" "ViolationType" NOT NULL,
    "severity" "ViolationSeverity" NOT NULL,
    "occurrence" SMALLINT NOT NULL,
    "outcome" "ViolationOutcome" NOT NULL,
    "penalty" INTEGER NOT NULL,
    "status" "ViolationStatus" NOT NULL DEFAULT 'AWAITING_EXPLANATION',
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "period" CHAR(7) NOT NULL,
    "session_id" UUID,
    "class_id" UUID,
    "detail" VARCHAR(500) NOT NULL,
    "source_key" VARCHAR(100),
    "recorded_by" UUID,
    "recorded_by_role" VARCHAR(10),
    "explain_by" TIMESTAMPTZ(6) NOT NULL,
    "explanation" VARCHAR(1000),
    "explained_at" TIMESTAMPTZ(6),
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(500),
    "penalty_at" TIMESTAMPTZ(6),
    "dismissal" "DismissalDecision",
    "dismissal_by" UUID,
    "dismissal_at" TIMESTAMPTZ(6),
    "dismissal_note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tutor_violations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tutor_violations_occurrence_check" CHECK ("occurrence" >= 1),
    CONSTRAINT "tutor_violations_penalty_check" CHECK ("penalty" >= 0),
    -- Only a paid leave or a fine costs money; a warning, a dismissal or an Admin's call costs none.
    CONSTRAINT "tutor_violations_penalty_outcome_check"
      CHECK (("penalty" > 0) = ("outcome" = 'FINE')),
    -- A penalty is applied only to a REJECTED or AUTO_PENALIZED violation.
    CONSTRAINT "tutor_violations_penalty_at_check"
      CHECK ("penalty_at" IS NULL OR "status" IN ('REJECTED', 'AUTO_PENALIZED')),
    CONSTRAINT "tutor_violations_explained_check"
      CHECK (("explanation" IS NULL) = ("explained_at" IS NULL)),
    CONSTRAINT "tutor_violations_period_check" CHECK ("period" ~ '^\d{4}-(0[1-9]|1[0-2])$')
);

CREATE UNIQUE INDEX "tutor_violations_source_key_key" ON "tutor_violations"("source_key");
CREATE INDEX "tutor_violations_tutor_id_type_occurred_at_idx" ON "tutor_violations"("tutor_id", "type", "occurred_at");
CREATE INDEX "tutor_violations_status_explain_by_idx" ON "tutor_violations"("status", "explain_by");
CREATE INDEX "tutor_violations_created_at_idx" ON "tutor_violations"("created_at");

CREATE TABLE "session_checks" (
    "session_id" UUID NOT NULL,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by_role" VARCHAR(10),
    "started_at" TIMESTAMPTZ(6),
    "ended_at" TIMESTAMPTZ(6),
    "notes_at" TIMESTAMPTZ(6),
    "changed_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "session_checks_pkey" PRIMARY KEY ("session_id")
);
