import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/core/db";
import { analysisRepo } from "@/server/modules/analysis/analysis.repository";
import type { PRChangedFileSnapshot } from "@/server/modules/analysis/logic/pr.types";

import { cleanupDatabase, createTestUser } from "../helpers";

const DAY_MS = 86_400_000;
const T1 = new Date("2026-01-01T00:00:00Z");
const T2 = new Date("2026-01-02T00:00:00Z");
const T3 = new Date("2026-01-03T00:00:00Z");

let nextGithubId = 4_200_000;

type Workspace = {
  repoId: string;
  repoName: string;
  repoOwner: string;
  workspaceId: string;
};

async function seedWorkspace(name: string): Promise<Workspace> {
  const owner = await createTestUser(name);
  const login = name.toLowerCase();
  const repo = await prisma.repo.create({
    data: {
      createdByUserId: owner.user.id,
      defaultBranch: "main",
      githubId: nextGithubId++,
      name: `repo-${login}`,
      owner: login,
      url: `https://github.com/${login}/repo-${login}`,
      visibility: "PUBLIC",
      workspaceId: owner.workspace.id,
    },
  });

  return {
    repoId: repo.id,
    repoName: repo.name,
    repoOwner: repo.owner,
    workspaceId: owner.workspace.id,
  };
}

async function seedAnalysis(input: {
  commitSha: string;
  createdAt: Date;
  repoId: string;
  status?: "DONE" | "FAILED" | "NEW" | "PENDING";
}) {
  return prisma.analysis.create({
    data: {
      commitSha: input.commitSha,
      createdAt: input.createdAt,
      repoId: input.repoId,
      status: input.status ?? "DONE",
    },
  });
}

async function seedPrAnalysis(input: {
  baseSha?: string;
  createdAt?: Date;
  headSha?: string;
  prNumber: number;
  repo: Workspace;
  status?: "ANALYZING" | "COMPLETED" | "FAILED" | "PENDING";
}) {
  return prisma.pullRequestAnalysis.create({
    data: {
      baseSha: input.baseSha ?? "base-sha",
      createdAt: input.createdAt,
      headSha: input.headSha ?? `head-${input.prNumber}`,
      owner: input.repo.repoOwner,
      prNumber: input.prNumber,
      repoId: input.repo.repoId,
      repoName: input.repo.repoName,
      status: input.status ?? "COMPLETED",
    },
  });
}

async function seedFix(input: {
  createdAt: Date;
  githubPrNumber?: number;
  githubPrUrl?: string;
  prAnalysisId?: string;
  repoId: string;
  status?: "COMPLETED" | "DRAFT" | "FAILED" | "GENERATING" | "PR_OPENED" | "READY_TO_APPLY";
  title: string;
}) {
  return prisma.generatedFix.create({
    data: {
      branch: `fix/${input.title.toLowerCase().replaceAll(" ", "-")}`,
      createdAt: input.createdAt,
      githubPrNumber: input.githubPrNumber,
      githubPrUrl: input.githubPrUrl,
      prAnalysisId: input.prAnalysisId,
      repoId: input.repoId,
      status: input.status ?? "DRAFT",
      title: input.title,
    },
  });
}

async function seedComment(input: {
  analysisId: string;
  body?: string;
  filePath: string;
  findingType?: string;
  line: number;
  riskLevel?: number;
}) {
  return prisma.pullRequestComment.create({
    data: {
      analysisId: input.analysisId,
      body: input.body ?? `Finding at ${input.filePath}`,
      filePath: input.filePath,
      findingType: input.findingType ?? "BUG",
      line: input.line,
      riskLevel: input.riskLevel ?? 5,
    },
  });
}

