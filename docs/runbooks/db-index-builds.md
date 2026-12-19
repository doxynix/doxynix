# Database index builds

Operational note for the round-3 index migrations under `apps/web/prisma/migrations/`
(`20261218173448` through `20261218175725`). It applies to any index whose table may be too
large to build during a normal deployment.

## Why the migrations cannot use `CONCURRENTLY`

Prisma Migrate wraps every `migration.sql` in a transaction. PostgreSQL rejects
`CREATE INDEX CONCURRENTLY` / `DROP INDEX CONCURRENTLY` inside a transaction block, so the
migration files must use plain DDL. Plain `CREATE INDEX` takes a `SHARE` lock on the table
(blocks `INSERT`/`UPDATE`/`DELETE`, allows reads) and `DROP INDEX` takes an `ACCESS EXCLUSIVE`
lock (blocks reads and writes) for the whole statement. GIN trigram builds can take minutes to
hours on large tables, and long locks queue every later request on that table.

Never put `CONCURRENTLY` into a Prisma migration file. Never hand-edit a migration that has
already been applied — ship a new migration instead.

## Indexes in the round-3 migrations

### `20261218173448_admin_review_search_indexes`

```sql
CREATE INDEX "pull_request_analyses_pr_number_idx"
  ON "pull_request_analyses" ("pr_number");

CREATE INDEX "pull_request_analyses_owner_trgm_idx"
  ON "pull_request_analyses" USING GIN ("owner" gin_trgm_ops);

CREATE INDEX "pull_request_analyses_repo_name_trgm_idx"
  ON "pull_request_analyses" USING GIN ("repo_name" gin_trgm_ops);
```

### `20261218174004_analysis_status_recency_index`

```sql
DROP INDEX "analyses_repo_id_status_idx";

CREATE INDEX "analyses_repo_id_status_created_at_idx"
  ON "analyses" ("repo_id", "status", "created_at" DESC);
```

### `20261218174510_drop_redundant_indexes`

```sql
DROP INDEX "analyses_repo_id_created_at_idx";
DROP INDEX "generated_fixes_pr_analysis_id_idx";
DROP INDEX "generated_fixes_repo_id_created_at_idx";
DROP INDEX "pull_request_analyses_repo_id_created_at_idx";
DROP INDEX "sessions_user_id_idx";
DROP INDEX "verification_tokens_identifier_hash_value_hash_key";
DROP INDEX "workspace_members_user_id_workspace_id_idx";

CREATE INDEX "verification_tokens_identifier_hash_idx"
  ON "verification_tokens" ("identifier_hash");

CREATE INDEX "workspace_members_user_id_idx"
  ON "workspace_members" ("user_id");
```

### `20261218175116_audit_request_id_trgm_index`

```sql
CREATE INDEX "audit_logs_request_id_trgm_idx"
  ON "audit_logs" USING GIN ("request_id" gin_trgm_ops);
```

`audit_logs` is expected to be a large table; treat this migration as large-table by default.

### `20261218175725_billing_events_unpurged_received_at_idx`

```sql
CREATE INDEX IF NOT EXISTS "billing_events_unpurged_received_at_idx"
  ON "billing_events" ("received_at")
  WHERE "payload" IS NOT NULL;
```

## Choosing a path

- **Small/medium tables, or a planned maintenance window:** let normal Prisma Migrate run
  (`db:migrate-prod` / `prisma migrate deploy`). Pick a low-traffic window if the lock wait
  matters, and set `lock_timeout` on the deploy session if you would rather fail fast than queue
  traffic.
- **Large tables (notably `audit_logs`, and `billing_events` if large):** pre-create/drop the
  affected indexes online with `CONCURRENTLY` before deploying, then mark the migration applied
  so Prisma does not run the locking DDL.

## Manual online path (`CONCURRENTLY`)

Connect to production with `psql` **without** a transaction block (no `BEGIN`, no `psql -1`).
Every statement below runs in autocommit mode. Run each statement separately and wait for it to
finish; `CREATE INDEX CONCURRENTLY` can wait on long-running transactions and can leave an
invalid index if it fails.

For each statement in the migration, replace the plain DDL with its concurrent form:

