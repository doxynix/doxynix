/**
 * `github-mention-reply.ts` is type-only, so its runtime contract is the payload shape the two
 * webhook producers hand to the agent task. These cases pin that contract at the producers.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  createManyAndReturn: vi.fn(),
  findManyPRAnalyses: vi.fn(),
  findManyRepos: vi.fn(),
  publish: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/db", () => ({
  prisma: {
    pullRequestAnalysis: { findMany: mocks.findManyPRAnalyses },
    pullRequestComment: { createManyAndReturn: mocks.createManyAndReturn },
    repo: { findMany: mocks.findManyRepos },
  },
}));
vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: () => ({ publish: mocks.publish }) },
}));
vi.mock("@/server/utils/request-context", () => ({
  requestContext: { getStore: () => undefined },
}));

import { AppError } from "@/server/core/api-error";
import type {
  IssueCommentCreatedPayload,
  PullRequestReviewCommentPayload,
} from "@/server/core/github/github-webhook.types";

import { handleIssueCommentEvent } from "../modules/webhooks/issue-comment-webhook-handler";
import { handleReviewCommentEvent } from "../modules/webhooks/review-comment-webhook-handler";

const REPO_A = "018f0000-0000-7000-8000-0000000000aa";
const REPO_B = "018f0000-0000-7000-8000-0000000000bb";
const USER_A = "018f0000-0000-7000-8000-0000000000cc";
const USER_B = "018f0000-0000-7000-8000-0000000000dd";
const WORKSPACE_A = "018f0000-0000-7000-8000-0000000000ee";
const WORKSPACE_B = "018f0000-0000-7000-8000-0000000000ff";
const ANALYSIS_A = "018f0000-0000-7000-8000-000000000011";
const ANALYSIS_B = "018f0000-0000-7000-8000-000000000022";
const COMMENT_ID = 991;
const PR_NUMBER = 7;

const CONTRACT_KEYS = [
  "branch",
  "commentBody",
  "commentId",
  "commentType",
  "owner",
  "prNumber",
  "repoId",
  "repoName",
  "userId",
  "userLogin",
  "workspaceId",
];

const repo = (id: string, userId: string, workspaceId: string, defaultBranch = "main") => ({
  createdByUserId: userId,
  defaultBranch,
  id,
  workspaceId,
});

function issuePayload(body = "@doxynix why is this big?"): IssueCommentCreatedPayload {
  return {
    action: "created",
    comment: { body, id: COMMENT_ID, user: { login: "ivan" } },
    issue: { number: PR_NUMBER, title: "Bound the payload" },
    repository: { id: 4242, name: "doxynix", owner: { login: "ivan" } },
    sender: { avatar_url: "https://avatars.ivan", login: "ivan", type: "User" },
  } as unknown as IssueCommentCreatedPayload;
}

function reviewPayload(body = "@doxynix why is this big?"): PullRequestReviewCommentPayload {
  return {
    action: "created",
    comment: { body, id: COMMENT_ID, user: { login: "ivan" } },
    pull_request: { number: PR_NUMBER, title: "Bound the payload" },
    repository: { id: 4242, name: "doxynix", owner: { login: "ivan" } },
    sender: { avatar_url: "https://avatars.ivan", login: "ivan", type: "User" },
  } as unknown as PullRequestReviewCommentPayload;
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.publish.mockResolvedValue(undefined);
  mocks.findManyRepos.mockResolvedValue([repo(REPO_A, USER_A, WORKSPACE_A)]);
  mocks.findManyPRAnalyses.mockResolvedValue([{ id: ANALYSIS_A, repoId: REPO_A }]);
  mocks.createManyAndReturn.mockResolvedValue([{ analysisId: ANALYSIS_A, id: "c1" }]);
});

describe("review comment producer", () => {
  it("ignores the bot's own comment", async () => {
    const payload = { ...reviewPayload(), sender: { login: "doxynix[bot]", type: "Bot" } };

    await expect(
      handleReviewCommentEvent(payload as PullRequestReviewCommentPayload),
    ).resolves.toStrictEqual([]);
    expect(mocks.findManyRepos).not.toHaveBeenCalled();
  });

  it("ignores an edited comment", async () => {
    const payload = { ...reviewPayload(), action: "edited" };

    await expect(
      handleReviewCommentEvent(payload as PullRequestReviewCommentPayload),
    ).resolves.toStrictEqual([]);
    expect(mocks.findManyRepos).not.toHaveBeenCalled();
  });

  it("ignores a comment without a bot mention", async () => {
    await expect(
      handleReviewCommentEvent(reviewPayload("nice catch, thanks")),
    ).resolves.toStrictEqual([]);
    expect(mocks.findManyRepos).not.toHaveBeenCalled();
  });

  it("ignores an empty comment body", async () => {
    await expect(handleReviewCommentEvent(reviewPayload(""))).resolves.toStrictEqual([]);
  });

  it("emits one reply per mirroring repository with the thread's own branch and owner", async () => {
    mocks.findManyRepos.mockResolvedValue([
      repo(REPO_A, USER_A, WORKSPACE_A, "main"),
      repo(REPO_B, USER_B, WORKSPACE_B, "release"),
    ]);

    const replies = await handleReviewCommentEvent(reviewPayload());

    expect(replies).toStrictEqual([
      {
        branch: "main",
        commentBody: "@doxynix why is this big?",
        commentId: COMMENT_ID,
        commentType: "review",
        owner: "ivan",
        prNumber: PR_NUMBER,
        repoId: REPO_A,
        repoName: "doxynix",
        userId: USER_A,
        userLogin: "ivan",
        workspaceId: WORKSPACE_A,
      },
      {
        branch: "release",
        commentBody: "@doxynix why is this big?",
        commentId: COMMENT_ID,
        commentType: "review",
        owner: "ivan",
        prNumber: PR_NUMBER,
        repoId: REPO_B,
        repoName: "doxynix",
        userId: USER_B,
        userLogin: "ivan",
        workspaceId: WORKSPACE_B,
      },
    ]);
  });

  it("carries every field the agent task consumes and nothing else", async () => {
    const [reply] = await handleReviewCommentEvent(reviewPayload("@doxynix and @doxynix again"));

    expect(Object.keys(reply ?? {}).sort()).toStrictEqual(CONTRACT_KEYS);
    expect(reply?.commentBody).toBe("@doxynix and @doxynix again");
  });

  it("looks the repository up by its GitHub id", async () => {
    await handleReviewCommentEvent(reviewPayload());

    expect(mocks.findManyRepos).toHaveBeenCalledWith({
      select: { createdByUserId: true, defaultBranch: true, id: true, workspaceId: true },
      where: { githubId: 4242 },
    });
  });
});

describe("issue comment producer", () => {
  it("ignores the bot's own comment", async () => {
    const payload = { ...issuePayload(), sender: { login: "doxynix[bot]", type: "Bot" } };

    await expect(
      handleIssueCommentEvent(payload as IssueCommentCreatedPayload),
    ).resolves.toBeNull();
    expect(mocks.findManyRepos).not.toHaveBeenCalled();
  });

  it("does not resolve a mention on a repository we do not mirror", async () => {
    mocks.findManyRepos.mockResolvedValue([]);

    await expect(handleIssueCommentEvent(issuePayload())).resolves.toBeNull();
    expect(mocks.findManyPRAnalyses).not.toHaveBeenCalled();
  });

  it("does not resolve a mention on a PR without an analysis row", async () => {
    mocks.findManyPRAnalyses.mockResolvedValue([]);

    await expect(handleIssueCommentEvent(issuePayload())).resolves.toBeNull();
    expect(mocks.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("returns a reply resolved to the repository that mirrors the PR", async () => {
    const reply = await handleIssueCommentEvent(issuePayload());

    expect(reply).toStrictEqual({
      branch: "main",
      commentBody: "@doxynix why is this big?",
      commentId: COMMENT_ID,
      commentType: "issue",
      owner: "ivan",
      prNumber: PR_NUMBER,
      repoId: REPO_A,
      repoName: "doxynix",
      userId: USER_A,
      userLogin: "ivan",
      workspaceId: WORKSPACE_A,
    });
  });

  it("mirrors the comment but replies to nothing when the bot is not mentioned", async () => {
    const reply = await handleIssueCommentEvent(issuePayload("please take a look"));

    expect(reply).toBeNull();
    expect(mocks.createManyAndReturn).toHaveBeenCalledTimes(1);
  });

  it("returns a single reply for a repository mirrored by several analyses", async () => {
    mocks.findManyPRAnalyses.mockResolvedValue([
      { id: ANALYSIS_A, repoId: REPO_A },
      { id: ANALYSIS_B, repoId: REPO_A },
    ]);
    mocks.createManyAndReturn.mockResolvedValue([
      { analysisId: ANALYSIS_A, id: "c1" },
      { analysisId: ANALYSIS_B, id: "c2" },
    ]);

    const reply = await handleIssueCommentEvent(issuePayload());

    expect(reply).toMatchObject({
      commentId: COMMENT_ID,
      commentType: "issue",
      repoId: REPO_A,
    });
    expect(mocks.publish).toHaveBeenCalledTimes(2);
  });

  it("drops a duplicate delivery instead of answering twice", async () => {
    mocks.createManyAndReturn.mockRejectedValue(
      new AppError({ code: "CONFLICT", publicMessage: "already mirrored" }),
    );

    await expect(handleIssueCommentEvent(issuePayload())).resolves.toBeNull();

    expect(mocks.appLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "Skipping GitHub comment sync: already mirrored by an earlier delivery",
      }),
    );
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("rethrows a mirroring failure that is not a duplicate", async () => {
    mocks.createManyAndReturn.mockRejectedValue(new Error("connection reset"));

    await expect(handleIssueCommentEvent(issuePayload())).rejects.toThrow("connection reset");
  });
});
