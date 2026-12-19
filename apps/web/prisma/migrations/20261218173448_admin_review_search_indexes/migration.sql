-- CreateIndex
CREATE INDEX "pull_request_analyses_pr_number_idx" ON "pull_request_analyses"("pr_number");

-- CreateIndex
CREATE INDEX "pull_request_analyses_owner_trgm_idx" ON "pull_request_analyses" USING GIN ("owner" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "pull_request_analyses_repo_name_trgm_idx" ON "pull_request_analyses" USING GIN ("repo_name" gin_trgm_ops);
