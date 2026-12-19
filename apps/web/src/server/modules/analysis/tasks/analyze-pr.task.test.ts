import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  addComments: vi.fn(),
  analyzeCompleted: vi.fn(),
  analyzeFailed: vi.fn(),
  analyzePRDiff: vi.fn(),
  analyzeStarted: vi.fn(),
  commentsPosted: vi.fn(),
  createCommitStatus: vi.fn(),
  findAnalysis: vi.fn(),
  findRepo: vi.fn(),
  formatFinding: vi.fn(),
  getClientContext: vi.fn(),
  getConfig: vi.fn(),
  getContent: vi.fn(),
  logInfo: vi.fn(),
  logWarn: vi.fn(),
  paginate: vi.fn(),
  postComments: vi.fn(),
  postDashboard: vi.fn(),
  pullsGet: vi.fn(),
  pullsUpdate: vi.fn(),
  storeChangedFilesSnapshot: vi.fn(),
  trackServerEvent: vi.fn(),
  updatePRAnalysisStatus: vi.fn(),
  withTransaction: vi.fn(),
}));

const octokit = {
  paginate: mocks.paginate,
  rest: {
    pulls: { get: mocks.pullsGet, listFiles: vi.fn(), update: mocks.pullsUpdate },
    repos: { createCommitStatus: mocks.createCommitStatus, getContent: mocks.getContent },
  },
};

vi.mock("@trigger.dev/sdk", () => ({
  task: (config: unknown) => config,
}));

vi.mock("@/server/utils/task-config", () => ({
  TASK_CONFIGS: { analyzePr: {} },
}));

vi.mock("@/server/core/db", () => ({
  prisma: {
    analysis: { findFirst: mocks.findAnalysis },
    repo: { findFirst: mocks.findRepo },
  },
  withTransaction: mocks.withTransaction,
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: mocks.logInfo, warn: mocks.logWarn },
}));

vi.mock("@/server/utils/task-logger", () => ({
  taskLogger: { error: vi.fn(), log: vi.fn() },
}));

vi.mock("@/server/core/posthog-events", () => ({ trackServerEvent: mocks.trackServerEvent }));

vi.mock("@/server/core/github/github-client", () => ({
  getClientContext: mocks.getClientContext,
}));

vi.mock("../analysis.repository", () => ({
  analysisRepo: {
    addComments: mocks.addComments,
    storeChangedFilesSnapshot: mocks.storeChangedFilesSnapshot,
    updatePRAnalysisStatus: mocks.updatePRAnalysisStatus,
  },
}));

vi.mock("../logic/comment-poster", () => ({
  CommentFormatter: { formatFinding: mocks.formatFinding },
  gitHubCommentPoster: {
    postComments: mocks.postComments,
    postMainDashboardComment: mocks.postDashboard,
  },
}));

vi.mock("../logic/differential-analyzer", () => ({
  DifferentialAnalyzer: class {
    analyzePRDiff(...args: unknown[]) {
      return mocks.analyzePRDiff(...args);
    }
  },
}));

vi.mock("../logic/pr-config", () => ({
  PRConfigService: { getConfig: mocks.getConfig },
}));

vi.mock("./pr-analysis-logger", () => ({
  prAnalysisLogger: {
    analyzeCompleted: mocks.analyzeCompleted,
    analyzeFailed: mocks.analyzeFailed,
    analyzeStarted: mocks.analyzeStarted,
    commentsPosted: mocks.commentsPosted,
  },
}));

import { analyzePrTask } from "./analyze-pr.task";

const USER_ID = "user-1";
const PR_ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";
const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

const PAYLOAD = {
  baseSha: "base",
  headSha: "head",
  owner: "acme",
  prAnalysisId: PR_ANALYSIS_ID,
  prNumber: 42,
  repoId: REPO_ID,
  repoName: "backend",
  workspaceId: WORKSPACE_ID,
};

