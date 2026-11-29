-- docs/10 "Gửi hóa đơn qua email": each e-mail of an issued Invoice, to limit them to 3 per
-- Invoice per hour. A new table: nothing was e-mailed before, so nothing to backfill.

-- CreateTable
CREATE TABLE "invoice_emails" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "sent_by" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_emails_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "invoice_emails_invoice_id_sent_at_idx" ON "invoice_emails"("invoice_id", "sent_at");
