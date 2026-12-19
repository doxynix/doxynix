-- DropIndex
DROP INDEX "analyses_repo_id_created_at_idx";

-- DropIndex
DROP INDEX "generated_fixes_pr_analysis_id_idx";

-- DropIndex
DROP INDEX "generated_fixes_repo_id_created_at_idx";

-- DropIndex
DROP INDEX "pull_request_analyses_repo_id_created_at_idx";

-- DropIndex
DROP INDEX "sessions_user_id_idx";

-- DropIndex
DROP INDEX "verification_tokens_identifier_hash_value_hash_key";

-- DropIndex
DROP INDEX "workspace_members_user_id_workspace_id_idx";

-- CreateIndex
CREATE INDEX "verification_tokens_identifier_hash_idx" ON "verification_tokens"("identifier_hash");

-- CreateIndex
CREATE INDEX "workspace_members_user_id_idx" ON "workspace_members"("user_id");
