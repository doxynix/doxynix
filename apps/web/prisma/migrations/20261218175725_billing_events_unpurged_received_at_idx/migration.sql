-- Prisma 6 cannot express a partial index predicate in schema.prisma; the nightly purge only scans
-- rows whose payload has not been cleared yet.
CREATE INDEX IF NOT EXISTS "billing_events_unpurged_received_at_idx"
ON "billing_events" ("received_at")
WHERE "payload" IS NOT NULL;
