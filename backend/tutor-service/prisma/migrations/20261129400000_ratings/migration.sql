-- docs/08 P6 (§5.2, BR-TU-05): ratings of Tutors approved by Staff, for the directory's average
-- and public comments. No rating existed before P6, so there is nothing to copy.

-- CreateTable
CREATE TABLE "tutor_ratings" (
    "rating_id" UUID NOT NULL,
    "tutor_id" UUID NOT NULL,
    "score" SMALLINT NOT NULL,
    "comment" VARCHAR(1000),
    "month" CHAR(7) NOT NULL,
    "approved_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tutor_ratings_pkey" PRIMARY KEY ("rating_id")
);

-- CreateIndex
CREATE INDEX "tutor_ratings_tutor_id_approved_at_idx" ON "tutor_ratings"("tutor_id", "approved_at");
