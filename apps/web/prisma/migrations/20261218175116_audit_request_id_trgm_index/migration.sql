-- CreateIndex
CREATE INDEX "audit_logs_request_id_trgm_idx" ON "audit_logs" USING GIN ("request_id" gin_trgm_ops);
