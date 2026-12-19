import type { Octokit } from "@octokit/rest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));

import { CommentFormatter, GitHubCommentPoster } from "./comment-poster";
import type { PRFinding } from "./pr.types";

const SIGNATURE_PATTERN = /<!-- doxynix-signature: ([\da-f]{16}) -->/;

function makeFinding(overrides: Partial<PRFinding> = {}): PRFinding {
  return {
    file: "src/utils.ts",
    line: 12,
    message: "Potential memory leak detected in event listener.",
    score: 8,
    severity: "HIGH",
    suggestion: "element.removeEventListener('click', handler);",
    title: "Memory Leak",
    type: "PERFORMANCE",
    ...overrides,
  };
}

function signatureOf(finding: PRFinding) {
  return SIGNATURE_PATTERN.exec(CommentFormatter.formatFinding(finding, "CONCISE"))?.[1];
}

const DASHBOARD_MARKER = "Doxynix PR Analysis Dashboard";

function makeOctokit() {
  return {
    paginate: vi.fn().mockResolvedValue([]),
    rest: {
      issues: {
        createComment: vi.fn().mockResolvedValue({ data: {} }),
        listComments: vi.fn().mockResolvedValue({ data: [] }),
        updateComment: vi.fn().mockResolvedValue({ data: {} }),
      },
      pulls: {
        createReview: vi.fn().mockResolvedValue({ data: { id: 555 } }),
        listReviewComments: vi.fn(),
        updateReviewComment: vi.fn().mockResolvedValue({ data: {} }),
      },
    },
  };
}