describe("analysisRepo.addComments", () => {
  beforeEach(cleanupDatabase);

  it("inserts one comment row per finding with every field it was given", async () => {
    const workspace = await seedWorkspace("CommentsOwner");
    const analysis = await seedPrAnalysis({ prNumber: 11, repo: workspace });

    const result = await analysisRepo.addComments(prisma, analysis.id, [
      {
        body: "First finding",
        filePath: "src/a.ts",
        findingType: "BUG",
        githubCommentId: 12_345,
        line: 4,
        riskLevel: 9,
        signature: "sig-first",
      },
      {
        body: "Second finding",
        filePath: "src/b.ts",
        findingType: "COMPLEXITY",
        line: 17,
        riskLevel: 3,
        signature: "sig-second",
      },
    ]);

    expect(result).toStrictEqual({ count: 2 });
    const stored = await prisma.pullRequestComment.findMany({
      orderBy: { line: "asc" },
      where: { analysisId: analysis.id },
    });
    expect(stored).toHaveLength(2);
    expect(
      stored.map((row) => ({
        body: row.body,
        filePath: row.filePath,
        findingType: row.findingType,
        githubCommentId: row.githubCommentId?.toString() ?? null,
        line: row.line,
        riskLevel: row.riskLevel,
        signature: row.signature,
      })),
    ).toStrictEqual([
      {
        body: "First finding",
        filePath: "src/a.ts",
        findingType: "BUG",
        githubCommentId: "12345",
        line: 4,
        riskLevel: 9,
        signature: "sig-first",
      },
      {
        body: "Second finding",
        filePath: "src/b.ts",
        findingType: "COMPLEXITY",
        githubCommentId: null,
        line: 17,
        riskLevel: 3,
        signature: "sig-second",
      },
    ]);
  });

  it("ignores a repeated signature in the same analysis", async () => {
    const workspace = await seedWorkspace("CommentsDuplicate");
    const analysis = await seedPrAnalysis({ prNumber: 13, repo: workspace });
    const comment = {
      body: "Same finding",
      filePath: "src/a.ts",
      findingType: "BUG",
      line: 4,
      riskLevel: 9,
      signature: "same-signature",
    };

    await expect(analysisRepo.addComments(prisma, analysis.id, [comment])).resolves.toStrictEqual({
      count: 1,
    });
    await expect(analysisRepo.addComments(prisma, analysis.id, [comment])).resolves.toStrictEqual({
      count: 0,
    });

    const stored = await prisma.pullRequestComment.findMany({
      where: { analysisId: analysis.id },
    });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.signature).toBe("same-signature");
  });

  it("allows multiple unsigned comments in one analysis", async () => {
    const workspace = await seedWorkspace("CommentsUnsigned");
    const analysis = await seedPrAnalysis({ prNumber: 14, repo: workspace });

    await seedComment({ analysisId: analysis.id, filePath: "src/a.ts", line: 1 });
    await seedComment({ analysisId: analysis.id, filePath: "src/b.ts", line: 2 });

    const stored = await prisma.pullRequestComment.findMany({
      where: { analysisId: analysis.id },
    });
    expect(stored).toHaveLength(2);
    expect(stored.map((row) => row.signature)).toStrictEqual([null, null]);
  });

  it("writes no row when a run produced no findings", async () => {
    const workspace = await seedWorkspace("CommentsEmpty");
    const analysis = await seedPrAnalysis({ prNumber: 12, repo: workspace });

    await expect(analysisRepo.addComments(prisma, analysis.id, [])).resolves.toStrictEqual({
      count: 0,
    });
    await expect(
      prisma.pullRequestComment.count({ where: { analysisId: analysis.id } }),
    ).resolves.toBe(0);
  });
});

describe("analysisRepo.create", () => {
  beforeEach(cleanupDatabase);

  it("creates a draft fix linked to the repo and the PR analysis", async () => {
    const workspace = await seedWorkspace("FixCreate");
    const analysis = await seedPrAnalysis({ prNumber: 21, repo: workspace });

    const fix = await analysisRepo.create(prisma, {
      branch: "fix/add-guard",
      description: "Guards the null path",
      prAnalysisId: analysis.id,
      repoId: workspace.repoId,
      title: "Add guard",
    });

    expect(fix).toMatchObject({
      branch: "fix/add-guard",
      createdByUser: false,
      description: "Guards the null path",
      prAnalysisId: analysis.id,
      repoId: workspace.repoId,
      status: "DRAFT",
      title: "Add guard",
    });
    await expect(prisma.generatedFix.findUnique({ where: { id: fix.id } })).resolves.toMatchObject({
      branch: "fix/add-guard",
      title: "Add guard",
    });
  });

  it("leaves the PR analysis unset when the fix is not tied to one", async () => {
    const workspace = await seedWorkspace("FixStandalone");

    const fix = await analysisRepo.create(prisma, {
      branch: "fix/standalone",
      createdByUser: true,
      repoId: workspace.repoId,
      title: "Standalone fix",
    });

    expect(fix).toMatchObject({
      createdByUser: true,
      description: null,
      prAnalysisId: null,
      status: "DRAFT",
    });
  });

  it("leaves no fix behind when the PR analysis does not exist", async () => {
    const workspace = await seedWorkspace("FixOrphan");

    await expect(
      analysisRepo.create(prisma, {
        branch: "fix/orphan",
        prAnalysisId: randomUUID(),
        repoId: workspace.repoId,
        title: "Orphan fix",
      }),
    ).rejects.toMatchObject({ code: "P2025" });

    await expect(prisma.generatedFix.count({ where: { repoId: workspace.repoId } })).resolves.toBe(
      0,
    );
  });
});

