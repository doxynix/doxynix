import { readdirSync, readFileSync } from "node:fs";

import { join } from "pathe";
import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/core/db";

import { cleanupDatabase, createTestUser } from "../helpers";

// `EXPLAIN (FORMAT JSON)` nests the root node under `Plan` and children under `Plans`.
type PlanNode = { "Index Name"?: string; "Node Type": string; Plan?: PlanNode; Plans?: PlanNode[] };

type ExplainResult = { Plan: PlanNode };

type ExplainRow = { "QUERY PLAN": ExplainResult[] };

function collectIndexNames(results: ExplainResult[]): string[] {
  return results.flatMap((result) => collectNodeIndexNames(result.Plan));
}

function collectNodeIndexNames(node: PlanNode | undefined): string[] {
  if (node == null) {
    return [];
  }
  return [
    ...(node["Index Name"] == null ? [] : [node["Index Name"]]),
    ...(node.Plans ?? []).flatMap((child) => collectNodeIndexNames(child)),
  ];
}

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

const ROWS_FOR_MEANINGFUL_PLAN = 20_000;
const EXPIRED_ROWS = 200;

describe("index usage", () => {
  beforeEach(async () => {
    await cleanupDatabase();
  });

  it("indexes chat_sessions for the list-sessions query", async () => {
    const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text FROM pg_indexes WHERE tablename = 'chat_sessions';`;
    expect(indexes.map((row) => row.indexname)).toContain("chat_sessions_user_id_updated_at_idx");

    const alice = await createTestUser("Alice");
    const rows = Array.from({ length: ROWS_FOR_MEANINGFUL_PLAN }, (_, i) => ({
      createdAt: new Date(Date.now() - i * 1000),
      title: `chat ${i}`,
      updatedAt: new Date(Date.now() - i * 1000),
      userId: alice.user.id,
    }));
    await prisma.chatSession.createMany({ data: rows });
    await prisma.$executeRawUnsafe("ANALYZE chat_sessions;");

    const plan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT id FROM chat_sessions WHERE user_id = ${alice.user.id}::uuid ORDER BY updated_at DESC LIMIT 20;`;

    expect(collectIndexNames(plan[0]?.["QUERY PLAN"] ?? [])).toContain(
      "chat_sessions_user_id_updated_at_idx",
    );
  });

  it("indexes chat_messages for the session-history query", async () => {
    const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text FROM pg_indexes WHERE tablename = 'chat_messages';`;
    expect(indexes.map((row) => row.indexname)).toContain(
      "chat_messages_session_id_created_at_id_idx",
    );

    const alice = await createTestUser("Alice");
    const session = await prisma.chatSession.create({
      data: { title: "history", userId: alice.user.id },
    });
    await prisma.chatMessage.createMany({
      data: Array.from({ length: ROWS_FOR_MEANINGFUL_PLAN }, (_, i) => ({
        createdAt: new Date(Date.now() - i * 1000),
        parts: "x",
        role: "user",
        sessionId: session.id,
      })),
    });
    await prisma.$executeRawUnsafe("ANALYZE chat_messages;");

    const plan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT id FROM chat_messages WHERE session_id = ${session.id}::uuid ORDER BY created_at ASC;`;

    // Either index serves this scan: B5i's `(session_id, created_at DESC, id DESC)` reads backwards.
    const sessionChatIndexes = new Set([
      "chat_messages_session_id_created_at_idx",
      "chat_messages_session_id_created_at_id_idx",
    ]);
    const usedIndexes = collectIndexNames(plan[0]?.["QUERY PLAN"] ?? []);
    expect(usedIndexes.some((name) => sessionChatIndexes.has(name))).toBe(true);
  });

  it("indexes sessions.expiresAt for the nightly cleanup", async () => {
    const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text FROM pg_indexes WHERE tablename = 'sessions';`;
    expect(indexes.map((row) => row.indexname)).toContain("sessions_expires_at_idx");

    // Only a small expired tail, matching the nightly cleanup: seeding every row as
    // expired would make a full-table delete, which a sequential scan legitimately wins.
    const alice = await createTestUser("Alice");
    await prisma.$executeRawUnsafe(`
      INSERT INTO sessions (id, expires_at, token, user_id, created_at, updated_at, ip_address, user_agent)
      SELECT gen_random_uuid(),
             NOW() + CASE WHEN i <= ${EXPIRED_ROWS} THEN -(i || ' minutes')::interval
                          ELSE (i || ' minutes')::interval END,
             'tok-' || i, '${alice.user.id}'::uuid, NOW(), NOW(), '127.0.0.1', 'seed'
      FROM generate_series(1, ${ROWS_FOR_MEANINGFUL_PLAN}) AS i;
    `);
    await prisma.$executeRawUnsafe("ANALYZE sessions;");

    const plan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      DELETE FROM sessions WHERE expires_at < NOW();`;

    expect(collectIndexNames(plan[0]?.["QUERY PLAN"] ?? [])).toContain("sessions_expires_at_idx");
  });

  it("indexes verification_tokens.expiresAt for the nightly cleanup", async () => {
    const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text FROM pg_indexes WHERE tablename = 'verification_tokens';`;
    expect(indexes.map((row) => row.indexname)).toContain("verification_tokens_expires_at_idx");

    // `value_hash` is unique and defaults to "", so it needs a distinct value per row.
    await prisma.$executeRawUnsafe(`
      INSERT INTO verification_tokens (id, identifier, identifier_hash, value, value_hash, expires_at, created_at, updated_at)
      SELECT gen_random_uuid(), 'id-' || i, 'idh-' || i, 'val-' || i, 'vh-' || i,
             NOW() + CASE WHEN i <= ${EXPIRED_ROWS} THEN -(i || ' minutes')::interval
                          ELSE (i || ' minutes')::interval END,
             NOW(), NOW()
      FROM generate_series(1, ${ROWS_FOR_MEANINGFUL_PLAN}) AS i;
    `);
    await prisma.$executeRawUnsafe("ANALYZE verification_tokens;");

    const plan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      DELETE FROM verification_tokens WHERE expires_at < NOW();`;

    expect(collectIndexNames(plan[0]?.["QUERY PLAN"] ?? [])).toContain(
      "verification_tokens_expires_at_idx",
    );
  });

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

  it("indexes the admin audit search on request_id", async () => {
    const indexNames = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text FROM pg_indexes WHERE tablename = 'audit_logs';`;
    expect(indexNames.map((row) => row.indexname)).toContain("audit_logs_request_id_trgm_idx");

    await prisma.$executeRawUnsafe(`
      INSERT INTO audit_logs (request_id, model, operation, payload, created_at)
      SELECT 'req-' || i, 'Repo', 'update', '{}'::jsonb, NOW() - (i || ' minutes')::interval
      FROM generate_series(1, ${ROWS_FOR_MEANINGFUL_PLAN}) AS i;
    `);
    // Flush the GIN pending list so the planner can cost the trigram index accurately.
    await prisma.$executeRawUnsafe("VACUUM (ANALYZE) audit_logs;");

    const plan = await prisma.$queryRaw<ExplainRow[]>`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT id FROM audit_logs
      WHERE request_id::text ILIKE '%req-19999%'
      ORDER BY created_at DESC, id DESC LIMIT 20;`;
    expect(collectIndexNames(plan[0]?.["QUERY PLAN"] ?? [])).toContain(
      "audit_logs_request_id_trgm_idx",
    );
  });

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
});
