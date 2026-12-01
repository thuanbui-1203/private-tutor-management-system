-- Recruitment of Tutors (docs/11 §4, S3): a CV credential, the CV round, one invitation to the
-- interview and the trial teaching, the two results, then hired or rejected.
ALTER TYPE "CredentialKind" ADD VALUE 'CV';

CREATE TYPE "RecruitmentStage" AS ENUM ('APPLIED', 'CV_PASSED', 'INVITED', 'HIRED', 'REJECTED');
CREATE TYPE "RoundResult" AS ENUM ('PASSED', 'FAILED');

CREATE TABLE "recruitments" (
    "tutor_id" UUID NOT NULL,
    "stage" "RecruitmentStage" NOT NULL DEFAULT 'APPLIED',
    "applied_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cv_passed_at" TIMESTAMPTZ(6),
    "cv_passed_by" UUID,
    "cv_note" VARCHAR(500),
    "interview_at" TIMESTAMPTZ(6),
    "trial_at" TIMESTAMPTZ(6),
    "online" BOOLEAN,
    "place" VARCHAR(300),
    "trial_subject" VARCHAR(50),
    "invite_note" VARCHAR(1000),
    "invited_at" TIMESTAMPTZ(6),
    "invited_by" UUID,
    "interview_result" "RoundResult",
    "interview_note" VARCHAR(500),
    "interview_recorded_at" TIMESTAMPTZ(6),
    "trial_result" "RoundResult",
    "trial_note" VARCHAR(500),
    "trial_recorded_at" TIMESTAMPTZ(6),
    "decided_at" TIMESTAMPTZ(6),
    "decided_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "recruitments_pkey" PRIMARY KEY ("tutor_id"),
    -- An invitation is whole: both dates, the place and the subject together.
    CONSTRAINT "recruitments_invitation_whole" CHECK (
      (invited_at IS NULL AND interview_at IS NULL AND trial_at IS NULL AND place IS NULL
        AND trial_subject IS NULL AND online IS NULL)
      OR (invited_at IS NOT NULL AND interview_at IS NOT NULL AND trial_at IS NOT NULL
        AND place IS NOT NULL AND trial_subject IS NOT NULL AND online IS NOT NULL)
    ),
    -- Hired only with both rounds passed, except the Tutors hired before recruitment existed.
    CONSTRAINT "recruitments_hired_passed" CHECK (
      stage <> 'HIRED' OR invited_at IS NULL
      OR (interview_result = 'PASSED' AND trial_result = 'PASSED')
    )
);
CREATE INDEX "recruitments_stage_idx" ON "recruitments"("stage");
ALTER TABLE "recruitments" ADD CONSTRAINT "recruitments_tutor_id_fkey"
  FOREIGN KEY ("tutor_id") REFERENCES "tutor_profiles"("tutor_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill. A Tutor verified once (hired in S2, possibly suspended since) counts as hired; a
-- profile waiting for a review or sent back for changes is at the CV round; a rejected one stays
-- rejected. Drafts have no recruitment yet.
INSERT INTO recruitments (tutor_id, stage, applied_at, decided_at, updated_at)
SELECT p.tutor_id,
       CASE
         WHEN p.verified_at IS NOT NULL OR p.code_number IS NOT NULL THEN 'HIRED'
         WHEN p.status = 'REJECTED' THEN 'REJECTED'
         ELSE 'APPLIED'
       END::"RecruitmentStage",
       COALESCE(p.submitted_at, p.hired_at, p.verified_at, p.created_at),
       CASE
         WHEN p.verified_at IS NOT NULL OR p.code_number IS NOT NULL
           THEN COALESCE(p.hired_at, p.verified_at)
         WHEN p.status = 'REJECTED' THEN p.updated_at
       END,
       now()
  FROM tutor_profiles p
 WHERE p.verified_at IS NOT NULL
    OR p.code_number IS NOT NULL
    OR p.status IN ('SUBMITTED', 'NEEDS_CHANGES', 'REJECTED');