describe("analysisRepo.createPRAnalysis", () => {
  beforeEach(cleanupDatabase);

  it("creates a pending analysis connected to the repo", async () => {
    const workspace = await seedWorkspace("PrCreate");

    const created = await analysisRepo.createPRAnalysis(prisma, {
      baseSha: "base-create",
      headSha: "head-create",
      owner: workspace.repoOwner,
      prNumber: 31,
      repoId: workspace.repoId,
      repoName: workspace.repoName,
    });

    expect(created).toMatchObject({
      baseSha: "base-create",
      headSha: "head-create",
      owner: workspace.repoOwner,
      prNumber: 31,
      repoId: workspace.repoId,
      repoName: workspace.repoName,
      status: "PENDING",
    });
  });

  it("rejects a repeat of the same head sha and keeps the first row", async () => {
    const workspace = await seedWorkspace("PrCreateDuplicate");
    const input = {
      baseSha: "base-first",
      headSha: "head-same",
      owner: workspace.repoOwner,
      prNumber: 32,
      repoId: workspace.repoId,
      repoName: workspace.repoName,
    };

    const first = await analysisRepo.createPRAnalysis(prisma, input);

    await expect(
      analysisRepo.createPRAnalysis(prisma, { ...input, baseSha: "base-second" }),
    ).rejects.toMatchObject({ code: "P2002" });

    await expect(
      prisma.pullRequestAnalysis.count({ where: { repoId: workspace.repoId } }),
    ).resolves.toBe(1);
    await expect(
      prisma.pullRequestAnalysis.findUniqueOrThrow({ where: { id: first.id } }),
    ).resolves.toMatchObject({ baseSha: "base-first" });
  });
});

describe("analysisRepo.getById", () => {
  beforeEach(cleanupDatabase);

  it("returns the fix to its own workspace and null to another one", async () => {
    const mine = await seedWorkspace("FixByIdMine");
    const other = await seedWorkspace("FixByIdOther");
    const myFix = await seedFix({ createdAt: T1, repoId: mine.repoId, title: "Mine" });
    const otherFix = await seedFix({ createdAt: T1, repoId: other.repoId, title: "Theirs" });

    await expect(analysisRepo.getById(prisma, myFix.id, mine.workspaceId)).resolves.toMatchObject({
      id: myFix.id,
      title: "Mine",
    });
    await expect(analysisRepo.getById(prisma, myFix.id, other.workspaceId)).resolves.toBeNull();
    await expect(
      analysisRepo.getById(prisma, otherFix.id, other.workspaceId),
    ).resolves.toMatchObject({ id: otherFix.id, title: "Theirs" });
  });

  it("returns null for an id no fix has", async () => {
    const workspace = await seedWorkspace("FixByIdMissing");
    await seedFix({ createdAt: T1, repoId: workspace.repoId, title: "Present" });

    await expect(analysisRepo.getById(prisma, randomUUID(), workspace.workspaceId)).resolves.toBe(
      null,
    );
  });
});

describe("analysisRepo.getByRepoAndPRNumber", () => {
  beforeEach(cleanupDatabase);

  it("returns the newest run when a PR was analyzed at two head shas", async () => {
    const workspace = await seedWorkspace("PrNumberNewest");
    await seedPrAnalysis({
      createdAt: T1,
      headSha: "head-old",
      prNumber: 41,
      repo: workspace,
    });
    const newest = await seedPrAnalysis({
      createdAt: T2,
      headSha: "head-new",
      prNumber: 41,
      repo: workspace,
    });

    await expect(
      analysisRepo.getByRepoAndPRNumber(prisma, workspace.repoId, 41, workspace.workspaceId),
    ).resolves.toStrictEqual({ id: newest.id });
  });

  it("returns nothing for another workspace's repository", async () => {
    const mine = await seedWorkspace("PrNumberMine");
    const other = await seedWorkspace("PrNumberOther");
    const myAnalysis = await seedPrAnalysis({ prNumber: 42, repo: mine });
    const otherAnalysis = await seedPrAnalysis({ prNumber: 42, repo: other });

    await expect(
      analysisRepo.getByRepoAndPRNumber(prisma, mine.repoId, 42, mine.workspaceId),
    ).resolves.toStrictEqual({ id: myAnalysis.id });
    await expect(
      analysisRepo.getByRepoAndPRNumber(prisma, mine.repoId, 42, other.workspaceId),
    ).resolves.toBeNull();
    await expect(
      analysisRepo.getByRepoAndPRNumber(prisma, other.repoId, 42, other.workspaceId),
    ).resolves.toStrictEqual({ id: otherAnalysis.id });
  });

  it("returns null for a PR number the repository has not analyzed", async () => {
    const workspace = await seedWorkspace("PrNumberMissing");
    const analysis = await seedPrAnalysis({ prNumber: 43, repo: workspace });

    await expect(
      analysisRepo.getByRepoAndPRNumber(prisma, workspace.repoId, 43, workspace.workspaceId),
    ).resolves.toStrictEqual({ id: analysis.id });
    await expect(
      analysisRepo.getByRepoAndPRNumber(prisma, workspace.repoId, 44, workspace.workspaceId),
    ).resolves.toBeNull();
  });
});

