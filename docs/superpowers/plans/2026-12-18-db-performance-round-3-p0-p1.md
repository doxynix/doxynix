# DB Performance Round 3 — P0/P1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the verified P0/P1 items from the 2026-12-02 PostgreSQL & Prisma audit (`db-performance-backlog.pdf`: items 01, 02, 03, 06, 07, 10, 13), correcting the backlog's invalid index and race assumptions.

**Architecture:** Six application/migration changes plus one typed-SQL fix. Schema changes are made only in `apps/web/prisma/models/*.zmodel`; Prisma migrations are generated from them. The one index Prisma 6 cannot express (a `.partial` billing-events index) is a hand-written migration. Behaviour is pinned by unit tests for the auth adapter's mocked delegate boundary and by integration tests against real Postgres for the timezone bounds and query plans.

**Tech Stack:** Bun, Turborepo, TypeScript, Prisma 6.19.3, ZenStack, PostgreSQL 18, Vitest (unit + integration), Doppler-wrapped `apps/web` scripts.

**Spec:** `/home/karen/Загрузки/db-performance-backlog.pdf` plus the verification notes in this plan. Out of scope: items 04, 05, 08, 09, 11, 12 (see "Out of scope and why").

> **Correction after Task 1 execution (2026-12-18):** Item 01 is a false alarm for this stack. `@prisma/adapter-pg` / `@prisma/adapter-neon` serialize JS `Date` parameters as naive UTC text (`YYYY-MM-DD HH:MM:SS`, no offset), so the existing `($n::timestamp) AT TIME ZONE 'UTC'` bounds are already timezone-independent; changing them to `$n::timestamptz` reintroduces session-timezone dependence and fails the new integration test. Task 1 therefore delivers only the new regression test (`apps/web/src/tests/integration/billing-usage-days.test.ts`); `getBillingUsageDays.sql` stays unchanged.

## Global Constraints

- Bun only: no `npm`, `yarn`, `pnpm`, ESLint or Prettier. Use `bun --filter @doxynix/web ...`; there is no root `with-doppler` script.
- Never hand-edit `apps/web/prisma/schema.prisma`. Edit `apps/web/prisma/models/*.zmodel` and let `scripts/zenstack-gen.ts` regenerate it.
- Never edit generated `node_modules/.prisma/client/sql/*` files. After changing a file in `apps/web/prisma/sql/`, run `bun --filter @doxynix/web db:generate`.
- `db:generate`, `db:migrate` and `test:int` require Doppler locally (`CI=true` bypasses). Run generation and integration tests serially; `db:generate` must never overlap an integration run (ZenStack rewrites `node_modules/.zenstack`).
- `test:int` resets whatever `DATABASE_URL` Doppler injects to `<name>_test` with `prisma db push --force-reset`; never run two integration suites at once.
- Prisma migrations run inside a transaction. Do **not** put `CREATE INDEX CONCURRENTLY` / `DROP INDEX CONCURRENTLY` into a Prisma migration.
- Commit messages: Conventional Commits, `type(scope): description`, scope `web` or `db`, subject ≤ 72 chars, no trailing period, no ticket in the subject. Never use `--no-verify`.
- Before claiming completion run `bun run validate` (full gate) and the targeted integration tests listed in the tasks.
- Do not modify unrelated working-tree changes in `docs/` that were already present when this plan starts.

---

## File map

| File | Responsibility | Task |
| --- | --- | --- |
| `apps/web/prisma/sql/getBillingUsageDays.sql` | UTC usage-day period bounds as `timestamptz` | 1 |
| `apps/web/src/tests/integration/billing-usage-days.test.ts` | New integration test: identical usage-day rows under UTC/Tokyo/Los Angeles | 1 |
| `apps/web/src/server/core/auth/auth-adapter.ts` | `delete` becomes one race-safe `deleteMany` | 2 |
| `apps/web/src/server/core/auth/auth-adapter.test.ts` | Unit contract for adapter `delete` | 2 |
| `apps/web/prisma/models/review.zmodel` | PR-analysis trigram/pr-number indexes; analysis status+recency index; duplicate-index cleanup | 3, 4, 5 |
| `apps/web/prisma/models/auth.zmodel` | Drop redundant `Session(userId)`; replace Verification composite unique with `identifierHash` index | 5 |
| `apps/web/prisma/models/workspace.zmodel` | Narrow `WorkspaceMember(userId, workspaceId)` to `(userId)` | 5 |
| `apps/web/prisma/models/core.zmodel` | `AuditLog.requestId` trigram index | 6 |
| `apps/web/prisma/migrations/` | Generated migration per zmodel task; one hand-written partial-index migration | 3–7 |
| `apps/web/src/tests/integration/index-usage.test.ts` | Index presence + `EXPLAIN` plan tests for all new/dropped indexes | 3–7 |

## Out of scope and why

- **04 `users(role, banned)`** — the query is real (`ACTIVE_ADMIN_WHERE`), but it runs only on ban/delete/role-change and the table is small; defer as a cheap micro-optimization.
- **05 comment retry dedupe** — the retry path is already deduped by `doxynix-signature` in `comment-poster.ts`; a transaction alone does not prevent concurrent duplicates, and `postComments` returns a review id rather than per-comment ids. Needs a non-null signature column/design decision, not an index.
- **08 adapter pre-read** — `incrementOne` uses three queries after `77de0bbd`; optimizing it safely needs `updateManyAndReturn` or a unique-where contract decision. Separate task.
- **09 `reconcileMissingLocal`** — the recommended in-memory `seen.has(...)` filtering is already implemented; there is no `notIn` in the billing slice. Close as done.
- **11 `memberCountFor` cache write** — one-line micro-optimization, page-scoped; defer.
- **12 covering `usage_events` index** — growth-only optimization; `INCLUDE` needs a raw migration and a check that no keyset consumer needs `id`. Measure first.
- **GeneratedFix / ChatMessage extra duplicates** — `GeneratedFix` has the same two prefix duplicates and is included in Task 5 because that task is already the index-cleanup migration. `ChatMessage(sessionId, createdAt ASC)` is intentionally left alone (existing test documents either direction serving the history scan).

---

### Task 1: [01] Make billing usage-day boundaries timezone-independent

**Files:**
- Modify: `apps/web/prisma/sql/getBillingUsageDays.sql:21-22`
- Create: `apps/web/src/tests/integration/billing-usage-days.test.ts`

**Interfaces:**
- Consumes: generated `getBillingUsageDays(workspaceId: string, periodStart: Date, periodEnd: Date)` from `@prisma/client/sql`.
- Produces: none.

- [ ] **Step 1: Write the failing integration test**

Create `apps/web/src/tests/integration/billing-usage-days.test.ts`:

```ts
import { getBillingUsageDays } from "@prisma/client/sql";
import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/core/db";

import { cleanupDatabase, createTestUser } from "../helpers";

const PERIOD_START = new Date("2026-11-01T00:00:00.000Z");
const PERIOD_END = new Date("2026-12-01T00:00:00.000Z");

async function runUsageDaysUnderTimeZone(workspaceId: string, timeZone: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL TimeZone = '${timeZone}'`);
    return tx.$queryRawTyped(getBillingUsageDays(workspaceId, PERIOD_START, PERIOD_END));
  });
}

