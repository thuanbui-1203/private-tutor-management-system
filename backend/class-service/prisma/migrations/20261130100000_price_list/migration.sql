-- docs/10 "Học phí dự kiến": the centre's listed price list, set by the Admin. A new table, so
-- there is nothing to backfill: the list starts empty and the Tutor directory shows no estimate
-- until the Admin adds rows.

-- CreateTable
CREATE TABLE "price_list" (
    "id" UUID NOT NULL,
    "subject" VARCHAR(50) NOT NULL,
    "grade_from" SMALLINT NOT NULL,
    "grade_to" SMALLINT NOT NULL,
    "mode" "ClassMode" NOT NULL,
    "fee_type" "FeeType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "created_by" UUID NOT NULL,
    "updated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "price_list_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "price_list_grades" CHECK ("grade_from" BETWEEN 1 AND 12 AND "grade_to" BETWEEN "grade_from" AND 12),
    CONSTRAINT "price_list_amount" CHECK ("amount" > 0)
);

-- CreateIndex
CREATE INDEX "price_list_subject_idx" ON "price_list"("subject");

-- One amount per subject (any case), grade range, mode, fee type and start date.
CREATE UNIQUE INDEX "price_list_key" ON "price_list"
  (lower("subject"), "grade_from", "grade_to", "mode", "fee_type", "effective_from");
