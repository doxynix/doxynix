-- DropIndex
DROP INDEX "analyses_repo_id_status_idx";

-- CreateIndex
CREATE INDEX "analyses_repo_id_status_created_at_idx" ON "analyses"("repo_id", "status", "created_at" DESC);