```sql
-- creates: add CONCURRENTLY IF NOT EXISTS
CREATE INDEX CONCURRENTLY IF NOT EXISTS "audit_logs_request_id_trgm_idx"
  ON "audit_logs" USING GIN ("request_id" gin_trgm_ops);

-- drops: add CONCURRENTLY IF EXISTS
DROP INDEX CONCURRENTLY IF EXISTS "sessions_user_id_idx";
```

For `20261218174004` prefer building the replacement before dropping the old index:

```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS "analyses_repo_id_status_created_at_idx"
  ON "analyses" ("repo_id", "status", "created_at" DESC);

DROP INDEX CONCURRENTLY IF EXISTS "analyses_repo_id_status_idx";
```

For the other multi-statement migration (`20261218174510`) run all seven concurrent drops and
both concurrent creates listed above. For `20261218173448` run all three concurrent creates. For
`20261218175725` the partial `WHERE "payload" IS NOT NULL` predicate is preserved:

```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS "billing_events_unpurged_received_at_idx"
  ON "billing_events" ("received_at")
  WHERE "payload" IS NOT NULL;
```

### Verify validity before marking applied

A failed `CREATE INDEX CONCURRENTLY` leaves an `INVALID` index that the planner ignores but that
still costs write overhead. `IF NOT EXISTS` will silently skip such an index, so validate every
index created online:

```sql
SELECT c.relname AS index_name, i.indisvalid, i.indisready
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
WHERE c.relname IN (
  'pull_request_analyses_pr_number_idx',
  'pull_request_analyses_owner_trgm_idx',
  'pull_request_analyses_repo_name_trgm_idx',
  'analyses_repo_id_status_created_at_idx',
  'verification_tokens_identifier_hash_idx',
  'workspace_members_user_id_idx',
  'audit_logs_request_id_trgm_idx',
  'billing_events_unpurged_received_at_idx'
);
```

Every row must have `indisvalid = true` and `indisready = true`, and every expected index must
be present. If one is invalid, drop it concurrently and recreate it:

```sql
DROP INDEX CONCURRENTLY IF EXISTS "<invalid_index_name>";
-- then rerun the matching CREATE INDEX CONCURRENTLY statement
```

Also confirm that each index-to-drop is gone (`to_regclass('"sessions_user_id_idx"') IS NULL`
or the `pg_indexes` check).

### Mark the migration applied — only when complete

`prisma migrate resolve --applied <migration_name>` records the migration as done without running
its SQL. Mark a migration applied **only after every statement in that migration has been
executed and verified** (all creates valid, all drops gone). Marking it partially applied leaves
the missing DDL permanently unapplied, because Prisma will never rerun that migration.

```bash
# from the repo root; production credentials live in Doppler config prd
cd apps/web
doppler run -c prd -- bun prisma migrate resolve --applied 20261218173448_admin_review_search_indexes
doppler run -c prd -- bun prisma migrate resolve --applied 20261218174004_analysis_status_recency_index
doppler run -c prd -- bun prisma migrate resolve --applied 20261218174510_drop_redundant_indexes
doppler run -c prd -- bun prisma migrate resolve --applied 20261218175116_audit_request_id_trgm_index
doppler run -c prd -- bun prisma migrate resolve --applied 20261218175725_billing_events_unpurged_received_at_idx
```

Only resolve the migrations you handled manually; let `prisma migrate deploy` apply the rest.

Note `20261218175725` is the only one of these migrations that uses `IF NOT EXISTS` in its
shipped SQL. If its index was pre-created online, still resolve it as applied; do not let deploy
run it again and report success while relying on `IF NOT EXISTS`. The other migrations use plain
statements and would fail on re-run if their indexes already exist, which is why resolve is
required for every manually handled migration.

## After deploy

```bash
bun --filter @doxynix/web with-doppler "prisma migrate status"
bun --filter @doxynix/web with-doppler "prisma migrate deploy"
```

`migrate status` must report no pending or failed migrations. Check `pg_index` validity once more
after deploy for the new indexes, and run `check:index-parity` if the benchmark clone is
configured. If any index is missing, invalid, or an extra drift migration appeared, stop and
investigate before rolling forward.