const CONFIG = {
  ciSkip: false,
  commentStyle: "DETAILED" as const,
  enabled: true,
  excludePatterns: ["**/ignored.ts"],
  focusAreas: [],
  tokenBudget: 30_000,
};

const FINDING = {
  codeSnippet: undefined,
  file: "src/a.ts",
  line: 1,
  message: "Unsanitized input reaches the sink.",
  score: 7,
  severity: "HIGH" as const,
  suggestion: "Sanitize before use.",
  title: "SQL injection",
  type: "SECURITY" as const,
};

const PATCH = "@@ -0,0 +1,2 @@\n+line1\n+line2";

const githubFile = (filename: string, overrides: Record<string, unknown> = {}) => ({
  additions: 1,
  deletions: 1,
  filename,
  patch: PATCH,
  previous_filename: undefined,
  status: "modified",
  ...overrides,
});

const FILE_CONTENT = "export const a = 1;\n";

const fileResponse = (content = FILE_CONTENT, overrides: Record<string, unknown> = {}) => ({
  data: {
    content: Buffer.from(content).toString("base64"),
    encoding: "base64",
    size: Buffer.byteLength(content),
    type: "file",
    ...overrides,
  },
});

const analysisResult = (overrides: Record<string, unknown> = {}) => ({
  analyzedLines: 20,
  changedFiles: 1,
  findings: [FINDING],
  riskScore: 7,
  summary: "One security issue found.",
  totalDuration: 10,
  ...overrides,
});

const TASK = analyzePrTask as unknown as { run: (payload: typeof PAYLOAD) => Promise<unknown> };

