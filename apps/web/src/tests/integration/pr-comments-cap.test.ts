import { beforeEach, describe, expect, it, vi } from "vitest";

const { createFixMock, warnMock } = vi.hoisted(() => ({
  createFixMock: vi.fn(async (..._args: unknown[]) => ({
    fixId: "fix-1",
    status: "PENDING",
    success: true,
  })),
  warnMock: vi.fn(),
}));

vi.mock("@/server/modules/analysis/services/fixes.service", () => ({
  fixesService: { createFix: createFixMock },
}));
vi.mock("@/server/core/app-logger", () => ({
  appLogger: { error: vi.fn(), info: vi.fn(), warn: warnMock },
}));

import { prisma } from "@/server/core/db";
import {
  MAX_FIXABLE_COMMENTS,
  prCommentsService,
} from "@/server/modules/analysis/services/pr-comments.service";

import { cleanupDatabase, createTestUser } from "../helpers";

async function seedAnalysis() {
  const owner = await createTestUser("Alice");
  const repo = await prisma.repo.create({
    data: {
      createdByUserId: owner.user.id,
      defaultBranch: "main",
      githubId: 7_700_101,
      name: "demo",
      owner: "acme",
      url: "https://github.com/acme/demo",
      visibility: "PUBLIC",
      workspaceId: owner.workspace.id,
    },
  });
  const analysis = await prisma.pullRequestAnalysis.create({
    data: {
      baseSha: "base",
      headSha: "head",
      owner: "acme",
      prNumber: 1,
      repoId: repo.id,
      repoName: "demo",
      status: "COMPLETED",
    },
  });

  return { analysis, owner, repo };
}

describe("prCommentsService.fixAllComments on real rows", () => {
  beforeEach(async () => {
    await cleanupDatabase();
    createFixMock.mockClear();
    warnMock.mockClear();
  });

  it("builds one ordered fix from every stored comment", async () => {
    const { analysis, owner, repo } = await seedAnalysis();
    await prisma.pullRequestComment.createMany({
      data: [
        {
          analysisId: analysis.id,
          body: "b",
          filePath: "src/b.ts",
          findingType: "BUG",
          line: 1,
          riskLevel: 1,
        },
        {
          analysisId: analysis.id,
          body: "a9",
          filePath: "src/a.ts",
          findingType: "BUG",
          line: 9,
          riskLevel: 1,
        },
        {
          analysisId: analysis.id,
          body: "a2",
          filePath: "src/a.ts",
          findingType: "SECURITY",
          line: 2,
          riskLevel: 1,
        },
      ],
    });

    await prCommentsService.fixAllComments(
      owner.db,
      owner.user.id,
      analysis.id,
      owner.workspace.id,
    );

    const call = createFixMock.mock.calls[0]?.[2] as {
      findings: Array<{ file: string; line: number; suggestion: string }>;
      prAnalysisId: string;
      repoId: string;
    };
    expect(call.findings.map((finding) => `${finding.file}:${finding.line}`)).toStrictEqual([
      "src/a.ts:2",
      "src/a.ts:9",
      "src/b.ts:1",
    ]);
    expect(call.findings.map((finding) => finding.suggestion)).toStrictEqual(["a2", "a9", "b"]);
    expect(call.prAnalysisId).toBe(analysis.id);
    expect(call.repoId).toBe(repo.id);
    expect(warnMock).not.toHaveBeenCalled();
  });

  it("stops at 5000 real comments and warns instead of truncating silently", async () => {
    const { analysis, owner } = await seedAnalysis();
    const rows = Array.from({ length: MAX_FIXABLE_COMMENTS + 1 }, (_, index) => ({
      analysisId: analysis.id,
      body: `body ${index}`,
      filePath: "src/bulk.ts",
      findingType: "BUG",
      line: index + 1,
      riskLevel: 1,
    }));
    await prisma.pullRequestComment.createMany({ data: rows });

    await prCommentsService.fixAllComments(
      owner.db,
      owner.user.id,
      analysis.id,
      owner.workspace.id,
    );

    const call = createFixMock.mock.calls[0]?.[2] as { findings: unknown[] };
    // The public contract is 5000, not whatever the constant happens to be.
    expect(call.findings).toHaveLength(5000);
    expect(warnMock).toHaveBeenCalledWith({
      cap: MAX_FIXABLE_COMMENTS,
      msg: "pr_comment_fix_cap_hit",
      prAnalysisId: analysis.id,
    });
  });
});
