import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  debug: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: {
    debug: mocks.debug,
    error: mocks.error,
    info: mocks.info,
    warn: mocks.warn,
  },
}));

import { prAnalysisLogger } from "./pr-analysis-logger";

const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const PR_NUMBER = 42;

const CONFIG = {
  ciSkip: false,
  commentStyle: "DETAILED" as const,
  enabled: true,
  excludePatterns: ["**/*.md"],
  focusAreas: [],
  tokenBudget: 30_000,
};

describe("prAnalysisLogger", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("logs the analysis lifecycle with the PR identity", () => {
    prAnalysisLogger.analyzeStarted(REPO_ID, PR_NUMBER, 30_000);
    prAnalysisLogger.analyzeCompleted(REPO_ID, PR_NUMBER, 1234, 3);
    prAnalysisLogger.analyzeFailed(REPO_ID, PR_NUMBER, "boom");

    expect(mocks.info).toHaveBeenNthCalledWith(1, {
      msg: "pr_analysis_started",
      phase: "initialization",
      prNumber: PR_NUMBER,
      repoId: REPO_ID,
      tokenBudget: 30_000,
    });
    expect(mocks.info).toHaveBeenNthCalledWith(2, {
      findings: 3,
      msg: "pr_analysis_completed",
      prNumber: PR_NUMBER,
      repoId: REPO_ID,
      totalDuration: 1234,
    });
    expect(mocks.error).toHaveBeenCalledWith({
      error: "boom",
      msg: "pr_analysis_failed",
      prNumber: PR_NUMBER,
      repoId: REPO_ID,
    });
  });

  it("logs phase completion with distinct phase names and durations", () => {
    prAnalysisLogger.sentinelPhaseStarted(REPO_ID, PR_NUMBER);
    prAnalysisLogger.sentinelPhaseCompleted(REPO_ID, PR_NUMBER, 2, 100);
    prAnalysisLogger.mapperPhaseCompleted(REPO_ID, PR_NUMBER, 1, 200);

    expect(mocks.info.mock.calls).toEqual([
      [
        {
          msg: "pr_analysis_phase",
          phase: "sentinel",
          prNumber: PR_NUMBER,
          repoId: REPO_ID,
          status: "started",
        },
      ],
      [
        {
          duration: 100,
          findings: 2,
          msg: "pr_analysis_phase",
          phase: "sentinel",
          prNumber: PR_NUMBER,
          repoId: REPO_ID,
          status: "completed",
        },
      ],
      [
        {
          duration: 200,
          findings: 1,
          msg: "pr_analysis_phase",
          phase: "mapper",
          prNumber: PR_NUMBER,
          repoId: REPO_ID,
          status: "completed",
        },
      ],
    ]);
  });

  it("logs posted comments and per-file posting failures", () => {
    prAnalysisLogger.commentsPosted(REPO_ID, PR_NUMBER, 4);
    prAnalysisLogger.commentPostFailed(REPO_ID, PR_NUMBER, "src/a.ts", "secondary rate limit");

    expect(mocks.info).toHaveBeenCalledWith({
      comments: 4,
      msg: "pr_comments_posted",
      prNumber: PR_NUMBER,
      repoId: REPO_ID,
    });
    expect(mocks.error).toHaveBeenCalledWith({
      error: "secondary rate limit",
      file: "src/a.ts",
      msg: "pr_comment_post_failed",
      prNumber: PR_NUMBER,
      repoId: REPO_ID,
    });
  });

  it("logs the risk score alongside the finding count", () => {
    prAnalysisLogger.findingsScored(REPO_ID, PR_NUMBER, 5, 7);

    expect(mocks.info).toHaveBeenCalledWith({
      msg: "pr_findings_scored",
      prNumber: PR_NUMBER,
      repoId: REPO_ID,
      riskScore: 7,
      totalFindings: 5,
    });
  });

  it("logs a rate-limit warning with the remaining quota", () => {
    prAnalysisLogger.rateLimitWarning(12);

    expect(mocks.warn).toHaveBeenCalledWith({
      msg: "github_rate_limit_warning",
      remaining: 12,
    });
    expect(mocks.info).not.toHaveBeenCalled();
  });

  it("logs config updates with the whole config and the webhook identity", () => {
    prAnalysisLogger.configUpdated(REPO_ID, CONFIG);
    prAnalysisLogger.webhookProcessed("acme", "backend", PR_NUMBER);

    expect(mocks.info).toHaveBeenNthCalledWith(1, {
      config: CONFIG,
      msg: "pr_config_updated",
      repoId: REPO_ID,
    });
    expect(mocks.info).toHaveBeenNthCalledWith(2, {
      msg: "pr_webhook_processed",
      owner: "acme",
      prNumber: PR_NUMBER,
      repo: "backend",
    });
  });
});
