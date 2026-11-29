-- docs/10 "Học phí dự kiến": a copy of the centre's listed price list, kept from
-- PriceListChanged (class-service). class-service's list is new too (empty), so there is nothing
-- to copy: the first change the Admin makes fills it.

-- CreateTable
CREATE TABLE "listed_prices" (
    "id" UUID NOT NULL,
    "subject" VARCHAR(50) NOT NULL,
    "grade_from" SMALLINT NOT NULL,
    "grade_to" SMALLINT NOT NULL,
    "mode" VARCHAR(10) NOT NULL,
    "fee_type" VARCHAR(20) NOT NULL,
    "amount" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,

    CONSTRAINT "listed_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "listed_price_versions" (
    "id" INTEGER NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "listed_price_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "listed_prices_subject_idx" ON "listed_prices"("subject");

-- The one version row, older than any event.
INSERT INTO "listed_price_versions" ("id", "changed_at") VALUES (1, '1970-01-01T00:00:00Z');