describe("analyze-pr task", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findRepo.mockResolvedValue({ createdByUserId: USER_ID, id: REPO_ID });
    mocks.getClientContext.mockResolvedValue({ octokit });
    mocks.createCommitStatus.mockResolvedValue({});
    mocks.findAnalysis.mockResolvedValue(null);
    mocks.getConfig.mockResolvedValue(CONFIG);
    mocks.paginate.mockResolvedValue([githubFile("src/a.ts")]);
    mocks.getContent.mockResolvedValue(fileResponse());
    mocks.analyzePRDiff.mockResolvedValue(analysisResult());
    mocks.storeChangedFilesSnapshot.mockResolvedValue(undefined);
    mocks.updatePRAnalysisStatus.mockResolvedValue(undefined);
    mocks.withTransaction.mockImplementation(
      async (db: unknown, fn: (tx: unknown) => Promise<unknown>) => fn(db),
    );
    mocks.postDashboard.mockResolvedValue(undefined);
    mocks.postComments.mockResolvedValue({
      comments: [{ finding: FINDING, githubCommentId: null, signature: "sig-1" }],
      postedCount: 1,
    });
    mocks.pullsGet.mockResolvedValue({ data: { body: "Existing body" } });
    mocks.pullsUpdate.mockResolvedValue({});
    mocks.formatFinding.mockReturnValue("formatted finding");
    mocks.addComments.mockResolvedValue(undefined);
  });

  describe("analytics", () => {
    it("emits the failure event without the error text, owner or repo name", async () => {
      mocks.findRepo.mockResolvedValue(null);

      await expect(TASK.run(PAYLOAD)).rejects.toThrow(`Repo with ID ${REPO_ID} not found`);

      expect(mocks.trackServerEvent).toHaveBeenCalledTimes(1);

      const [event, props, distinctId] = mocks.trackServerEvent.mock.calls[0] as [
        string,
        Record<string, unknown>,
        string | undefined,
      ];
      expect(event).toBe("pr_analysis_failed");
      expect(props).toMatchObject({ pr_analysis_id: PR_ANALYSIS_ID, repo_id: REPO_ID });
      expect(props.duration_ms).toBeTypeOf("number");
      expect(Object.keys(props).sort()).toEqual([
        "duration_ms",
        "is_unexpected",
        "pr_analysis_id",
        "pr_number",
        "repo_id",
        "source",
      ]);
      expect(JSON.stringify(props)).not.toMatch(
        /errorMessage|stack|tempClonePath|currentSha|owner|repoName|filePath/u,
      );
      expect(distinctId).toBeUndefined();
    });

    it("fails the PR analysis row without touching GitHub when the repo is missing", async () => {
      // breaks when: an inaccessible repo leaves the PR check spinning forever.
      mocks.findRepo.mockResolvedValue(null);

      await expect(TASK.run(PAYLOAD)).rejects.toThrow(`Repo with ID ${REPO_ID} not found`);

      expect(mocks.findRepo).toHaveBeenCalledWith({
        select: { createdByUserId: true, id: true },
        where: { id: REPO_ID, workspaceId: WORKSPACE_ID },
      });
      expect(mocks.getClientContext).not.toHaveBeenCalled();
      expect(mocks.createCommitStatus).not.toHaveBeenCalled();
      expect(mocks.updatePRAnalysisStatus).toHaveBeenCalledWith(
        expect.anything(),
        PR_ANALYSIS_ID,
        "FAILED",
        { error: `Repo with ID ${REPO_ID} not found` },
      );
      expect(mocks.analyzeFailed).toHaveBeenCalledWith(
        REPO_ID,
        42,
        `Repo with ID ${REPO_ID} not found`,
      );
    });
  });

  describe("status lifecycle", () => {
    it("moves ANALYZING to COMPLETED and stores the validated findings and risk score", async () => {
      const result = await TASK.run(PAYLOAD);

      expect(mocks.updatePRAnalysisStatus.mock.calls).toEqual([
        [expect.anything(), PR_ANALYSIS_ID, "ANALYZING"],
        [
          expect.anything(),
          PR_ANALYSIS_ID,
          "COMPLETED",
          {
            findingsJson: [
              {
                file: "src/a.ts",
                line: 1,
                message: FINDING.message,
                score: 7,
                title: "SQL injection",
                type: "SECURITY",
              },
            ],
            riskScore: 7,
          },
        ],
      ]);
      expect(result).toEqual({
        analysisId: PR_ANALYSIS_ID,
        duration: expect.any(Number),
        findings: 1,
        riskScore: 7,
        success: true,
      });
    });

    it("reports pending then success on the GitHub commit check", async () => {
      // breaks when: the commit check is left pending and the PR never turns green.
      await TASK.run(PAYLOAD);

      expect(mocks.createCommitStatus.mock.calls).toEqual([
        [
          {
            context: "Doxynix / PR Analysis",
            description: "Doxynix is analyzing your changes...",
            owner: "acme",
            repo: "backend",
            sha: "head",
            state: "pending",
            target_url: "https://doxynix.space/dashboard/repo/acme/backend/pull/42",
          },
        ],
        [
          {
            context: "Doxynix / PR Analysis",
            description: "Doxynix Analysis completed. 1 findings identified.",
            owner: "acme",
            repo: "backend",
            sha: "head",
            state: "success",
            target_url: "https://doxynix.space/dashboard/repo/acme/backend/pull/42",
          },
        ],
      ]);
    });

    it("emits the completed event with the validated counts and returns the summary", async () => {
      await TASK.run(PAYLOAD);

      const [event, props, distinctId] = mocks.trackServerEvent.mock.calls.at(-1) as [
        string,
        Record<string, unknown>,
        string,
      ];
      expect(event).toBe("pr_analysis_completed");
      expect(props).toEqual({
        analyzed_lines: 20,
        changed_files: 1,
        duration_ms: expect.any(Number),
        findings_count: 1,
        findings_validated: true,
        pr_analysis_id: PR_ANALYSIS_ID,
        pr_number: 42,
        repo_id: REPO_ID,
        risk_score: 7,
      });
      expect(distinctId).toBe(USER_ID);
      expect(mocks.analyzeStarted).toHaveBeenCalledWith(REPO_ID, 42, 30_000);
      expect(mocks.analyzeCompleted).toHaveBeenCalledWith(REPO_ID, 42, expect.any(Number), 1);
    });

    it("still records the analysis when the findings fail schema validation", async () => {
      // breaks when: unvalidated findings are dropped instead of persisted as a fallback.
      mocks.getConfig.mockResolvedValue({ ...CONFIG, commentStyle: "OFF" });
      mocks.analyzePRDiff.mockResolvedValue(
        analysisResult({ findings: [{ ...FINDING, type: "" }], summary: "" }),
      );

      await TASK.run(PAYLOAD);

      expect(mocks.logWarn).toHaveBeenCalledWith(
        expect.objectContaining({
          analysisId: PR_ANALYSIS_ID,
          msg: "pr_findings_validation_failed",
        }),
      );
      const completion = mocks.updatePRAnalysisStatus.mock.calls.at(-1) as unknown[];
      expect(completion[2]).toBe("COMPLETED");
      expect(completion[3]).toMatchObject({ findingsJson: [{ type: "" }] });

      const [, props] = mocks.trackServerEvent.mock.calls.at(-1) as [
        string,
        Record<string, unknown>,
      ];
      expect(props).toMatchObject({ findings_validated: false });
    });
  });

  describe("diff scope", () => {
    it("reads the last completed analysis and forwards the changed-file snapshot", async () => {
      mocks.paginate.mockResolvedValue([
        githubFile("src/a.ts"),
        githubFile("src/renamed.ts", { previous_filename: "src/old.ts", status: "renamed" }),
        githubFile("src/gone.ts", { status: "removed" }),
      ]);

      await TASK.run(PAYLOAD);

      expect(mocks.findAnalysis).toHaveBeenCalledWith({
        orderBy: { createdAt: "desc" },
        select: { resultJson: true },
        where: { repoId: REPO_ID, status: "DONE" },
      });
      expect(mocks.storeChangedFilesSnapshot).toHaveBeenCalledWith(
        expect.anything(),
        PR_ANALYSIS_ID,
        [
          {
            additions: 1,
            deletions: 1,
            filePath: "src/a.ts",
            previousFilePath: null,
            status: "modified",
          },
          {
            additions: 1,
            deletions: 1,
            filePath: "src/renamed.ts",
            previousFilePath: "src/old.ts",
            status: "renamed",
          },
          {
            additions: 1,
            deletions: 1,
            filePath: "src/gone.ts",
            previousFilePath: null,
            status: "removed",
          },
        ],
      );
      expect(mocks.analyzePRDiff).toHaveBeenCalledWith(
        expect.objectContaining({
          baseSha: "base",
          headSha: "head",
          owner: "acme",
          prNumber: 42,
          repoName: "backend",
        }),
        "{}",
        { branch: "head", repoId: REPO_ID, userId: USER_ID, workspaceId: WORKSPACE_ID },
        expect.any(Map),
      );
    });

    it("fetches content only for small, non-excluded, non-removed files", async () => {
      // breaks when: a giant/removed/excluded file enters the AI context or costs a GitHub call.
      mocks.paginate.mockResolvedValue([
        githubFile("src/a.ts"),
        githubFile("src/gone.ts", { status: "removed" }),
        githubFile("src/no-patch.ts", { patch: undefined }),
        githubFile("src/big.ts", { additions: 900, deletions: 200 }),
        githubFile("ignored.ts"),
      ]);

      await TASK.run(PAYLOAD);

      expect(mocks.getContent).toHaveBeenCalledTimes(1);
      expect(mocks.getContent).toHaveBeenCalledWith({
        owner: "acme",
        path: "src/a.ts",
        ref: "head",
        repo: "backend",
      });

      const diffCall = mocks.analyzePRDiff.mock.calls[0] as unknown[];
      const fileContents = diffCall[3] as Map<string, string>;
      expect([...fileContents.keys()]).toEqual(["src/a.ts"]);
      expect(fileContents.get("src/a.ts")).toBe(FILE_CONTENT);
    });

    it("skips GitHub responses that are not plain base64 files", async () => {
      mocks.paginate.mockResolvedValue([
        githubFile("src/array.ts"),
        githubFile("src/dir.ts"),
        githubFile("src/binary.ts"),
        githubFile("src/huge.ts"),
      ]);
      mocks.getContent
        .mockResolvedValueOnce({ data: [] })
        .mockResolvedValueOnce(fileResponse(FILE_CONTENT, { type: "dir" }))
        .mockResolvedValueOnce(fileResponse(FILE_CONTENT, { encoding: "none" }))
        .mockResolvedValueOnce(fileResponse(FILE_CONTENT, { size: 1_000_001 }));

      await TASK.run(PAYLOAD);

      const diffCall = mocks.analyzePRDiff.mock.calls[0] as unknown[];
      const fileContents = diffCall[3] as Map<string, string>;
      expect(fileContents.size).toBe(0);
    });

    it("stops fetching after 100 files and reports the cap", async () => {
      // breaks when: an enormous PR blows the token budget instead of being capped.
      mocks.paginate.mockResolvedValue(
        Array.from({ length: 101 }, (_, index) => githubFile(`src/file-${index}.ts`)),
      );

      await TASK.run(PAYLOAD);

      expect(mocks.getContent).toHaveBeenCalledTimes(100);
      expect(mocks.logInfo).toHaveBeenCalledWith({
        bytes: 100 * Buffer.byteLength(FILE_CONTENT),
        files: 100,
        msg: "pr_file_contents_capped",
        prNumber: 42,
      });
    });

    it("continues when one file cannot be fetched", async () => {
      mocks.paginate.mockResolvedValue([githubFile("src/a.ts"), githubFile("src/b.ts")]);
      mocks.getContent
        .mockRejectedValueOnce(new Error("404"))
        .mockResolvedValueOnce(fileResponse("b", { size: 1 }));

      await TASK.run(PAYLOAD);

      expect(mocks.logWarn).toHaveBeenCalledWith({
        error: "404",
        msg: "pr_file_content_fetch_failed",
        path: "src/a.ts",
      });
      const diffCall = mocks.analyzePRDiff.mock.calls[0] as unknown[];
      const fileContents = diffCall[3] as Map<string, string>;
      expect([...fileContents.keys()]).toEqual(["src/b.ts"]);
    });
  });

  describe("comments", () => {
    it("posts inline comments and persists their bodies for the dashboard", async () => {
      await TASK.run(PAYLOAD);

      expect(mocks.postComments).toHaveBeenCalledWith(
        octokit,
        "acme",
        "backend",
        42,
        "head",
        [FINDING],
        "DETAILED",
      );
      expect(mocks.formatFinding).toHaveBeenCalledWith(FINDING, "DETAILED");
      expect(mocks.withTransaction).toHaveBeenCalledWith(expect.anything(), expect.any(Function));
      expect(mocks.addComments).toHaveBeenCalledWith(expect.anything(), PR_ANALYSIS_ID, [
        {
          body: "formatted finding",
          filePath: "src/a.ts",
          findingType: "SECURITY",
          githubCommentId: null,
          line: 1,
          riskLevel: 7,
          signature: "sig-1",
        },
      ]);
      expect(mocks.commentsPosted).toHaveBeenCalledWith(REPO_ID, 42, 1);
    });

    it("persists already-existing comments and completes in the same transaction", async () => {
      mocks.postComments.mockResolvedValue({
        comments: [{ finding: FINDING, githubCommentId: 9001, signature: "sig-existing" }],
        postedCount: 0,
      });

      await TASK.run(PAYLOAD);

      expect(mocks.commentsPosted).toHaveBeenCalledWith(REPO_ID, 42, 0);
      expect(mocks.withTransaction).toHaveBeenCalledTimes(1);
      expect(mocks.addComments).toHaveBeenCalledWith(expect.anything(), PR_ANALYSIS_ID, [
        {
          body: "formatted finding",
          filePath: "src/a.ts",
          findingType: "SECURITY",
          githubCommentId: 9001,
          line: 1,
          riskLevel: 7,
          signature: "sig-existing",
        },
      ]);
      expect(mocks.updatePRAnalysisStatus.mock.calls).toEqual([
        [expect.anything(), PR_ANALYSIS_ID, "ANALYZING"],
        [
          expect.anything(),
          PR_ANALYSIS_ID,
          "COMPLETED",
          {
            findingsJson: [
              {
                file: "src/a.ts",
                line: 1,
                message: FINDING.message,
                score: 7,
                title: "SQL injection",
                type: "SECURITY",
              },
            ],
            riskScore: 7,
          },
        ],
      ]);
    });

    it("marks FAILED and rethrows when persisting comments fails", async () => {
      mocks.addComments.mockRejectedValue(new Error("db down"));

      await expect(TASK.run(PAYLOAD)).rejects.toThrow("db down");

      expect(mocks.withTransaction).toHaveBeenCalledTimes(1);
      expect(
        mocks.updatePRAnalysisStatus.mock.calls.filter((call) => call[2] === "COMPLETED"),
      ).toEqual([]);
      expect(mocks.updatePRAnalysisStatus).toHaveBeenLastCalledWith(
        expect.anything(),
        PR_ANALYSIS_ID,
        "FAILED",
        { error: "db down" },
      );
    });

    it("falls back to the non-transactional completion path when GitHub sync fails", async () => {
      mocks.postComments.mockResolvedValue({ comments: [], postedCount: 0 });

      await TASK.run(PAYLOAD);

      expect(mocks.withTransaction).not.toHaveBeenCalled();
      expect(mocks.addComments).not.toHaveBeenCalled();
      expect(mocks.commentsPosted).toHaveBeenCalledWith(REPO_ID, 42, 0);
      expect(mocks.updatePRAnalysisStatus).toHaveBeenLastCalledWith(
        expect.anything(),
        PR_ANALYSIS_ID,
        "COMPLETED",
        expect.anything(),
      );
    });

    it("does not call GitHub when comment style is OFF", async () => {
      // breaks when: the user opts out and the bot still comments on the PR.
      mocks.getConfig.mockResolvedValue({ ...CONFIG, commentStyle: "OFF" });

      await TASK.run(PAYLOAD);

      expect(mocks.postComments).not.toHaveBeenCalled();
      expect(mocks.addComments).not.toHaveBeenCalled();
      expect(mocks.withTransaction).not.toHaveBeenCalled();
      expect(mocks.updatePRAnalysisStatus).toHaveBeenLastCalledWith(
        expect.anything(),
        PR_ANALYSIS_ID,
        "COMPLETED",
        expect.anything(),
      );
    });

    it("stores a pass finding when the analysis found nothing", async () => {
      // breaks when: a clean PR persists an empty findings array and the UI renders no verdict.
      mocks.analyzePRDiff.mockResolvedValue(
        analysisResult({ findings: [], riskScore: 0, summary: "" }),
      );
      mocks.postComments.mockResolvedValue({ comments: [], postedCount: 0 });

      await TASK.run(PAYLOAD);

      const completionCall = mocks.updatePRAnalysisStatus.mock.calls.at(-1) as unknown[];
      const data = completionCall[3] as {
        findingsJson: Array<Record<string, unknown>>;
        riskScore: number;
      };
      expect(data.riskScore).toBe(0);
      expect(data.findingsJson).toHaveLength(1);
      expect(data.findingsJson[0]).toMatchObject({
        file: "src/a.ts",
        line: 1,
        score: 0,
        title: "Analysis Completed",
        type: "STYLE",
      });
      expect(mocks.addComments).not.toHaveBeenCalled();
    });
  });

  describe("PR description", () => {
    it("merges the AI summary into the existing PR body", async () => {
      await TASK.run(PAYLOAD);

      expect(mocks.postDashboard).toHaveBeenCalledWith(octokit, "acme", "backend", 42, [FINDING]);
      expect(mocks.pullsGet).toHaveBeenCalledWith({
        owner: "acme",
        pull_number: 42,
        repo: "backend",
      });
      const [update] = mocks.pullsUpdate.mock.calls[0] as [{ body: string }];
      expect(update.body).toContain("Existing body");
      expect(update.body).toContain("One security issue found.");
    });

    it("does not touch the PR body when the analysis produced no summary", async () => {
      mocks.analyzePRDiff.mockResolvedValue(analysisResult({ summary: "   " }));

      await TASK.run(PAYLOAD);

      expect(mocks.postDashboard).not.toHaveBeenCalled();
      expect(mocks.pullsUpdate).not.toHaveBeenCalled();
    });

    it("completes the analysis even when the summary update fails", async () => {
      // breaks when: a GitHub hiccup after the review throws away a finished analysis.
      mocks.postDashboard.mockRejectedValue(new Error("403"));

      await expect(TASK.run(PAYLOAD)).resolves.toMatchObject({ success: true });

      expect(mocks.logWarn).toHaveBeenCalledWith({
        error: expect.any(Error),
        msg: "Failed to update GitHub PR description",
      });
      expect(mocks.pullsUpdate).not.toHaveBeenCalled();
      expect(mocks.updatePRAnalysisStatus).toHaveBeenLastCalledWith(
        expect.anything(),
        PR_ANALYSIS_ID,
        "COMPLETED",
        expect.anything(),
      );
    });
  });

  describe("failure path", () => {
    it("reports a failed commit check and persists the error", async () => {
      // breaks when: an analysis crash leaves the check pending and the failure unexplained.
      mocks.analyzePRDiff.mockRejectedValue(new Error("model boom"));

      await expect(TASK.run(PAYLOAD)).rejects.toThrow("model boom");

      expect(mocks.createCommitStatus).toHaveBeenLastCalledWith(
        expect.objectContaining({
          description: "Doxynix Analysis failed: model boom",
          state: "failure",
        }),
      );
      expect(mocks.updatePRAnalysisStatus).toHaveBeenLastCalledWith(
        expect.anything(),
        PR_ANALYSIS_ID,
        "FAILED",
        { error: "model boom" },
      );
      expect(mocks.analyzeFailed).toHaveBeenCalledWith(REPO_ID, 42, "model boom");

      const [, props] = mocks.trackServerEvent.mock.calls.at(-1) as [
        string,
        Record<string, unknown>,
      ];
      expect(props).toMatchObject({
        is_unexpected: false,
        pr_analysis_id: PR_ANALYSIS_ID,
        source: "task_attempt",
      });
    });

    it("keeps analyzing when the pending commit check cannot be posted", async () => {
      // breaks when: a missing Checks permission makes the whole PR analysis fail.
      mocks.createCommitStatus.mockRejectedValue(new Error("403"));

      await expect(TASK.run(PAYLOAD)).resolves.toMatchObject({ success: true });

      expect(mocks.logWarn).toHaveBeenCalledWith({
        error: expect.any(Error),
        msg: "Failed to update GitHub commit status",
      });
      expect(mocks.updatePRAnalysisStatus).toHaveBeenLastCalledWith(
        expect.anything(),
        PR_ANALYSIS_ID,
        "COMPLETED",
        expect.anything(),
      );
    });
  });
});