describe("CommentFormatter", () => {
  const baseFinding: PRFinding = makeFinding();

  it("formats finding in CONCISE style", () => {
    const formatted = CommentFormatter.formatFinding(baseFinding, "CONCISE");

    expect(formatted).toContain("**PERFORMANCE** (HIGH, score 8/10)");
    expect(formatted).toContain("Potential memory leak detected");
    expect(formatted).toContain("<!-- doxynix-signature:");
  });

  it("formats full markdown finding with code suggestions", () => {
    const formatted = CommentFormatter.formatFinding(baseFinding, "DETAILED");

    expect(formatted).toContain("## Memory Leak");
    expect(formatted).toContain("**AI Suggested Fix:**");
    expect(formatted).toContain("```suggestion");
    expect(formatted).toContain("element.removeEventListener");
  });

  it("embeds a 16-hex signature that is stable per finding and changes with the line", () => {
    const same = signatureOf(baseFinding);
    const moved = signatureOf(makeFinding({ line: 13 }));

    expect(same).toMatch(/^[\da-f]{16}$/);
    expect(signatureOf(baseFinding)).toBe(same);
    expect(moved).not.toBe(same);
  });

  it("normalises Windows separators before signing, so the same file dedupes", () => {
    expect(signatureOf(makeFinding({ file: "src\\utils.ts" }))).toBe(
      signatureOf(makeFinding({ file: "src/utils.ts" })),
    );
  });

  it("writes prose suggestions as a tip block instead of a code suggestion", () => {
    const formatted = CommentFormatter.formatFinding(
      makeFinding({
        suggestion: "Consider splitting this into multiple files.\nIt is doing too much.",
      }),
      "DETAILED",
    );

    expect(formatted).toContain("> [!TIP]\n> **AI Recommendation:**");
    expect(formatted).toContain(
      "> Consider splitting this into multiple files.\n> It is doing too much.",
    );
    expect(formatted).not.toContain("```suggestion");
  });

  it("omits the suggestion section when the suggestion is blank", () => {
    const formatted = CommentFormatter.formatFinding(
      makeFinding({ suggestion: "   " }),
      "DETAILED",
    );

    expect(formatted).not.toContain("**AI Suggested Fix:**");
    expect(formatted).not.toContain("[!TIP]");
  });

  it("wraps a raw code snippet in a fence but leaves an already-fenced one alone", () => {
    const raw = CommentFormatter.formatFinding(
      makeFinding({ codeSnippet: "const value = 1;" }),
      "DETAILED",
    );
    const fenced = CommentFormatter.formatFinding(
      makeFinding({ codeSnippet: "```ts\nconst value = 1;\n```" }),
      "DETAILED",
    );

    expect(raw).toContain("**Original Code:**\n```\nconst value = 1;\n```");
    expect(fenced).toContain("**Original Code:**\n```ts\nconst value = 1;\n```");
    expect(fenced).not.toContain("````");
  });

  it("correctly identifies plain sentences as non-code tips", () => {
    expect(CommentFormatter.isProbablyNotCode("Consider splitting this into multiple files.")).toBe(
      true,
    );
    expect(
      CommentFormatter.isProbablyNotCode("const total = items.reduce((a, b) => a + b, 0);"),
    ).toBe(false);
  });

  it("renders the finding header, type and score line", () => {
    const formatted = CommentFormatter.formatFinding(baseFinding, "DETAILED");

    expect(formatted).toContain(
      "## Memory Leak\n\n**Type:** PERFORMANCE | **Severity:** HIGH | **Score:** 8/10",
    );
  });

  it("omits both sections when the finding has no suggestion or snippet", () => {
    const formatted = CommentFormatter.formatFinding(
      makeFinding({ codeSnippet: undefined, suggestion: undefined }),
      "DETAILED",
    );

    expect(formatted).not.toContain("**AI Suggested Fix:**");
    expect(formatted).not.toContain("[!TIP]");
    expect(formatted).not.toContain("**Original Code:**");
  });

  it("omits a blank code snippet", () => {
    const formatted = CommentFormatter.formatFinding(
      makeFinding({ codeSnippet: "   " }),
      "DETAILED",
    );

    expect(formatted).not.toContain("**Original Code:**");
  });

  it("leaves an already-fenced snippet alone even after trimming", () => {
    const formatted = CommentFormatter.formatFinding(
      makeFinding({ codeSnippet: "  ```TS\nconst value = 1;\n```  " }),
      "DETAILED",
    );

    expect(formatted).toContain("**Original Code:**\n```TS\nconst value = 1;\n```");
    expect(formatted).not.toContain("````");
  });

  it("classifies edge shapes of the prose detector", () => {
    expect(CommentFormatter.isProbablyNotCode("   ")).toBe(true);
    expect(CommentFormatter.isProbablyNotCode("consider this.")).toBe(false);
    expect(CommentFormatter.isProbablyNotCode("Extract this into a helper.")).toBe(true);
    expect(CommentFormatter.isProbablyNotCode("Return early on null.")).toBe(false);
    expect(CommentFormatter.isProbablyNotCode("Avoid calling foo(); twice.")).toBe(false);
    expect(CommentFormatter.isProbablyNotCode("Use `await` here.")).toBe(false);
  });

  it("sanitizes code fence backticks from suggestion strings", () => {
    const raw = "```typescript\nconst clean = true;\n```";
    expect(CommentFormatter.sanitizeSuggestion(raw)).toBe("const clean = true;");
  });

  it("strips only the outer fence and keeps the code inside", () => {
    expect(CommentFormatter.sanitizeSuggestion("\n```js\nif (x) {\n  return 1;\n}\n```\n")).toBe(
      "if (x) {\n  return 1;\n}",
    );
    expect(CommentFormatter.sanitizeSuggestion("plain text")).toBe("plain text");
  });
});

