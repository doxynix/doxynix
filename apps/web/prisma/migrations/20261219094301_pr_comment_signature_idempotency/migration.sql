-- AlterTable
ALTER TABLE "pull_request_comments" ADD COLUMN "signature" TEXT;

-- Backfill AI comment signatures from the deterministic marker in the body and collapse duplicate
-- AI rows so the nullable-signature unique index can be created on existing data.
WITH parsed AS (
  SELECT "id", "analysis_id", "created_at",
         substring("body" from '<!-- doxynix-signature: ([0-9a-f]{16}) -->') AS "signature"
  FROM "pull_request_comments"
), ranked AS (
  SELECT "id",
         row_number() OVER (
           PARTITION BY "analysis_id", "signature"
           ORDER BY "created_at" ASC, "id" ASC
         ) AS rn
  FROM parsed
  WHERE "signature" IS NOT NULL
)
DELETE FROM "pull_request_comments" c
USING ranked r
WHERE c."id" = r."id" AND r.rn > 1;

UPDATE "pull_request_comments"
SET "signature" = substring("body" from '<!-- doxynix-signature: ([0-9a-f]{16}) -->')
WHERE "signature" IS NULL
  AND substring("body" from '<!-- doxynix-signature: ([0-9a-f]{16}) -->') IS NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "pull_request_comments_analysis_id_signature_key"
ON "pull_request_comments"("analysis_id", "signature");
