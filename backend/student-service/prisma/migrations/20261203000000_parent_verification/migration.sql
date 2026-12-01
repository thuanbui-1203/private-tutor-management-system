-- Parent verification (docs/hoc-sinh-phu-huynh.md G1, Q1): a primary Parent who pays must be
-- verified by Staff or an Admin before the child's first paid enrollment. Every Parent that
-- exists today counts as verified (old data is never blocked); new rows default to PENDING and
-- the code sets VERIFIED for Parents the centre or a Tutor entered.
CREATE TYPE "ParentVerification" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

ALTER TABLE "parents"
  ADD COLUMN "verification" "ParentVerification" NOT NULL DEFAULT 'VERIFIED',
  ADD COLUMN "reviewed_by" UUID,
  ADD COLUMN "reviewed_at" TIMESTAMPTZ(6),
  ADD COLUMN "rejection_reason" VARCHAR(500);

ALTER TABLE "parents" ALTER COLUMN "verification" SET DEFAULT 'PENDING';

CREATE INDEX "parents_verification_idx" ON "parents"("verification");