describe("GitHubCommentPoster.postComments", () => {
  const owner = "acme";
  const repo = "doxynix";
  const prNumber = 42;
  const commitId = "deadbeef";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does nothing, and makes no GitHub call, when there are no findings", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();

    const result = await poster.postComments(
      octokit as unknown as Octokit,
      owner,
      repo,
      prNumber,
      commitId,
      [],
      "DETAILED",
    );

    expect(result).toEqual({ comments: [], postedCount: 0 });
    expect(octokit.paginate).not.toHaveBeenCalled();
    expect(octokit.rest.pulls.createReview).not.toHaveBeenCalled();
  });

  it("posts every finding as a RIGHT-side review comment on the given commit", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();
    const memoryLeak = makeFinding();
    const style = makeFinding({
      file: "src/button.tsx",
      line: 4,
      title: "Missing semicolon",
      type: "STYLE",
    });
    octokit.paginate.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { body: CommentFormatter.formatFinding(memoryLeak, "CONCISE"), id: 1001 },
      { body: CommentFormatter.formatFinding(style, "CONCISE"), id: 1002 },
    ]);

    const result = await poster.postComments(
      octokit as unknown as Octokit,
      owner,
      repo,
      prNumber,
      commitId,
      [memoryLeak, style],
      "CONCISE",
    );

    expect(octokit.paginate).toHaveBeenNthCalledWith(1, octokit.rest.pulls.listReviewComments, {
      owner,
      per_page: 100,
      pull_number: prNumber,
      repo,
    });
    expect(octokit.paginate).toHaveBeenNthCalledWith(2, octokit.rest.pulls.listReviewComments, {
      owner,
      per_page: 100,
      pull_number: prNumber,
      repo,
    });
    expect(octokit.rest.pulls.createReview).toHaveBeenCalledWith({
      comments: [
        {
          body: CommentFormatter.formatFinding(memoryLeak, "CONCISE"),
          line: memoryLeak.line,
          path: memoryLeak.file,
          side: "RIGHT",
        },
        {
          body: CommentFormatter.formatFinding(style, "CONCISE"),
          line: style.line,
          path: style.file,
          side: "RIGHT",
        },
      ],
      commit_id: commitId,
      event: "COMMENT",
      owner,
      pull_number: prNumber,
      repo,
    });
    expect(result).toEqual({
      comments: [
        {
          finding: memoryLeak,
          githubCommentId: 1001,
          signature: signatureOf(memoryLeak),
        },
        {
          finding: style,
          githubCommentId: 1002,
          signature: signatureOf(style),
        },
      ],
      postedCount: 2,
    });
  });

  it("skips a finding already present in the PR review thread and keeps its comment id", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();
    const duplicate = makeFinding();
    const fresh = makeFinding({ line: 40, title: "Retry storm" });

    octokit.paginate
      .mockResolvedValueOnce([
        { body: `Old review\n${CommentFormatter.formatFinding(duplicate, "CONCISE")}`, id: 101 },
        { body: null, id: 102 },
        { body: "Review without a signature", id: 103 },
      ])
      .mockResolvedValueOnce([
        { body: CommentFormatter.formatFinding(duplicate, "CONCISE"), id: 101 },
        { body: CommentFormatter.formatFinding(fresh, "CONCISE"), id: 104 },
      ]);

    const result = await poster.postComments(
      octokit as unknown as Octokit,
      owner,
      repo,
      prNumber,
      commitId,
      [duplicate, fresh],
      "CONCISE",
    );

    expect(octokit.rest.pulls.createReview).toHaveBeenCalledTimes(1);
    expect(octokit.rest.pulls.createReview).toHaveBeenCalledWith(
      expect.objectContaining({
        comments: [
          expect.objectContaining({ body: CommentFormatter.formatFinding(fresh, "CONCISE") }),
        ],
      }),
    );
    expect(result).toEqual({
      comments: [
        { finding: duplicate, githubCommentId: 101, signature: signatureOf(duplicate) },
        { finding: fresh, githubCommentId: 104, signature: signatureOf(fresh) },
      ],
      postedCount: 1,
    });
  });

  it("does not re-post a review when every finding is already signed", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();
    const finding = makeFinding();

    octokit.paginate.mockResolvedValue([
      { body: CommentFormatter.formatFinding(finding, "DETAILED"), id: 201 },
    ]);

    const result = await poster.postComments(
      octokit as unknown as Octokit,
      owner,
      repo,
      prNumber,
      commitId,
      [finding],
      "DETAILED",
    );

    expect(result).toEqual({
      comments: [{ finding, githubCommentId: 201, signature: signatureOf(finding) }],
      postedCount: 0,
    });
    expect(octokit.rest.pulls.createReview).not.toHaveBeenCalled();
    expect(mocks.appLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "pr_comments_skipped_all_duplicated", totalFindings: 1 }),
    );
  });

  it("posts duplicate findings in the input only once", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();
    const finding = makeFinding();

    octokit.paginate
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { body: CommentFormatter.formatFinding(finding, "CONCISE"), id: 301 },
      ]);

    const result = await poster.postComments(
      octokit as unknown as Octokit,
      owner,
      repo,
      prNumber,
      commitId,
      [finding, finding],
      "CONCISE",
    );

    expect(octokit.rest.pulls.createReview).toHaveBeenCalledWith(
      expect.objectContaining({
        comments: [
          expect.objectContaining({ body: CommentFormatter.formatFinding(finding, "CONCISE") }),
        ],
      }),
    );
    expect(result).toEqual({
      comments: [{ finding, githubCommentId: 301, signature: signatureOf(finding) }],
      postedCount: 1,
    });
  });

  it("falls back to null comment ids when the post-create refresh fails", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();
    const finding = makeFinding();
    octokit.paginate.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("refresh timeout"));

    const result = await poster.postComments(
      octokit as unknown as Octokit,
      owner,
      repo,
      prNumber,
      commitId,
      [finding],
      "CONCISE",
    );

    expect(result).toEqual({
      comments: [{ finding, githubCommentId: null, signature: signatureOf(finding) }],
      postedCount: 1,
    });
    expect(mocks.appLogger.warn).toHaveBeenCalledWith({
      error: "refresh timeout",
      msg: "pr_review_comment_ids_refresh_failed",
      prNumber,
    });
  });

  it("swallows review-list failures and reports no posted comments", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();
    octokit.paginate.mockRejectedValue(new Error("secondary rate limit"));

    const result = await poster.postComments(
      octokit as unknown as Octokit,
      owner,
      repo,
      prNumber,
      commitId,
      [makeFinding()],
      "CONCISE",
    );

    expect(result).toEqual({ comments: [], postedCount: 0 });
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        error: "secondary rate limit",
        msg: "pr_review_post_failed_falling_back_to_summary",
      }),
    );
  });

  it("swallows review-creation failures and reports no posted comments", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();
    octokit.rest.pulls.createReview.mockRejectedValue(new Error("422 unprocessable"));

    const result = await poster.postComments(
      octokit as unknown as Octokit,
      owner,
      repo,
      prNumber,
      commitId,
      [makeFinding()],
      "CONCISE",
    );

    expect(result).toEqual({ comments: [], postedCount: 0 });
    expect(mocks.appLogger.error).toHaveBeenCalledTimes(1);
  });
});