describe("analysisRepo.getLatestRef", () => {
  beforeEach(cleanupDatabase);

  it("returns the newest completed analysis and skips newer unfinished runs", async () => {
    const workspace = await seedWorkspace("LatestRefOwner");
    await seedAnalysis({ commitSha: "sha-old", createdAt: T1, repoId: workspace.repoId });
    const newest = await seedAnalysis({
      commitSha: "sha-new",
      createdAt: T2,
      repoId: workspace.repoId,
    });
    await seedAnalysis({
      commitSha: "sha-pending",
      createdAt: T3,
      repoId: workspace.repoId,
      status: "PENDING",
    });

    await expect(
      analysisRepo.getLatestRef(prisma, workspace.repoId, workspace.workspaceId),
    ).resolves.toStrictEqual({ analysisId: newest.id, commitSha: "sha-new", createdAt: T2 });
  });

  it("returns null when no run has completed", async () => {
    const workspace = await seedWorkspace("LatestRefUnfinished");
    await seedAnalysis({
      commitSha: "sha-pending",
      createdAt: T1,
      repoId: workspace.repoId,
      status: "PENDING",
    });
    await seedAnalysis({
      commitSha: "sha-failed",
      createdAt: T2,
      repoId: workspace.repoId,
      status: "FAILED",
    });

    await expect(
      analysisRepo.getLatestRef(prisma, workspace.repoId, workspace.workspaceId),
    ).resolves.toBeNull();
  });

  it("returns nothing for another workspace's repository", async () => {
    const mine = await seedWorkspace("LatestRefMine");
    const other = await seedWorkspace("LatestRefOther");
    const myRef = await seedAnalysis({
      commitSha: "sha-mine",
      createdAt: T1,
      repoId: mine.repoId,
    });
    const otherRef = await seedAnalysis({
      commitSha: "sha-other",
      createdAt: T1,
      repoId: other.repoId,
    });

    await expect(
      analysisRepo.getLatestRef(prisma, mine.repoId, mine.workspaceId),
    ).resolves.toMatchObject({ analysisId: myRef.id });
    await expect(analysisRepo.getLatestRef(prisma, mine.repoId, other.workspaceId)).resolves.toBe(
      null,
    );
    await expect(
      analysisRepo.getLatestRef(prisma, other.repoId, other.workspaceId),
    ).resolves.toMatchObject({ analysisId: otherRef.id });
  });
});