async function seedEvent(
  workspaceId: string,
  idempotencyKey: string,
  kind: "ANALYSIS" | "SETTLE",
  occurredAt: Date,
  tokens = 0,
) {
  await prisma.usageEvent.create({
    data: {
      idempotencyKey,
      inputTokens: tokens,
      kind,
      occurredAt,
      workspaceId,
    },
  });
}

describe("getBillingUsageDays time zone handling", () => {
  beforeEach(cleanupDatabase);

  it("returns identical rows under every session TimeZone", async () => {
    const { workspace } = await createTestUser("UsageDaysTimeZone");

    // In-window rows at both UTC edges plus rows just outside them. A session-zone shift in the
    // bounds drops the in-window rows under Tokyo and pulls the outside rows in under Los Angeles.
    await seedEvent(workspace.id, "in-start", "ANALYSIS", new Date("2026-11-01T00:30:00.000Z"));
    await seedEvent(
      workspace.id,
      "in-end",
      "SETTLE",
      new Date("2026-11-30T23:30:00.000Z"),
      120,
    );
    await seedEvent(
      workspace.id,
      "before-start",
      "ANALYSIS",
      new Date("2026-10-31T20:00:00.000Z"),
    );
    await seedEvent(workspace.id, "after-end", "SETTLE", new Date("2026-12-01T03:00:00.000Z"), 999);

    const utc = await runUsageDaysUnderTimeZone(workspace.id, "UTC");
    const tokyo = await runUsageDaysUnderTimeZone(workspace.id, "Asia/Tokyo");
    const losAngeles = await runUsageDaysUnderTimeZone(workspace.id, "America/Los_Angeles");

    expect(tokyo).toEqual(utc);
    expect(losAngeles).toEqual(utc);
    expect(utc).toEqual([
      { analyses: 1, date: "2026-11-01", tokens: 0 },
      { analyses: 0, date: "2026-11-30", tokens: 120 },
    ]);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails on the current SQL**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/billing-usage-days.test.ts
```

Expected: FAIL — `tokyo` and `losAngeles` differ from `utc` because `($2::timestamp) AT TIME ZONE 'UTC'` shifts the bounds in non-UTC sessions.

- [ ] **Step 3: Fix the SQL bounds**

In `apps/web/prisma/sql/getBillingUsageDays.sql`, replace the two `WHERE` bounds:

```sql
WHERE workspace_id = $1::uuid
  AND occurred_at >= $2::timestamptz
  AND occurred_at < $3::timestamptz
```

Leave the `GROUP BY` / `ORDER BY` `(occurred_at AT TIME ZONE 'UTC')::date` expressions unchanged: they intentionally project to UTC calendar days.

- [ ] **Step 4: Regenerate the typed SQL client**

Run:

```bash
bun --filter @doxynix/web db:generate
```

Expected: exits 0; `node_modules/.prisma/client/sql/getBillingUsageDays.js` now embeds `$2::timestamptz` / `$3::timestamptz`.

- [ ] **Step 5: Run the integration test and the existing billing view unit test**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/billing-usage-days.test.ts
bun --filter @doxynix/web test src/server/modules/billing/billing.view.test.ts
```

Expected: both PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/prisma/sql/getBillingUsageDays.sql apps/web/src/tests/integration/billing-usage-days.test.ts
git commit -m "fix(web): use timestamptz for billing usage day bounds"
```

---

### Task 2: [02] Make the auth adapter `delete` race-safe

**Files:**
- Modify: `apps/web/src/server/core/auth/auth-adapter.ts:129-139`
- Modify: `apps/web/src/server/core/auth/auth-adapter.test.ts:557-584`

**Interfaces:**
- Consumes: existing `ModelDelegate.deleteMany({ where })` and `mapWhere(conditions)`.
- Produces: `delete` resolves without throwing when the row disappears concurrently; no return value.

- [ ] **Step 1: Replace the `adapter delete` unit block with the failing contract tests**

In `apps/web/src/server/core/auth/auth-adapter.test.ts`, replace the two tests under `describe("adapter delete", ...)` with:

```ts
describe("adapter delete", () => {
  it("deletes the matched rows in one statement and resolves", async () => {
    const client = buildClient();
    client.session.deleteMany.mockResolvedValue({ count: 1 });

    await expect(
      buildAdapter(client).delete({
        model: "session",
        where: [{ field: "token", value: "session-token-abc" }],
      }),
    ).resolves.toBeUndefined();

    expect(client.session.deleteMany).toHaveBeenCalledWith({
      where: { tokenHash: expect.stringMatching(SHA256_HEX) },
    });
    expect(client.session.findFirst).not.toHaveBeenCalled();
    expect(client.session.delete).not.toHaveBeenCalled();
  });

  // breaks when: delete goes back to findFirst + delete, which throws P2025 when a concurrent
  // logout removes the session between the two statements.
  it("resolves when a concurrent delete already removed the row", async () => {
    const client = buildClient();
    client.session.deleteMany.mockResolvedValue({ count: 0 });

    await expect(
      buildAdapter(client).delete({
        model: "session",
        where: [{ field: "id", value: "missing" }],
      }),
    ).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 2: Run the unit suite for the adapter and confirm it fails**

Run:

```bash
bun --filter @doxynix/web test src/server/core/auth/auth-adapter.test.ts
```

Expected: FAIL — current `delete` calls `findFirst` and never calls `deleteMany`.

- [ ] **Step 3: Implement `delete` with one `deleteMany`**

In `apps/web/src/server/core/auth/auth-adapter.ts`, replace the `delete` method with:

```ts
    delete: async ({ model, where }) => {
      const delegate = delegateFor(client, model);
      const prismaWhere = mapWhere(where);

      await delegate.deleteMany({ where: prismaWhere });
    },
```

Do not change `consumeOne`: its `P2025` catch and `consumeOne` unit test already cover the verification-token race.

- [ ] **Step 4: Run the adapter tests again**

Run:

```bash
bun --filter @doxynix/web test src/server/core/auth/auth-adapter.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server/core/auth/auth-adapter.ts apps/web/src/server/core/auth/auth-adapter.test.ts
git commit -m "fix(web): use deleteMany for race-safe auth adapter delete"
```

---

### Task 3: [03] Add admin review search indexes for owner, repo name and PR number

**Files:**
- Modify: `apps/web/prisma/models/review.zmodel` (`model PullRequestAnalysis` index block)
- Generated: `apps/web/prisma/schema.prisma`, new migration under `apps/web/prisma/migrations/*_admin_review_search_indexes/`
- Modify: `apps/web/src/tests/integration/index-usage.test.ts`

**Interfaces:**
- Consumes: existing `ROWS_FOR_MEANINGFUL_PLAN`, `ExplainRow`, `collectIndexNames`, `createTestUser`.
- Produces: `createRepoForIndexTest(label: string, githubId: number)` helper for use by Task 4; new indexes `pull_request_analyses_owner_trgm_idx`, `pull_request_analyses_repo_name_trgm_idx`, `pull_request_analyses_pr_number_idx`.

- [ ] **Step 1: Add the failing index-usage test and repository helper**

In `apps/web/src/tests/integration/index-usage.test.ts`, add this helper after the `collectNodeIndexNames` function:

```ts
async function createRepoForIndexTest(label: string, githubId: number) {
  const owner = await createTestUser(label);
  const slug = label.toLowerCase();

  return prisma.repo.create({
    data: {
      createdByUserId: owner.user.id,
      defaultBranch: "main",
      githubId,
      name: `${slug}-repo`,
      owner: slug,
      url: `https://github.com/${slug}/${slug}-repo`,
      workspaceId: owner.workspace.id,
    },
  });
}
```

Add this test inside `describe("index usage", ...)`, after the existing `verification_tokens` test:

```ts
  it("indexes the admin review search on owner, repository name and PR number", async () => {
    const indexNames = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text FROM pg_indexes WHERE tablename = 'pull_request_analyses';`;
    expect(indexNames.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        "pull_request_analyses_owner_trgm_idx",
        "pull_request_analyses_repo_name_trgm_idx",
        "pull_request_analyses_pr_number_idx",
      ]),
    );

    const repo = await createRepoForIndexTest("AdminReviewIndex", 990_000_011);
    await prisma.$executeRawUnsafe(`
      INSERT INTO pull_request_analyses (repo_id, pr_number, owner, repo_name, head_sha, base_sha, created_at)
      SELECT '${repo.id}'::uuid, i, ('owner-' || i)::citext, ('repo-' || i)::citext, 'head', 'base',
             NOW() - (i || ' minutes')::interval
      FROM generate_series(1, ${ROWS_FOR_MEANINGFUL_PLAN}) AS i;
    `);
    await prisma.$executeRawUnsafe("ANALYZE pull_request_analyses;");

    const ownerPlan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT id FROM pull_request_analyses
      WHERE owner::text ILIKE '%owner-19999%'
      ORDER BY created_at DESC, id DESC LIMIT 20;`;
    expect(collectIndexNames(ownerPlan[0]?.["QUERY PLAN"] ?? [])).toContain(
      "pull_request_analyses_owner_trgm_idx",
    );

    const repoNamePlan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT id FROM pull_request_analyses
      WHERE repo_name::text ILIKE '%repo-19999%'
      ORDER BY created_at DESC, id DESC LIMIT 20;`;
    expect(collectIndexNames(repoNamePlan[0]?.["QUERY PLAN"] ?? [])).toContain(
      "pull_request_analyses_repo_name_trgm_idx",
    );

    const prNumberPlan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT id FROM pull_request_analyses
      WHERE pr_number = 19999
      ORDER BY created_at DESC, id DESC LIMIT 20;`;
    expect(collectIndexNames(prNumberPlan[0]?.["QUERY PLAN"] ?? [])).toContain(
      "pull_request_analyses_pr_number_idx",
    );
  });
```

Note: Prisma emits `"owner"::text ILIKE ...` for `contains` + `mode: "insensitive"` on a citext column (documented in `repo.service.ts:27-29`). The index is declared on the cited column with `gin_trgm_ops`, which is text-coercible; the `::text` query form is what the planner matches.

- [ ] **Step 2: Run the test and confirm it fails**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
```

Expected: FAIL — the three index names are missing from `pg_indexes`.

- [ ] **Step 3: Add the indexes to `PullRequestAnalysis`**

In `apps/web/prisma/models/review.zmodel`, inside `model PullRequestAnalysis`, add next to the existing `@@index` lines:

```prisma
  @@index([prNumber])
  @@index([owner(ops: raw("gin_trgm_ops"))], type: Gin, map: "pull_request_analyses_owner_trgm_idx")
  @@index([repoName(ops: raw("gin_trgm_ops"))], type: Gin, map: "pull_request_analyses_repo_name_trgm_idx")
```

Keep `buildWhereClause` in `admin-review.service.ts` unchanged: it already searches `owner`/`repoName` with `contains` + `mode: "insensitive"` and `prNumber` by equality. Do not add the backlog's combined `(owner || '/' || repo_name)` expression index; it does not match the query shape.

- [ ] **Step 4: Generate and inspect the migration**

Run:

```bash
bun --filter @doxynix/web with-doppler "bun scripts/zenstack-gen.ts && prisma migrate dev --create-only --name admin_review_search_indexes"
```

Open the generated `apps/web/prisma/migrations/*_admin_review_search_indexes/migration.sql`. Expected statements:

```sql
CREATE INDEX "pull_request_analyses_pr_number_idx" ON "pull_request_analyses"("pr_number");
CREATE INDEX "pull_request_analyses_owner_trgm_idx" ON "pull_request_analyses" USING GIN ("owner" gin_trgm_ops);
CREATE INDEX "pull_request_analyses_repo_name_trgm_idx" ON "pull_request_analyses" USING GIN ("repo_name" gin_trgm_ops);
```

If the generated SQL uses a B-tree instead of GIN, stop and fix the zmodel attributes before applying. Apply it and regenerate:

```bash
bun --filter @doxynix/web with-doppler "prisma migrate dev && bun prisma generate --sql"
```

- [ ] **Step 5: Run the index test and the admin review suites**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
bun --filter @doxynix/web test src/server/modules/analysis/admin-review.service.test.ts
bun --filter @doxynix/web test:int src/tests/integration/admin-review.test.ts
```

Expected: PASS. If the owner/repo trigram assertions fail with `Seq Scan`, inspect the `EXPLAIN` output before changing the test: the index predicate must match what the query uses.

- [ ] **Step 6: Commit**

```bash
git add apps/web/prisma/models/review.zmodel apps/web/prisma/schema.prisma apps/web/prisma/migrations apps/web/src/tests/integration/index-usage.test.ts
git commit -m "perf(web): index admin review search columns"
```

---

### Task 4: [13] Extend the analysis status index with `createdAt DESC`

**Files:**
- Modify: `apps/web/prisma/models/review.zmodel` (`model Analysis`: replace `@@index([repoId, status])`)
- Generated: `apps/web/prisma/schema.prisma`, new migration under `apps/web/prisma/migrations/*_analysis_status_recency_index/`
- Modify: `apps/web/src/tests/integration/index-usage.test.ts`

**Interfaces:**
- Consumes: `createRepoForIndexTest(label, githubId)` from Task 3.
- Produces: index `analyses_repo_id_status_created_at_idx` used by `lastFullAnalysis` (`analyze-pr.task.ts:97-103`).

- [ ] **Step 1: Add the failing index test**

Add this test inside `describe("index usage", ...)` in `apps/web/src/tests/integration/index-usage.test.ts`:

```ts
  it("indexes the latest DONE analysis by repo, status and recency", async () => {
    const indexNames = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text FROM pg_indexes WHERE tablename = 'analyses';`;
    expect(indexNames.map((row) => row.indexname)).toContain(
      "analyses_repo_id_status_created_at_idx",
    );

    const repo = await createRepoForIndexTest("AnalysisLatestIndex", 990_000_012);
    await prisma.$executeRawUnsafe(`
      INSERT INTO analyses (repo_id, status, commit_sha, created_at)
      SELECT '${repo.id}'::uuid,
             CASE WHEN i = 19999 THEN 'DONE'::"Status" ELSE 'FAILED'::"Status" END,
             'sha-' || i,
             NOW() - (i || ' minutes')::interval
      FROM generate_series(1, ${ROWS_FOR_MEANINGFUL_PLAN}) AS i;
    `);
    await prisma.$executeRawUnsafe("ANALYZE analyses;");

    const plan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT result_json FROM analyses
      WHERE repo_id = ${repo.id}::uuid AND status = 'DONE'
      ORDER BY created_at DESC LIMIT 1;`;
    expect(collectIndexNames(plan[0]?.["QUERY PLAN"] ?? [])).toContain(
      "analyses_repo_id_status_created_at_idx",
    );
  });
```

- [ ] **Step 2: Run the test and confirm it fails**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
```

Expected: FAIL — the index name is missing.

- [ ] **Step 3: Replace the index in `Analysis`**

In `apps/web/prisma/models/review.zmodel`, inside `model Analysis`, replace:

```prisma
  @@index([repoId, status])
```

with:

```prisma
  @@index([repoId, status, createdAt(sort: Desc)])
```

This keeps `[repoId, status]` prefix lookups covered while serving the `findFirst` in `analyze-pr.task.ts:97-103` without filtering all DONE rows.

- [ ] **Step 4: Generate, inspect and apply the migration**

Run:

```bash
bun --filter @doxynix/web with-doppler "bun scripts/zenstack-gen.ts && prisma migrate dev --create-only --name analysis_status_recency_index"
```

Inspect the generated migration: expect `DROP INDEX "analyses_repo_id_status_idx"` and `CREATE INDEX "analyses_repo_id_status_created_at_idx" ON "analyses"("repo_id", "status", "created_at" DESC);`. Apply and regenerate:

```bash
bun --filter @doxynix/web with-doppler "prisma migrate dev && bun prisma generate --sql"
```

- [ ] **Step 5: Run the index test and the PR-analysis task test**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
bun --filter @doxynix/web test src/server/modules/analysis/tasks/analyze-pr.task.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/prisma/models/review.zmodel apps/web/prisma/schema.prisma apps/web/prisma/migrations apps/web/src/tests/integration/index-usage.test.ts
git commit -m "perf(web): order analysis status index by recency"
```

---

### Task 5: [10] Drop duplicate and redundant B-tree indexes

**Files:**
- Modify: `apps/web/prisma/models/review.zmodel` (`Analysis`, `PullRequestAnalysis`, `GeneratedFix`)
- Modify: `apps/web/prisma/models/auth.zmodel` (`Session`, `Verification`)
- Modify: `apps/web/prisma/models/workspace.zmodel` (`WorkspaceMember`)
- Generated: `apps/web/prisma/schema.prisma`, new migration under `apps/web/prisma/migrations/*_drop_redundant_indexes/`
- Modify: `apps/web/src/tests/integration/index-usage.test.ts`

**Interfaces:**
- Consumes: `analyses_repo_id_status_created_at_idx` from Task 4.
- Produces: narrower surviving index set listed in the test below.

- [ ] **Step 1: Add the failing index-set test**

Add this test inside `describe("index usage", ...)` in `apps/web/src/tests/integration/index-usage.test.ts`:

```ts
  it("drops the redundant round-3 index duplicates", async () => {
    const rows = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename IN (
          'analyses', 'pull_request_analyses', 'generated_fixes',
          'sessions', 'verification_tokens', 'workspace_members'
        );`;
    const names = rows.map((row) => row.indexname);

    for (const dropped of [
      "analyses_repo_id_created_at_idx",
      "pull_request_analyses_repo_id_created_at_idx",
      "generated_fixes_repo_id_created_at_idx",
      "generated_fixes_pr_analysis_id_idx",
      "sessions_user_id_idx",
      "analyses_repo_id_status_idx",
      "verification_tokens_identifier_hash_value_hash_key",
      "workspace_members_user_id_workspace_id_idx",
    ]) {
      expect(names).not.toContain(dropped);
    }

    expect(names).toEqual(
      expect.arrayContaining([
        "analyses_repo_id_status_created_at_idx",
        "sessions_user_id_created_at_id_idx",
        "verification_tokens_identifier_hash_idx",
        "verification_tokens_value_hash_key",
        "workspace_members_user_id_idx",
        "workspace_members_workspace_id_user_id_key",
      ]),
    );
  });
```

- [ ] **Step 2: Run the test and confirm it fails**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
```

Expected: FAIL — the redundant index names are still present.

- [ ] **Step 3: Edit the zmodel models**

In `apps/web/prisma/models/review.zmodel`:

- `Analysis`: remove `@@index([repoId, createdAt(sort: Desc)])` (kept: `[repoId, createdAt, id]`).
- `PullRequestAnalysis`: remove `@@index([repoId, createdAt(sort: Desc)])` (kept: `[repoId, createdAt, id]`).
- `GeneratedFix`: remove `@@index([repoId, createdAt(sort: Desc)])` (kept: `[repoId, createdAt, id]`) and remove `@@index([prAnalysisId])` (kept: `[prAnalysisId, createdAt, id]`).

In `apps/web/prisma/models/auth.zmodel`:

- `Session`: remove `@@index([userId])` (kept: `@@index([userId, createdAt(sort: Desc), id(sort: Desc)])`).
- `Verification`: replace `@@unique([identifierHash, valueHash])` with `@@index([identifierHash])`. Do **not** remove the field-level `@unique()` on `valueHash`; that index remains the uniqueness guarantee and is stricter than the dropped composite.

In `apps/web/prisma/models/workspace.zmodel`:

- `WorkspaceMember`: replace `@@index([userId, workspaceId])` with `@@index([userId])` (the pair remains covered by `@@unique([workspaceId, userId])`).

- [ ] **Step 4: Generate, inspect and apply the migration**

Run:

```bash
bun --filter @doxynix/web with-doppler "bun scripts/zenstack-gen.ts && prisma migrate dev --create-only --name drop_redundant_indexes"
```

Inspect the generated migration; expected drops/creates:

```sql
DROP INDEX "analyses_repo_id_created_at_idx";
DROP INDEX "pull_request_analyses_repo_id_created_at_idx";
DROP INDEX "generated_fixes_repo_id_created_at_idx";
DROP INDEX "generated_fixes_pr_analysis_id_idx";
DROP INDEX "sessions_user_id_idx";
DROP INDEX "verification_tokens_identifier_hash_value_hash_key";
DROP INDEX "workspace_members_user_id_workspace_id_idx";
CREATE INDEX "verification_tokens_identifier_hash_idx" ON "verification_tokens"("identifier_hash");
CREATE INDEX "workspace_members_user_id_idx" ON "workspace_members"("user_id");
```

`analyses_repo_id_status_idx` → `analyses_repo_id_status_created_at_idx` was already handled in Task 4; if Prisma re-lists either name, stop and re-check the zmodel diff. Apply and regenerate:

```bash
bun --filter @doxynix/web with-doppler "prisma migrate dev && bun prisma generate --sql"
```

- [ ] **Step 5: Run the index test and the behaviour suites that exercise the narrowed indexes**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
bun --filter @doxynix/web test:int src/tests/integration/workspaces.test.ts
bun --filter @doxynix/web test:int src/tests/integration/business-constraints.test.ts
bun --filter @doxynix/web test src/server/modules/repos/github-app.service.test.ts
```

Expected: PASS. The `verification_tokens` lookups in `github-app.service.ts` still use the remaining `identifier_hash`/`value_hash` indexes.

- [ ] **Step 6: Commit**

```bash
git add apps/web/prisma/models apps/web/prisma/schema.prisma apps/web/prisma/migrations apps/web/src/tests/integration/index-usage.test.ts
git commit -m "perf(db): drop duplicate prefix indexes"
```

---

### Task 6: [07] Add a trigram index for the audit log request-id substring search

**Files:**
- Modify: `apps/web/prisma/models/core.zmodel` (`model AuditLog` index block)
- Generated: `apps/web/prisma/schema.prisma`, new migration under `apps/web/prisma/migrations/*_audit_request_id_trgm_index/`
- Modify: `apps/web/src/tests/integration/index-usage.test.ts`

**Interfaces:**
- Consumes: existing `ROWS_FOR_MEANINGFUL_PLAN`, `ExplainRow`, `collectIndexNames`.
- Produces: index `audit_logs_request_id_trgm_idx`.

- [ ] **Step 1: Add the failing index-usage test**

Add this test inside `describe("index usage", ...)` in `apps/web/src/tests/integration/index-usage.test.ts`:

```ts
  it("indexes the admin audit search on request_id", async () => {
    const indexNames = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text FROM pg_indexes WHERE tablename = 'audit_logs';`;
    expect(indexNames.map((row) => row.indexname)).toContain("audit_logs_request_id_trgm_idx");

    await prisma.$executeRawUnsafe(`
      INSERT INTO audit_logs (request_id, model, operation, payload, created_at)
      SELECT 'req-' || i, 'Repo', 'update', '{}'::jsonb, NOW() - (i || ' minutes')::interval
      FROM generate_series(1, ${ROWS_FOR_MEANINGFUL_PLAN}) AS i;
    `);
    await prisma.$executeRawUnsafe("ANALYZE audit_logs;");

    const plan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT id FROM audit_logs
      WHERE request_id::text ILIKE '%req-19999%'
      ORDER BY created_at DESC, id DESC LIMIT 20;`;
    expect(collectIndexNames(plan[0]?.["QUERY PLAN"] ?? [])).toContain(
      "audit_logs_request_id_trgm_idx",
    );
  });
```

- [ ] **Step 2: Run the test and confirm it fails**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
```

Expected: FAIL — the trigram index is missing.

- [ ] **Step 3: Add the index to `AuditLog`**

In `apps/web/prisma/models/core.zmodel`, inside `model AuditLog`, add next to the existing `@@index([requestId])`:

```prisma
  @@index([requestId(ops: raw("gin_trgm_ops"))], type: Gin, map: "audit_logs_request_id_trgm_idx")
```

Keep the existing B-tree `@@index([requestId])` for equality lookups and keep `admin-audit.service.ts`'s `contains` + `mode: "insensitive"` unchanged: the existing integration test (`admin-audit.test.ts` searching `req-`) requires partial request-id matching, so switching to `equals` would change behaviour.

- [ ] **Step 4: Generate, inspect and apply the migration**

Run:

```bash
bun --filter @doxynix/web with-doppler "bun scripts/zenstack-gen.ts && prisma migrate dev --create-only --name audit_request_id_trgm_index"
```

Inspect the generated migration: expect `CREATE INDEX "audit_logs_request_id_trgm_idx" ON "audit_logs" USING GIN ("request_id" gin_trgm_ops);`. Apply and regenerate:

```bash
bun --filter @doxynix/web with-doppler "prisma migrate dev && bun prisma generate --sql"
```

- [ ] **Step 5: Run the index test and the admin audit suites**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
bun --filter @doxynix/web test src/server/modules/audit-logs/admin-audit.service.test.ts
bun --filter @doxynix/web test:int src/tests/integration/admin-audit.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/prisma/models/core.zmodel apps/web/prisma/schema.prisma apps/web/prisma/migrations apps/web/src/tests/integration/index-usage.test.ts
git commit -m "perf(web): add trigram index for audit request id search"
```

---

### Task 7: [06] Add the partial index for unpurged billing-event payloads

**Files:**
- Create: `apps/web/prisma/migrations/<UTC-timestamp>_billing_events_unpurged_received_at_idx/migration.sql`
- Modify: `apps/web/src/tests/integration/index-usage.test.ts` (imports + purge-index test)

**Interfaces:**
- Consumes: existing `ROWS_FOR_MEANINGFUL_PLAN`, `ExplainRow`, `collectIndexNames`, `cleanupDatabase`.
- Produces: index `billing_events_unpurged_received_at_idx` predicated on `"payload" IS NOT NULL`, matching `purgeBillingEventPayloads` (`payload: { not: Prisma.DbNull }`).

- [ ] **Step 1: Add the failing index-usage test**

In `apps/web/src/tests/integration/index-usage.test.ts`, add the imports:

```ts
import { readdirSync, readFileSync } from "node:fs";

import { join } from "pathe";
```

(Place them above the existing `vitest` import; Biome will order them on write.)

Add this test inside `describe("index usage", ...)`:

```ts
  it("applies the partial billing_events index to the payload purge", async () => {
    const migrationsDir = join(process.cwd(), "prisma/migrations");
    const entry = readdirSync(migrationsDir, { withFileTypes: true }).find(
      (item) =>
        item.isDirectory() && item.name.endsWith("_billing_events_unpurged_received_at_idx"),
    );
    if (entry == null) {
      throw new Error("billing_events partial index migration is missing");
    }

    await prisma.$executeRawUnsafe(
      readFileSync(join(migrationsDir, entry.name, "migration.sql"), "utf8"),
    );
    await prisma.$executeRawUnsafe(`
      INSERT INTO billing_events (
        external_event_id, type, livemode, external_created_at, payload, payload_hash, received_at
      )
      SELECT
        'evt-' || i,
        'invoice.paid',
        false,
        NOW() - interval '100 days' - (i || ' seconds')::interval,
        CASE WHEN i <= 200 THEN '{}'::jsonb ELSE NULL END,
        'hash-' || i,
        NOW() - interval '100 days' - (i || ' seconds')::interval
      FROM generate_series(1, ${ROWS_FOR_MEANINGFUL_PLAN}) AS i;
    `);
    await prisma.$executeRawUnsafe("ANALYZE billing_events;");

    const plan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      UPDATE billing_events
      SET payload = NULL
      WHERE payload IS NOT NULL AND received_at < NOW() - interval '90 days';`;
    expect(collectIndexNames(plan[0]?.["QUERY PLAN"] ?? [])).toContain(
      "billing_events_unpurged_received_at_idx",
    );
  });
```

- [ ] **Step 2: Run the test and confirm it fails**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
```

Expected: FAIL with `billing_events partial index migration is missing` (red before the migration exists).

- [ ] **Step 3: Create the hand-written partial-index migration**

Create the folder with a current UTC timestamp so it sorts after all previously applied migrations:

```bash
TS=$(date -u +%Y%m%d%H%M%S)
mkdir -p "apps/web/prisma/migrations/${TS}_billing_events_unpurged_received_at_idx"
```

Write `apps/web/prisma/migrations/${TS}_billing_events_unpurged_received_at_idx/migration.sql`:

```sql
-- Prisma 6 cannot express a partial index predicate in schema.prisma; the nightly purge only scans
-- rows whose payload has not been cleared yet.
CREATE INDEX IF NOT EXISTS "billing_events_unpurged_received_at_idx"
ON "billing_events" ("received_at")
WHERE "payload" IS NOT NULL;
```

Use plain `CREATE INDEX` (not `CONCURRENTLY`): Prisma wraps migrations in a transaction. If production's `billing_events` table is too large for a brief write lock, stop before deploying and run the same statement manually with `CONCURRENTLY`, then mark the migration applied; do not put `CONCURRENTLY` in the migration file.

- [ ] **Step 4: Apply the migration and confirm Prisma does not generate a drop**

Run:

```bash
bun --filter @doxynix/web with-doppler "prisma migrate deploy && bun prisma generate --sql"
bun --filter @doxynix/web with-doppler "prisma migrate status"
git status --short apps/web/prisma/migrations
```

Expected: deploy applies the new migration; status reports no pending migrations; `git status` shows only the new migration folder (no extra Prisma-generated `drop_*` migration). If Prisma generates a new migration that drops this index, stop and report it — the raw partial-index workaround must be revisited before committing.

- [ ] **Step 5: Run the purge and index tests**

Run:

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
bun --filter @doxynix/web test:int src/tests/integration/billing-purge.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/prisma/migrations apps/web/src/tests/integration/index-usage.test.ts
git commit -m "perf(db): index unpurged billing event payloads"
```

---

## Final verification

- [ ] **Run the full unit suite and the relevant integration files serially**

```bash
bun --filter @doxynix/web test
bun --filter @doxynix/web test:int
```

Expected: PASS. Do not run `test:int` while `db:generate` or another integration run is executing.

- [ ] **Run index parity if the benchmark clone is configured**

```bash
bun --filter @doxynix/web check:index-parity
```

Expected: exits 0, or prints that `BENCH_DATABASE_URL` is unset and skips. If set, apply the new migrations to the benchmark database first.

- [ ] **Run the full repository gate**

```bash
bun run validate
```

Expected: PASS (Biome, Oxlint, FSD/i18n/style gates, `check:index-parity`, type-check). Address any cspell comment words or formatting changes via the normal hooks, never `--no-verify`.

- [ ] **Review the final diff for accidental files**

```bash
git status --short
git diff --stat
```

Expected: only the files in the file map above plus the generated `schema.prisma` and migration folders; leave the pre-existing `docs/` working-tree changes untouched.

## Production deployment note

Prisma Migrate runs each migration inside a transaction, so the round-3 migrations use plain
`CREATE INDEX` / `DROP INDEX` and take write-blocking locks while indexes build or drop. For
small/medium tables (or a planned maintenance window), let `prisma migrate deploy` run normally.
For large tables — `audit_logs` for the GIN trigram index, and `billing_events` or any other large
table in these migrations — pre-run each statement with `CREATE INDEX CONCURRENTLY` /
`DROP INDEX CONCURRENTLY` following the per-migration SQL, verify `pg_index.indisvalid`, and mark
the migration applied with `prisma migrate resolve --applied <migration_name>` only once every
statement in that migration is complete. Full procedure and commands:
[`docs/runbooks/db-index-builds.md`](../../runbooks/db-index-builds.md).

---

## Follow-up tasks (2026-12-18 scope expansion)

Items 04 and 08 move from "Out of scope" into Tasks 8–9. Item 05 remains pending a product/design
decision; items 11–12 remain deferred. Operator override still applies: no commits, no pushes,
changes stay uncommitted in the working tree.

### Task 8: [04] Index active-admin counts on `users(role, banned)`

**Files:**
- Modify: `apps/web/prisma/models/auth.zmodel` (`model User` index block)
- Generated: `apps/web/prisma/schema.prisma`, new migration under `apps/web/prisma/migrations/*_users_role_banned_index/`
- Modify: `apps/web/src/tests/integration/index-usage.test.ts`

**Interfaces:**
- Consumes: existing `ROWS_FOR_MEANINGFUL_PLAN`, `ExplainRow`, `collectIndexNames`.
- Produces: index `users_role_banned_idx` serving `countActiveAdmins` (`{ banned: false, role: "ADMIN" }`).

- [ ] **Step 1: Add the failing index-usage test**

Add this test inside `describe("index usage", ...)` in `apps/web/src/tests/integration/index-usage.test.ts`:

```ts
  it("indexes active-admin counts on users(role, banned)", async () => {
    const indexNames = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text FROM pg_indexes WHERE tablename = 'users';`;
    expect(indexNames.map((row) => row.indexname)).toContain("users_role_banned_idx");

    await prisma.$executeRawUnsafe(`
      INSERT INTO users (role, banned)
      SELECT CASE WHEN i <= 200 THEN 'ADMIN'::"UserRole" ELSE 'USER'::"UserRole" END, false
      FROM generate_series(1, ${ROWS_FOR_MEANINGFUL_PLAN}) AS i;
    `);
    await prisma.$executeRawUnsafe("ANALYZE users;");

    const plan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT count(*) FROM users WHERE role = 'ADMIN' AND banned = false;`;
    expect(collectIndexNames(plan[0]?.["QUERY PLAN"] ?? [])).toContain("users_role_banned_idx");
  });
```

- [ ] **Step 2: Run the test and confirm it fails**

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
```

Expected: FAIL — `users_role_banned_idx` is missing.

- [ ] **Step 3: Add the composite index in `User`**

In `apps/web/prisma/models/auth.zmodel`, inside `model User` next to the existing `@@index` lines:

```prisma
  @@index([role, banned], map: "users_role_banned_idx")
```

Do not change `countActiveAdmins` or its `ACTIVE_ADMIN_WHERE`; the query shape stays `{ banned: false, role: "ADMIN" }`.

- [ ] **Step 4: Generate, inspect and apply the migration**

```bash
bun --filter @doxynix/web with-doppler "bun scripts/zenstack-gen.ts && prisma migrate dev --create-only --name users_role_banned_index"
```

Inspect the generated `migration.sql`; expect:

```sql
CREATE INDEX "users_role_banned_idx" ON "users"("role", "banned");
```

Apply and regenerate:

```bash
bun --filter @doxynix/web with-doppler "prisma migrate dev && bun prisma generate --sql"
```

- [ ] **Step 5: Run the index test and the admin-user unit suite**

```bash
bun --filter @doxynix/web test:int src/tests/integration/index-usage.test.ts
bun --filter @doxynix/web test src/server/modules/users/admin-user.service.test.ts
```

Expected: PASS.

---

### Task 9: [08] Remove the pre-reads from adapter `update` and `incrementOne`

**Files:**
- Modify: `apps/web/src/server/core/auth/auth-adapter.ts` (`ModelDelegate`, `update`, `incrementOne`)
- Modify: `apps/web/src/server/core/auth/auth-adapter.test.ts` (`FakeDelegate`/`buildDelegate`, update/incrementOne tests)

**Interfaces:**
- Consumes: `isRecordNotFound`, `mapWhere`, `transformPayloadData`.
- Produces:
  - `update`: when `prismaWhere` is exactly `{ id: <string> }`, one direct `delegate.update` caught on P2025 → `null`; otherwise existing `findFirst` + `update` path.
  - `incrementOne`: when `prismaWhere` contains an equality `id` selector (alone or with guards), one `delegate.updateManyAndReturn`; empty result → `null`; otherwise existing `findFirst` + guarded `updateMany` + `findFirst` path.

- [ ] **Step 1: Update the fake delegate and write failing contract tests**

In `apps/web/src/server/core/auth/auth-adapter.test.ts`:

1. Add `updateManyAndReturn: FakeFn;` to `FakeDelegate` and `updateManyAndReturn: vi.fn(),` to `buildDelegate`.
2. In `describe("adapter update")`, assert the id-based existing tests take the direct path:
   - in `"rehashes the email when the address changes"` and `"leaves a profile update without an email untouched apart from the empty avatar"`, add `expect(client.user.findFirst).not.toHaveBeenCalled();` and assert `client.user.update` was called with `where: { id: "user-1" }`.
   - add:

```ts
  it("returns null without a pre-read when a direct id update hits P2025", async () => {
    const client = buildClient();
    client.user.update.mockRejectedValue(
      Object.assign(new Error("record not found"), { code: "P2025" }),
    );

    await expect(
      buildAdapter(client).update({
        model: "user",
        update: { name: "Ada" },
        where: [{ field: "id", value: "missing" }],
      }),
    ).resolves.toBeNull();

    expect(client.user.findFirst).not.toHaveBeenCalled();
  });
```

3. In `describe("adapter incrementOne")` replace `"sends only the increments when no set is given"` with:

```ts
  it("applies increments atomically in one update when the where names an id", async () => {
    const client = buildClient();
    client.twoFactor.updateManyAndReturn.mockResolvedValue([
      { attempts: 3, id: "two-factor-1" },
    ]);

    await expect(
      buildAdapter(client).incrementOne({
        increment: { attempts: 2 },
        model: "twoFactor",
        where: [{ field: "id", value: "two-factor-1" }],
      }),
    ).resolves.toStrictEqual({ attempts: 3, id: "two-factor-1" });

    expect(client.twoFactor.findFirst).not.toHaveBeenCalled();
    expect(client.twoFactor.updateMany).not.toHaveBeenCalled();
    expect(client.twoFactor.updateManyAndReturn).toHaveBeenCalledWith({
      data: { attempts: { increment: 2 } },
      where: { id: "two-factor-1" },
    });
  });

  it("applies an id-and-guard increment atomically and returns null on an empty result", async () => {
    const client = buildClient();
    client.twoFactor.updateManyAndReturn.mockResolvedValueOnce([]);

    await expect(
      buildAdapter(client).incrementOne({
        increment: { attempts: 1 },
        model: "twoFactor",
        where: [
          { field: "id", value: "two-factor-1" },
          { field: "attempts", operator: "lt", value: 5 },
        ],
      }),
    ).resolves.toBeNull();

    expect(client.twoFactor.updateManyAndReturn).toHaveBeenCalledWith({
      data: { attempts: { increment: 1 } },
      where: { attempts: { lt: 5 }, id: "two-factor-1" },
    });
    expect(client.twoFactor.updateMany).not.toHaveBeenCalled();
  });
```

- [ ] **Step 2: Run the adapter unit tests and confirm RED**

```bash
bun --filter @doxynix/web test src/server/core/auth/auth-adapter.test.ts
```

Expected: FAIL — direct path tests see `findFirst`/`updateMany` instead of `update`/`updateManyAndReturn`.

- [ ] **Step 3: Implement the adapter changes**

In `apps/web/src/server/core/auth/auth-adapter.ts`:

1. Extend `ModelDelegate`:
   - change `update` where type to `unknown` (runtime Prisma validates unique where),
   - add `updateManyAndReturn: (args: { data: unknown; where: unknown }) => Promise<AdapterRow[]>;`.
2. Add helpers near `isRecordNotFound`:

```ts
function isIdOnlyWhere(where: Record<string, unknown>): boolean {
  const keys = Object.keys(where);
  return keys.length === 1 && keys[0] === "id" && typeof where.id === "string";
}

function hasIdEqSelector(where: Record<string, unknown>): boolean {
  return typeof where.id === "string";
}
```

3. `update`: after `const patchedUpdate = transformPayloadData(update);`, add the direct path before `findFirst`:

```ts
      if (isIdOnlyWhere(prismaWhere)) {
        try {
          const updated = await delegate.update({
            data: patchedUpdate,
            where: prismaWhere,
          });
          return updated as T;
        } catch (error) {
          if (isRecordNotFound(error)) {
            return null;
          }
          throw error;
        }
      }
```

4. `incrementOne`: compute `prismaIncrement` / `prismaSet`, then before the existing `findFirst` add:

```ts
      if (hasIdEqSelector(prismaWhere)) {
        const rows = await delegate.updateManyAndReturn({
          data: {
            ...prismaIncrement,
            ...prismaSet,
          },
          where: prismaWhere,
        });
        return (rows[0] as T | undefined) ?? null;
      }
```

Keep the existing fallback path for non-id `update`/`incrementOne` predicates unchanged (it preserves single-row semantics for non-unique filters and guards without an id).

- [ ] **Step 4: Run the adapter tests and confirm GREEN**

```bash
bun --filter @doxynix/web test src/server/core/auth/auth-adapter.test.ts
```

Expected: PASS.

- [ ] **Step 5: Run the final verification gate and full suites**

Run `bun --filter @doxynix/web test`, `bun --filter @doxynix/web test:int`, and `bun run validate` serially; record the counts and exits in the ledger.

---

### Task 10: [05] Idempotent PR-comment persistence and reconciliation

**Research basis (Dec 2026):** GitHub has no server-side idempotency key for `POST .../pulls/{n}/reviews`
(client-side deterministic markers plus list-and-reconcile on the primary read endpoint are the honest
ceiling — cf. tessera ADR 0026 `best-effort-idempotency` and the 2026-11-10 write-ahead-intent
measurement: "reconcile is the best you can do without provider support"). Trigger.dev v4 supplies
per-key task concurrency and trigger idempotency keys (`analyzePr` sibling `processStripeEvent`
already uses `concurrency: { perKey, total }` + trigger `concurrencyKey`/`idempotencyKey`). Prisma's
`createMany({ skipDuplicates: true })` emits target-less `ON CONFLICT DO NOTHING` (works with the
nullable-signature unique index). Therefore: deterministic comment signature is the durable idempotency
key; failure/timeout retries reconcile against GitHub before creating; all reconciled findings are
persisted even when GitHub already had them (repairing the missing-row window); DB writes are atomic
with the COMPLETED status; same-PR runs are serialized and duplicate triggers deduped at Trigger.dev;
existing duplicate rows are backfilled/deduped by the migration.

**Files:**
- Modify: `apps/web/prisma/models/review.zmodel` (`PullRequestComment`)
- Generated + hand-edited migration: `apps/web/prisma/schema.prisma`, new `apps/web/prisma/migrations/*_pr_comment_signature_idempotency/`
- Modify: `apps/web/src/server/modules/analysis/logic/comment-poster.ts` + `comment-poster.test.ts`
- Modify: `apps/web/src/server/modules/analysis/analysis.repository.ts` + `apps/web/src/tests/integration/analysis-repository.test.ts`
- Modify: `apps/web/src/server/modules/analysis/tasks/analyze-pr.task.ts` + `analyze-pr.task.test.ts`
- Modify: `apps/web/src/server/utils/task-config.ts` + `task-config.test.ts`
- Modify: `apps/web/src/server/modules/analysis/logic/pr-webhook-handler.ts` + `pr-webhook-handler.test.ts`

**Interfaces:**
- `generateFindingSignature(finding: PRFinding): string` becomes exported from `comment-poster.ts`.
- `PostCommentsResult = { comments: Array<{ finding: PRFinding; githubCommentId: number | null; signature: string }>; postedCount: number }`; `postComments` returns all unique input findings on pre-read/create success (existing or new), `{ comments: [], postedCount: 0 }` on failure or empty input.
- `analysisRepo.addComments` accepts `signature: string` and optional `githubCommentId?: number | null`, writes with `skipDuplicates: true`.
- `analyzePrTask`: when comment style is not OFF and `validatedInlineFindings` is non-empty, persists the reconciled comments and COMPLETED status in one `withTransaction`; if GitHub sync failed (empty reconciled comments), falls back to the existing no-comments COMPLETED path.

- [ ] **Step 1: Schema + migration**

In `review.zmodel` `PullRequestComment` add `signature String? @map("signature")` and `@@unique([analysisId, signature])` (keep existing `@@unique([analysisId, githubCommentId])` for GitHub-origin rows).

Generate with `bun --filter @doxynix/web with-doppler "bun scripts/zenstack-gen.ts && prisma migrate dev --create-only --name pr_comment_signature_idempotency"`, then edit the generated migration to read exactly:

```sql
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
```

Apply with `prisma migrate dev && bun prisma generate --sql`.

- [ ] **Step 2: Comment poster reconciliation + tests**

`comment-poster.ts`:
- Export `generateFindingSignature`.
- Add `signatureFromBody(body)` and `commentIdsBySignature(comments)` helpers.
- `postComments` returns `PostCommentsResult`:
  - empty input → `{ comments: [], postedCount: 0 }` with no GitHub call;
  - dedupe findings by signature first;
  - paginate `listReviewComments`, map `signature → comment.id`; if pre-read fails, log the existing `pr_review_post_failed_falling_back_to_summary` error and return empty result (refuse rather than duplicate);
  - `newFindings` are only signatures not already mapped; if none, keep existing IDs and return all unique findings with `postedCount: 0` (still logs `pr_comments_skipped_all_duplicated`);
  - if new, `createReview` once as today, log `pr_review_posted` with `reviewId`, `postedCount = newFindings.length`; best-effort re-list `listReviewComments` to map new comment IDs (parse signature markers); if refresh fails, `appLogger.warn({ error, msg: "pr_review_comment_ids_refresh_failed", prNumber })` and continue with `githubCommentId: null` for unmapped new comments;
  - return all unique findings in original order, each with `signature`, `githubCommentId: idsBySignature.get(signature) ?? null`, and `postedCount`; `createReview` failure → outer catch logs and returns empty result;
- `comment-poster.test.ts`: update all expected results to the new object shape (`signatureOf(finding)` for signatures; existing mocks need numeric `id` fields); add a test for best-effort ID refresh mapping a new comment from the post-create listing, and one asserting duplicate findings in input are posted/persisted once. Keep failure tests expecting empty result.

- [ ] **Step 3: Repository persistence + integration tests**

`analysis.repository.ts` `addComments`: add `githubCommentId?: number | null` and required `signature: string`; map both and pass `skipDuplicates: true` to `createMany`.

`analysis-repository.test.ts`:
- Update existing addComments tests to include `signature` strings and assert stored signatures.
- Add: same signature inserted twice returns `{count: 1}` then `{count: 0}` and leaves one row.
- Add: two comments with no signature (`seedComment`, both null) in one analysis are both allowed (unique index permits multiple NULLs).

- [ ] **Step 4: Task transaction + reconciled persistence**

In `analyze-pr.task.ts`:
- Import `withTransaction` from `@/server/core/db`.
- Move `duration`, `candidate`, `validated` computation above the comments block (completion payload reused).
- If `config.commentStyle !== "OFF" && validatedInlineFindings.length > 0`:
  - call `postComments(...)` and destructure `{ comments: syncedComments, postedCount }`;
  - `prAnalysisLogger.commentsPosted(..., postedCount)`;
  - if `syncedComments.length > 0`, build `dbComments` from **syncedComments** (not only newly posted): `body: CommentFormatter.formatFinding(c.finding, style)`, `filePath`, `findingType`, `line`, `riskLevel`, `signature: c.signature`, `githubCommentId: c.githubCommentId`, and run:
    ```ts
    await withTransaction(prisma, async (tx) => {
      await analysisRepo.addComments(tx, payload.prAnalysisId, dbComments);
      await analysisRepo.updatePRAnalysisStatus(tx, payload.prAnalysisId, "COMPLETED", completionData);
    });
    completedInTransaction = true;
    ```
- After the comments block, only call `analysisRepo.updatePRAnalysisStatus(prisma, ..., "COMPLETED", completionData)` when `!completedInTransaction` (covers style OFF, no inline findings, and GitHub sync failure fallback).
- Keep `prAnalysisLogger.commentsPosted` behavior; failure/no comments remains fallback as before.
- `analyze-pr.task.test.ts`: mock `withTransaction` in `@/server/core/db` (call callback with db, assert it is used); update `postComments` default shape to `{ comments: [{ finding: FINDING, githubCommentId: null, signature: "sig-1" }], postedCount: 1 }`; update addComments payload expectation with `signature`/`githubCommentId`; add test that when `postComments` returns all already-existing comments (`postedCount: 0`, non-empty comments), `addComments` still persists them and COMPLETED is written in the same transaction; add test that addComments failure marks FAILED (not COMPLETED) and rethrows; adjust the pass-finding test to the new result shape.

- [ ] **Step 5: Serialize same-analysis runs + duplicate trigger idempotency**

`task-config.ts` `analyzePr` add `concurrency: { perKey: 1 }` with a one-line comment (same-analysis runs must not post concurrent reviews); `task-config.test.ts` assert `TASK_CONFIGS.analyzePr.concurrency.perKey === 1`.

`pr-webhook-handler.ts`: trigger payload with `{ concurrencyKey: \`pr-analysis:${prAnalysisId}\`, idempotencyKey: usageKey }`; update `pr-webhook-handler.test.ts` expected trigger calls (`toHaveBeenCalledWith(payload, options)`).

- [ ] **Step 6: Gates**

Run serially: `bun --filter @doxynix/web test`, `bun --filter @doxynix/web test:int`, and `bun run validate` (CI=true local URLs as before). Record counts/exits.
