import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/core/realtime", () => ({
  realtimeService: {
    user: () => ({ publish: vi.fn() }),
    userBatch: vi.fn(async () => undefined),
  },
}));
vi.mock("@/server/core/posthog-events", () => ({ trackServerEvent: vi.fn() }));
vi.mock("@/server/modules/analysis/services/doc-sync.service", () => ({
  docSyncService: { autoSyncDocsToGithub: vi.fn(async () => null) },
}));

import { prisma } from "@/server/core/db";
import defaultAiResult from "@/server/modules/analysis/fixtures/default-ai-result.json";
import defaultMetrics from "@/server/modules/analysis/fixtures/default-metrics.json";
import { analysisLifecycleService } from "@/server/modules/analysis/services/analysis-lifecycle.service";

import { cleanupDatabase, createTestUser } from "../helpers";

const DOCS = { generatedChangelog: "changelog", generatedReadme: "# readme" };

async function seed() {
  const owner = await createTestUser("Alice");
  const repo = await prisma.repo.create({
    data: {
      createdByUserId: owner.user.id,
      defaultBranch: "main",
      description: "A repo",
      forks: 1,
      githubId: 7_700_201,
      name: "demo",
      openIssues: 0,
      owner: "acme",
      size: 100,
      stars: 3,
      url: "https://github.com/acme/demo",
      visibility: "PUBLIC",
      workspaceId: owner.workspace.id,
    },
  });
  const analysis = await prisma.analysis.create({
    data: { repoId: repo.id, status: "PENDING" },
  });

  return { analysis, owner, repo };
}

function params(input: {
  analysisId: string;
  repo: Awaited<ReturnType<typeof seed>>["repo"];
  userId: string;
  workspaceId: string;
}) {
  return {
    aiResult: defaultAiResult as never,
    analysisId: input.analysisId,
    busFactor: 2,
    channelName: "channel",
    currentSha: "sha-integration",
    generatedDocsData: DOCS as never,
    hardMetrics: defaultMetrics as never,
    rawContributors: [{ contributions: 3, login: "alice" }],
    repo: input.repo,
    repositoryFacts: (defaultAiResult as { repository_facts?: unknown[] }).repository_facts ?? [],
    repositoryFindings: (defaultAiResult as { findings?: unknown[] }).findings ?? [],
    userId: input.userId,
    workspaceId: input.workspaceId,
  } as never;
}

describe("analysisLifecycleService.saveResults transaction", () => {
  beforeEach(async () => {
    await cleanupDatabase();
  });

  it("commits the analysis row, the generated docs and the notification together", async () => {
    const { analysis, owner, repo } = await seed();

    const score = await analysisLifecycleService.saveResults(
      params({
        analysisId: analysis.id,
        repo,
        userId: owner.user.id,
        workspaceId: owner.workspace.id,
      }),
    );

    const stored = await prisma.analysis.findUniqueOrThrow({ where: { id: analysis.id } });
    expect(stored.status).toBe("DONE");
    expect(stored.progress).toBe(100);
    expect(stored.commitSha).toBe("sha-integration");
    expect(stored.message).toBe("Completed successfully");
    expect(stored.score).toBe(score);
    expect(stored.metricsJson).not.toBeNull();
    expect(stored.resultJson).not.toBeNull();

    const docs = await prisma.document.findMany({
      orderBy: { type: "asc" },
      where: { analysisId: analysis.id },
    });
    expect(docs.map((doc) => doc.type).sort()).toStrictEqual(["CHANGELOG", "README"]);
    expect(docs.every((doc) => doc.version === "sha-integration")).toBe(true);

    const notification = await prisma.notification.findFirstOrThrow({
      where: { repoId: repo.id, userId: owner.user.id },
    });
    expect(notification.body).toBe(`Health Score: ${score}/100`);
    expect(notification.title).toBe("Analysis for acme/demo ready");
    expect(notification.type).toBe("SUCCESS");

    const user = await prisma.user.findUniqueOrThrow({ where: { id: owner.user.id } });
    expect(user.activatedAt).not.toBeNull();
  });

  it("rolls the analysis row back when the notification insert fails", async () => {
    const { analysis, owner, repo } = await seed();

    await expect(
      analysisLifecycleService.saveResults(
        params({
          analysisId: analysis.id,
          repo,
          userId: "00000000-0000-7000-8000-000000000000",
          workspaceId: owner.workspace.id,
        }),
      ),
    ).rejects.toThrow(/notifications_user_id_fkey|Foreign key constraint/i);

    const stored = await prisma.analysis.findUniqueOrThrow({ where: { id: analysis.id } });
    expect(stored.status).toBe("PENDING");
    expect(stored.commitSha).toBeNull();
    await expect(prisma.document.count({ where: { analysisId: analysis.id } })).resolves.toBe(0);
    await expect(prisma.notification.count()).resolves.toBe(0);
  });
});