describe("analysisRepo.loadRelatedFixes", () => {
  beforeEach(cleanupDatabase);

  it("returns the summaries of the given analyses newest first", async () => {
    const workspace = await seedWorkspace("RelatedFixesOwner");
    const analysis = await seedPrAnalysis({ prNumber: 51, repo: workspace });
    const oldest = await seedFix({
      createdAt: T1,
      githubPrNumber: 101,
      githubPrUrl: "https://github.com/acme/repo/pull/101",
      prAnalysisId: analysis.id,
      repoId: workspace.repoId,
      status: "PR_OPENED",
      title: "Oldest fix",
    });
    const newest = await seedFix({
      createdAt: T3,
      githubPrNumber: 103,
      githubPrUrl: "https://github.com/acme/repo/pull/103",
      prAnalysisId: analysis.id,
      repoId: workspace.repoId,
      status: "PR_OPENED",
      title: "Newest fix",
    });
    const middle = await seedFix({
      createdAt: T2,
      githubPrNumber: 102,
      githubPrUrl: "https://github.com/acme/repo/pull/102",
      prAnalysisId: analysis.id,
      repoId: workspace.repoId,
      status: "COMPLETED",
      title: "Middle fix",
    });

    const summaries = await analysisRepo.loadRelatedFixes(
      prisma,
      [analysis.id],
      workspace.workspaceId,
    );

    expect(summaries).toStrictEqual([
      {
        githubPrNumber: 103,
        githubPrUrl: "https://github.com/acme/repo/pull/103",
        id: newest.id,
        status: "PR_OPENED",
        title: "Newest fix",
      },
      {
        githubPrNumber: 102,
        githubPrUrl: "https://github.com/acme/repo/pull/102",
        id: middle.id,
        status: "COMPLETED",
        title: "Middle fix",
      },
      {
        githubPrNumber: 101,
        githubPrUrl: "https://github.com/acme/repo/pull/101",
        id: oldest.id,
        status: "PR_OPENED",
        title: "Oldest fix",
      },
    ]);
  });

  it("excludes other analyses and fixes with no PR analysis", async () => {
    const workspace = await seedWorkspace("RelatedFixesScope");
    const included = await seedPrAnalysis({ prNumber: 52, repo: workspace });
    const excluded = await seedPrAnalysis({ prNumber: 53, repo: workspace });
    const kept = await seedFix({
      createdAt: T1,
      prAnalysisId: included.id,
      repoId: workspace.repoId,
      title: "Kept fix",
    });
    await seedFix({
      createdAt: T2,
      prAnalysisId: excluded.id,
      repoId: workspace.repoId,
      title: "Other analysis fix",
    });
    await seedFix({
      createdAt: T3,
      repoId: workspace.repoId,
      title: "Unlinked fix",
    });

    const summaries = await analysisRepo.loadRelatedFixes(
      prisma,
      [included.id],
      workspace.workspaceId,
    );

    expect(summaries.map((summary) => summary.id)).toStrictEqual([kept.id]);
  });

  it("ignores blank analysis ids instead of sending them to Postgres", async () => {
    const workspace = await seedWorkspace("RelatedFixesBlank");
    const analysis = await seedPrAnalysis({ prNumber: 54, repo: workspace });
    const kept = await seedFix({
      createdAt: T1,
      prAnalysisId: analysis.id,
      repoId: workspace.repoId,
      title: "Kept fix",
    });

    const summaries = await analysisRepo.loadRelatedFixes(
      prisma,
      ["", analysis.id],
      workspace.workspaceId,
    );

    expect(summaries.map((summary) => summary.id)).toStrictEqual([kept.id]);
  });

  it("returns an empty list when there are no analysis ids", async () => {
    const workspace = await seedWorkspace("RelatedFixesEmpty");
    const analysis = await seedPrAnalysis({ prNumber: 55, repo: workspace });
    await seedFix({
      createdAt: T1,
      prAnalysisId: analysis.id,
      repoId: workspace.repoId,
      title: "Not requested",
    });

    await expect(
      analysisRepo.loadRelatedFixes(prisma, [], workspace.workspaceId),
    ).resolves.toStrictEqual([]);
  });

  it("caps the related fixes at the eight newest", async () => {
    const workspace = await seedWorkspace("RelatedFixesCap");
    const analysis = await seedPrAnalysis({ prNumber: 56, repo: workspace });
    for (const index of Array.from({ length: 10 }, (_, offset) => offset)) {
      await seedFix({
        createdAt: new Date(T1.getTime() + index * DAY_MS),
        prAnalysisId: analysis.id,
        repoId: workspace.repoId,
        title: `Fix ${index}`,
      });
    }

    const summaries = await analysisRepo.loadRelatedFixes(
      prisma,
      [analysis.id],
      workspace.workspaceId,
    );

    expect(summaries).toHaveLength(8);
    expect(summaries.map((summary) => summary.title)).toStrictEqual([
      "Fix 9",
      "Fix 8",
      "Fix 7",
      "Fix 6",
      "Fix 5",
      "Fix 4",
      "Fix 3",
      "Fix 2",
    ]);
  });

  it("returns nothing for analysis ids owned by another workspace", async () => {
    const mine = await seedWorkspace("RelatedFixesMine");
    const other = await seedWorkspace("RelatedFixesOther");
    const otherAnalysis = await seedPrAnalysis({ prNumber: 57, repo: other });
    const otherFix = await seedFix({
      createdAt: T1,
      prAnalysisId: otherAnalysis.id,
      repoId: other.repoId,
      title: "Other workspace fix",
    });

    await expect(
      analysisRepo.loadRelatedFixes(prisma, [otherAnalysis.id], mine.workspaceId),
    ).resolves.toStrictEqual([]);
    await expect(
      analysisRepo.loadRelatedFixes(prisma, [otherAnalysis.id], other.workspaceId),
    ).resolves.toMatchObject([{ id: otherFix.id }]);
  });
});