describe("GitHubCommentPoster.postMainDashboardComment", () => {
  const owner = "acme";
  const repo = "doxynix";
  const prNumber = 42;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("counts findings by category and renders the gate table with priority actions", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();
    const findings = [
      makeFinding({ type: "SECURITY" }),
      makeFinding({ type: "PERFORMANCE" }),
      makeFinding({ type: "PERFORMANCE" }),
      makeFinding({ type: "PERFORMANCE" }),
      makeFinding({ type: "COMPLEXITY" }),
      makeFinding({ type: "COMPLEXITY" }),
      makeFinding({ type: "STYLE" }),
      makeFinding({ type: "BUG" }),
    ];

    const posted = await poster.postMainDashboardComment(
      octokit as unknown as Octokit,
      owner,
      repo,
      prNumber,
      findings,
    );

    expect(posted).toBe(true);
    expect(octokit.rest.issues.createComment).toHaveBeenCalledTimes(1);

    const body = octokit.rest.issues.createComment.mock.calls[0]?.[0]?.body as string;

    expect(body).toContain(
      "| 🛡️ **Security** | 🔴 **CRITICAL** | `1` | Review 1 flagged security issue(s) immediately |",
    );
    expect(body).toContain(
      "| ⚡ **Performance** | 🟠 **WARNING** | `3` | Review 3 flagged performance issue(s) immediately |",
    );
    expect(body).toContain(
      "| 📐 **Complexity** | 🟡 **REVIEW** | `2` | Review 2 flagged complexity issue(s) immediately |",
    );
    expect(body).toContain(
      "| 🎨 **Style & Bugs** | 🟡 **REVIEW** | `2` | Review 2 flagged style/bug issue(s) immediately |",
    );
    expect(body).toContain(
      `[Open Doxynix Dashboard](https://doxynix.space/dashboard/repo/${owner}/${repo})`,
    );
    expect(body).toContain(
      `[Inspect PR Map](https://doxynix.space/dashboard/repo/${owner}/${repo}/pull/${prNumber})`,
    );
  });

  it("renders every gate as PASSED with no actions when nothing was found", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();

    await poster.postMainDashboardComment(octokit as unknown as Octokit, owner, repo, prNumber, []);

    const body = octokit.rest.issues.createComment.mock.calls[0]?.[0]?.body as string;

    expect(body.match(/🟢 \*\*PASSED\*\*/g)).toHaveLength(4);
    expect(body.match(/No actions required/g)).toHaveLength(4);
  });

  it("updates the existing Doxynix bot dashboard instead of creating a second one", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();

    octokit.rest.issues.listComments.mockResolvedValue({
      data: [
        { body: `# ${DASHBOARD_MARKER}\nold`, id: 99, user: { login: "doxynix-bot", type: "Bot" } },
      ],
    });

    const posted = await poster.postMainDashboardComment(
      octokit as unknown as Octokit,
      owner,
      repo,
      prNumber,
      [makeFinding()],
    );

    expect(posted).toBe(true);
    expect(octokit.rest.issues.updateComment).toHaveBeenCalledWith(
      expect.objectContaining({ comment_id: 99, owner, repo }),
    );
    expect(octokit.rest.issues.createComment).not.toHaveBeenCalled();
  });

  it("ignores lookalike comments that fail bot, login or marker checks", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();

    octokit.rest.issues.listComments.mockResolvedValue({
      data: [
        { body: DASHBOARD_MARKER, id: 1, user: { login: "doxynix-bot", type: "User" } },
        { body: DASHBOARD_MARKER, id: 2, user: { login: "someone", type: "Bot" } },
        { body: "unrelated", id: 3, user: { login: "doxynix-bot", type: "Bot" } },
      ],
    });

    await poster.postMainDashboardComment(octokit as unknown as Octokit, owner, repo, prNumber, [
      makeFinding(),
    ]);

    expect(octokit.rest.issues.updateComment).not.toHaveBeenCalled();
    expect(octokit.rest.issues.createComment).toHaveBeenCalledTimes(1);
  });

  it("skips dashboard comments without an author or body", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();

    octokit.rest.issues.listComments.mockResolvedValue({
      data: [
        { body: null, id: 1, user: null },
        { body: DASHBOARD_MARKER, id: 2, user: null },
      ],
    });

    await poster.postMainDashboardComment(octokit as unknown as Octokit, owner, repo, prNumber, [
      makeFinding(),
    ]);

    expect(octokit.rest.issues.updateComment).not.toHaveBeenCalled();
    expect(octokit.rest.issues.createComment).toHaveBeenCalledTimes(1);
  });

  it("reports false when the dashboard cannot be written", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();
    octokit.rest.issues.createComment.mockRejectedValue(new Error("gh is down"));

    const posted = await poster.postMainDashboardComment(
      octokit as unknown as Octokit,
      owner,
      repo,
      prNumber,
      [makeFinding()],
    );

    expect(posted).toBe(false);
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: "gh is down", msg: "pr_main_dashboard_comment_failed" }),
    );
  });
});

describe("GitHubCommentPoster.updateComment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates the review comment body and reports success", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();

    const updated = await poster.updateComment(
      octokit as unknown as Octokit,
      "acme",
      "doxynix",
      7,
      "fixed",
    );

    expect(updated).toBe(true);
    expect(octokit.rest.pulls.updateReviewComment).toHaveBeenCalledWith({
      body: "fixed",
      comment_id: 7,
      owner: "acme",
      repo: "doxynix",
    });
  });

  it("reports false and logs when the comment update fails", async () => {
    const octokit = makeOctokit();
    const poster = new GitHubCommentPoster();
    octokit.rest.pulls.updateReviewComment.mockRejectedValue(new Error("gone"));

    const updated = await poster.updateComment(
      octokit as unknown as Octokit,
      "acme",
      "doxynix",
      7,
      "fixed",
    );

    expect(updated).toBe(false);
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ commentId: 7, error: "gone", msg: "pr_comment_update_failed" }),
    );
  });
});
