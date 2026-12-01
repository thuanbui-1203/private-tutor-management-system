-- Hourly pay by rank (docs/11 §1, S2). A Session is paid rate × its SCHEDULED hours; the rate is
-- the Tutor's rank's (C 50.000, TC 70.000, TT 85.000 VND / hour; a new rank pays from the next
-- month) unless an Admin gave the Class its own rate in "Đề xuất gia sư". Work already valued
-- before this keeps its per-Session amount (hourly = false): earned pay never changes.

-- Class kind: TRIAL Classes show their pay as "Phí học thử". Before this, billing did not keep
-- it: a trial Class is the one that got its PayRate from ClassCreated.trialPay at '2000-01' and
-- is free (PER_SESSION, 0, absences not charged).
ALTER TABLE "fee_policies" ADD COLUMN "kind" VARCHAR(10) NOT NULL DEFAULT 'REGULAR';
UPDATE fee_policies f SET kind = 'TRIAL'
 WHERE f.fee_type = 'PER_SESSION' AND f.fee_amount = 0 AND NOT f.charge_absent
   AND EXISTS (SELECT 1 FROM pay_rates r WHERE r.class_id = f.class_id AND r.effective_from = '2000-01');

CREATE TABLE "rank_rates" (
    "rank" VARCHAR(2) NOT NULL,
    "effective_from" CHAR(7) NOT NULL,
    "amount" INTEGER NOT NULL,
    CONSTRAINT "rank_rates_pkey" PRIMARY KEY ("rank", "effective_from")
);
INSERT INTO rank_rates (rank, effective_from, amount)
VALUES ('C', '2000-01', 50000), ('TC', '2000-01', 70000), ('TT', '2000-01', 85000);

CREATE TABLE "tutor_ranks" (
    "tutor_id" UUID NOT NULL,
    "effective_from" CHAR(7) NOT NULL,
    "rank" VARCHAR(2) NOT NULL,
    "code" VARCHAR(12) NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "tutor_ranks_pkey" PRIMARY KEY ("tutor_id", "effective_from")
);

CREATE TABLE "class_pay_overrides" (
    "class_id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "tutor_id" UUID NOT NULL,
    "rate_per_hour" INTEGER NOT NULL,
    "set_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "class_pay_overrides_pkey" PRIMARY KEY ("class_id", "effective_from")
);

CREATE TABLE "session_times" (
    "session_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "session_times_pkey" PRIMARY KEY ("session_id")
);

ALTER TABLE "work_items" ADD COLUMN "hourly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "work_items" ADD COLUMN "minutes" INTEGER;
ALTER TABLE "work_items" ADD COLUMN "rate_source" VARCHAR(10);
ALTER TABLE "work_items" ADD COLUMN "rank" VARCHAR(2);
CREATE INDEX "work_items_class_id_period_idx" ON "work_items"("class_id", "period");

-- A WORK item is worth its rate per Session (legacy) or rate × minutes / 60 (hourly), rounded to
-- the đồng, when someone came; 0 when nobody did; or still unknown (NULL).
ALTER TABLE "work_items" DROP CONSTRAINT "work_items_amount";
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_amount" CHECK (
  "kind" = 'ADJUSTMENT' OR "amount" IS NULL
  OR "amount" = CASE
    WHEN NOT "attended" THEN 0
    WHEN "hourly" THEN round("rate" * "minutes" / 60.0)
    ELSE "rate"
  END
);

-- Work still waiting for an Admin's per-Session rate becomes hourly at rank C (every Tutor
-- starts at C). Its amount stays unknown until the Session's length arrives (SessionChanged,
-- republished by schedule-service's migration of the same release); nobody came = 0 as before.
UPDATE work_items
   SET hourly = true, rate = 50000, rank = 'C', rate_source = 'RANK',
       amount = CASE WHEN attended THEN NULL ELSE 0 END
 WHERE rate IS NULL AND payout_id IS NULL AND kind = 'WORK';