describe("analysisRepo.loadRelatedPrFindings", () => {
  beforeEach(cleanupDatabase);

  it("returns findings for the related files with their analysis context", async () => {
    const workspace = await seedWorkspace("FindingsOwner");
    const older = await seedPrAnalysis({
      createdAt: T1,
      prNumber: 61,
      repo: workspace,
    });
    const newer = await seedPrAnalysis({
      createdAt: T2,
      prNumber: 62,
      repo: workspace,
    });
    const olderComment = await seedComment({
      analysisId: older.id,
      body: "Older finding",
      filePath: "src/a.ts",
      findingType: "BUG",
      line: 3,
      riskLevel: 4,
    });
    const newerComment = await seedComment({
      analysisId: newer.id,
      body: "Newer finding",
      filePath: "src/b.ts",
      findingType: "PERFORMANCE",
      line: 8,
      riskLevel: 2,
    });
    await seedComment({
      analysisId: newer.id,
      filePath: "src/c.ts",
      line: 1,
    });

    const findings = await analysisRepo.loadRelatedPrFindings(
      prisma,
      workspace.repoId,
      workspace.workspaceId,
      ["src/a.ts", "src/b.ts"],
    );

    expect(findings).toStrictEqual([
      {
        body: "Newer finding",
        filePath: "src/b.ts",
        findingType: "PERFORMANCE",
        id: newerComment.id,
        line: 8,
        prAnalysisId: newer.id,
        prNumber: 62,
        riskLevel: 2,
      },
      {
        body: "Older finding",
        filePath: "src/a.ts",
        findingType: "BUG",
        id: olderComment.id,
        line: 3,
        prAnalysisId: older.id,
        prNumber: 61,
        riskLevel: 4,
      },
    ]);
  });

  it("orders findings of the same analysis by descending risk", async () => {
    const workspace = await seedWorkspace("FindingsRiskOrder");
    const analysis = await seedPrAnalysis({ createdAt: T1, prNumber: 63, repo: workspace });
    const low = await seedComment({
      analysisId: analysis.id,
      filePath: "src/a.ts",
      line: 1,
      riskLevel: 2,
    });
    const high = await seedComment({
      analysisId: analysis.id,
      filePath: "src/b.ts",
      line: 2,
      riskLevel: 9,
    });

    const findings = await analysisRepo.loadRelatedPrFindings(
      prisma,
      workspace.repoId,
      workspace.workspaceId,
      ["src/a.ts", "src/b.ts"],
    );

    expect(findings.map((finding) => finding.id)).toStrictEqual([high.id, low.id]);
  });

  it("returns an empty list when no related file is given", async () => {
    const workspace = await seedWorkspace("FindingsEmpty");
    const analysis = await seedPrAnalysis({ prNumber: 64, repo: workspace });
    await seedComment({ analysisId: analysis.id, filePath: "src/a.ts", line: 1 });

    await expect(
      analysisRepo.loadRelatedPrFindings(prisma, workspace.repoId, workspace.workspaceId, []),
    ).resolves.toStrictEqual([]);
  });

  it("caps the related findings at the twelve newest", async () => {
    const workspace = await seedWorkspace("FindingsCap");
    const older = await seedPrAnalysis({ createdAt: T1, prNumber: 65, repo: workspace });
    const newer = await seedPrAnalysis({ createdAt: T2, prNumber: 66, repo: workspace });

    for (const index of Array.from({ length: 6 }, (_, offset) => offset)) {
      await seedComment({
        analysisId: older.id,
        filePath: `src/old-${index}.ts`,
        line: index + 1,
        riskLevel: index,
      });
    }
    for (const index of Array.from({ length: 7 }, (_, offset) => offset)) {
      await seedComment({
        analysisId: newer.id,
        filePath: `src/new-${index}.ts`,
        line: index + 1,
        riskLevel: index,
      });
    }

    const relatedFiles = Array.from({ length: 13 }, (_, index) =>
      index < 6 ? `src/old-${index}.ts` : `src/new-${index - 6}.ts`,
    );
    const findings = await analysisRepo.loadRelatedPrFindings(
      prisma,
      workspace.repoId,
      workspace.workspaceId,
      relatedFiles,
    );

    expect(findings).toHaveLength(12);
    expect(findings.map((finding) => finding.filePath)).not.toContain("src/old-0.ts");
    expect(findings.map((finding) => finding.filePath)).toContain("src/old-1.ts");
  });

  it("returns no findings for a repository id paired with another workspace", async () => {
    const mine = await seedWorkspace("FindingsMine");
    const other = await seedWorkspace("FindingsOther");
    const myAnalysis = await seedPrAnalysis({ createdAt: T1, prNumber: 67, repo: mine });
    const otherAnalysis = await seedPrAnalysis({ createdAt: T1, prNumber: 68, repo: other });
    await seedComment({ analysisId: myAnalysis.id, filePath: "src/shared.ts", line: 1 });
    const otherComment = await seedComment({
      analysisId: otherAnalysis.id,
      filePath: "src/shared.ts",
      line: 2,
    });

    await expect(
      analysisRepo.loadRelatedPrFindings(prisma, other.repoId, mine.workspaceId, ["src/shared.ts"]),
    ).resolves.toStrictEqual([]);
    await expect(
      analysisRepo.loadRelatedPrFindings(prisma, other.repoId, other.workspaceId, [
        "src/shared.ts",
      ]),
    ).resolves.toMatchObject([{ id: otherComment.id }]);
  });
});

describe("analysisRepo.storeChangedFilesSnapshot", () => {
  beforeEach(cleanupDatabase);

  const SNAPSHOT: PRChangedFileSnapshot[] = [
    {
      additions: 3,
      deletions: 1,
      filePath: "src/a.ts",
      previousFilePath: null,
      status: "modified",
    },
    {
      additions: 10,
      deletions: 0,
      filePath: "src/b.ts",
      previousFilePath: "src/old-b.ts",
      status: "renamed",
    },
  ];

  it("writes the snapshot and leaves the other analysis fields alone", async () => {
    const workspace = await seedWorkspace("SnapshotOwner");
    const analysis = await seedPrAnalysis({ createdAt: T1, prNumber: 71, repo: workspace });
    const findings = [{ file: "src/x.ts", line: 1, message: "Old", title: "Old", type: "BUG" }];
    await prisma.pullRequestAnalysis.update({
      data: { error: "previous failure", findingsJson: findings, riskScore: 6 },
      where: { id: analysis.id },
    });

    const updated = await analysisRepo.storeChangedFilesSnapshot(prisma, analysis.id, SNAPSHOT);

    expect(updated.changedFilesJson).toStrictEqual(SNAPSHOT);
    const stored = await prisma.pullRequestAnalysis.findUniqueOrThrow({
      where: { id: analysis.id },
    });
    expect(stored.changedFilesJson).toStrictEqual(SNAPSHOT);
    expect(stored.baseSha).toBe(analysis.baseSha);
    expect(stored.headSha).toBe(analysis.headSha);
    expect(stored.status).toBe("COMPLETED");
    expect(stored.error).toBe("previous failure");
    expect(stored.riskScore).toBe(6);
    expect(stored.findingsJson).toStrictEqual(findings);
  });

  it("stores an empty snapshot instead of treating it as no update", async () => {
    const workspace = await seedWorkspace("SnapshotEmpty");
    const analysis = await seedPrAnalysis({ createdAt: T1, prNumber: 72, repo: workspace });
    await analysisRepo.storeChangedFilesSnapshot(prisma, analysis.id, SNAPSHOT);

    const updated = await analysisRepo.storeChangedFilesSnapshot(prisma, analysis.id, []);

    expect(updated.changedFilesJson).toStrictEqual([]);
  });

  it("rejects an unknown id and writes nothing", async () => {
    const workspace = await seedWorkspace("SnapshotMissing");
    await seedPrAnalysis({ createdAt: T1, prNumber: 73, repo: workspace });

    await expect(
      analysisRepo.storeChangedFilesSnapshot(prisma, randomUUID(), SNAPSHOT),
    ).rejects.toMatchObject({ code: "P2025" });
    await expect(
      prisma.pullRequestAnalysis.count({ where: { repoId: workspace.repoId } }),
    ).resolves.toBe(1);
  });
});

describe("analysisRepo.updatePRAnalysis", () => {
  beforeEach(cleanupDatabase);

  it("updates only the sha that was provided", async () => {
    const workspace = await seedWorkspace("UpdatePrShas");
    const analysis = await seedPrAnalysis({
      baseSha: "base-old",
      createdAt: T1,
      headSha: "head-old",
      prNumber: 81,
      repo: workspace,
    });

    const afterBase = await analysisRepo.updatePRAnalysis(prisma, analysis.id, {
      baseSha: "base-new",
    });
    expect(afterBase.baseSha).toBe("base-new");
    expect(afterBase.headSha).toBe("head-old");

    const afterHead = await analysisRepo.updatePRAnalysis(prisma, analysis.id, {
      headSha: "head-new",
    });
    expect(afterHead.baseSha).toBe("base-new");
    expect(afterHead.headSha).toBe("head-new");
  });
});

describe("analysisRepo.updatePRAnalysisStatus", () => {
  beforeEach(cleanupDatabase);

  const FINDINGS = [
    {
      file: "src/a.ts",
      line: 2,
      message: "Fix the null path",
      score: 5,
      title: "Null path",
      type: "BUG",
    },
  ];

  it("writes the status, error, risk score and findings together", async () => {
    const workspace = await seedWorkspace("UpdatePrStatusFull");
    const analysis = await seedPrAnalysis({ createdAt: T1, prNumber: 91, repo: workspace });

    const updated = await analysisRepo.updatePRAnalysisStatus(prisma, analysis.id, "FAILED", {
      error: "model timeout",
      findingsJson: FINDINGS,
      riskScore: 8,
    });

    expect(updated).toMatchObject({ error: "model timeout", riskScore: 8, status: "FAILED" });
    expect(updated.findingsJson).toStrictEqual(FINDINGS);
    await expect(
      prisma.pullRequestAnalysis.findUniqueOrThrow({ where: { id: analysis.id } }),
    ).resolves.toMatchObject({ error: "model timeout", riskScore: 8, status: "FAILED" });
  });

  it("keeps the stored findings when a later update changes only the status", async () => {
    const workspace = await seedWorkspace("UpdatePrStatusPartial");
    const analysis = await seedPrAnalysis({ createdAt: T1, prNumber: 92, repo: workspace });
    await prisma.pullRequestAnalysis.update({
      data: { findingsJson: FINDINGS },
      where: { id: analysis.id },
    });

    const updated = await analysisRepo.updatePRAnalysisStatus(prisma, analysis.id, "ANALYZING");

    expect(updated.status).toBe("ANALYZING");
    expect(updated.findingsJson).toStrictEqual(FINDINGS);
  });

  // breaks when: a retry that ends COMPLETED keeps the previous attempt's error, so the PR impact
  // endpoint reports a successful analysis as errored.
  it("clears the previous error when the retry succeeds", async () => {
    const workspace = await seedWorkspace("UpdatePrStatusRetry");
    const analysis = await seedPrAnalysis({ createdAt: T1, prNumber: 94, repo: workspace });

    await analysisRepo.updatePRAnalysisStatus(prisma, analysis.id, "FAILED", {
      error: "model timeout",
      riskScore: 9,
    });

    await analysisRepo.updatePRAnalysisStatus(prisma, analysis.id, "ANALYZING");
    const completed = await analysisRepo.updatePRAnalysisStatus(prisma, analysis.id, "COMPLETED", {
      findingsJson: FINDINGS,
      riskScore: 3,
    });

    expect(completed).toMatchObject({ error: null, riskScore: 3, status: "COMPLETED" });
    await expect(
      prisma.pullRequestAnalysis.findUniqueOrThrow({ where: { id: analysis.id } }),
    ).resolves.toMatchObject({ error: null, riskScore: 3 });
  });

  it("stores an empty findings array instead of skipping it", async () => {
    const workspace = await seedWorkspace("UpdatePrStatusEmpty");
    const analysis = await seedPrAnalysis({ createdAt: T1, prNumber: 93, repo: workspace });
    await prisma.pullRequestAnalysis.update({
      data: { findingsJson: FINDINGS },
      where: { id: analysis.id },
    });

    const updated = await analysisRepo.updatePRAnalysisStatus(prisma, analysis.id, "COMPLETED", {
      findingsJson: [],
    });

    expect(updated.findingsJson).toStrictEqual([]);
  });
});

describe("analysisRepo.updateStatus", () => {
  beforeEach(cleanupDatabase);

  it("writes the new status and the PR details it was given", async () => {
    const workspace = await seedWorkspace("UpdateFixStatus");
    const fix = await seedFix({ createdAt: T1, repoId: workspace.repoId, title: "Open a PR" });

    const updated = await analysisRepo.updateStatus(prisma, fix.id, "PR_OPENED", {
      estimatedImpact: 42,
      githubPrNumber: 501,
      githubPrUrl: "https://github.com/acme/repo/pull/501",
    });

    expect(updated).toMatchObject({
      estimatedImpact: 42,
      githubPrNumber: 501,
      githubPrUrl: "https://github.com/acme/repo/pull/501",
      status: "PR_OPENED",
    });
    await expect(
      prisma.generatedFix.findUniqueOrThrow({ where: { id: fix.id } }),
    ).resolves.toMatchObject({ githubPrNumber: 501, status: "PR_OPENED" });
  });

  it("leaves the PR details alone when only the status changes", async () => {
    const workspace = await seedWorkspace("UpdateFixStatusPartial");
    const fix = await seedFix({ createdAt: T1, repoId: workspace.repoId, title: "Opened PR" });
    await analysisRepo.updateStatus(prisma, fix.id, "PR_OPENED", {
      estimatedImpact: 42,
      githubPrNumber: 502,
      githubPrUrl: "https://github.com/acme/repo/pull/502",
    });

    const updated = await analysisRepo.updateStatus(prisma, fix.id, "COMPLETED");

    expect(updated).toMatchObject({
      estimatedImpact: 42,
      githubPrNumber: 502,
      githubPrUrl: "https://github.com/acme/repo/pull/502",
      status: "COMPLETED",
    });
  });
});
