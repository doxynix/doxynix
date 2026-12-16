import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  createManyAndReturn: vi.fn(),
  findManyPRAnalyses: vi.fn(),
  findManyRepos: vi.fn(),
  getStore: vi.fn((): unknown => ({})),
  publish: vi.fn().mockResolvedValue(undefined),
  revalidateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidateTag: mocks.revalidateTag }));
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
  requestContext: { getStore: mocks.getStore },
}));

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import { AppError } from "@/server/core/api-error";
import type { IssueCommentCreatedPayload } from "@/server/core/github/github-webhook.types";

import { handleIssueCommentEvent } from "./issue-comment-webhook-handler";

const ANALYSIS_ID = "018f0000-0000-7000-8000-0000000000aa";
const OTHER_ANALYSIS_ID = "018f0000-0000-7000-8000-0000000000ab";
const REPO_ID = "018f0000-0000-7000-8000-0000000000cc";
const UNKNOWN_ANALYSIS_ID = "018f0000-0000-7000-8000-0000000000ff";

function makePayload(body = "please take a look"): IssueCommentCreatedPayload {
  return {
    action: "created",
    comment: { body, id: 991, user: { login: "ivan" } },
    issue: { number: 7, title: "Bound the payload" },
    repository: {
      id: 4242,
      name: "doxynix",
      owner: { login: "ivan" },
    },
    sender: { avatar_url: "https://avatars.ivan", login: "ivan", type: "User" },
  } as unknown as IssueCommentCreatedPayload;
}

function stubDb(
  analyses: Array<{ id: string; repoId: string }>,
  inserted: Array<{ analysisId: string; id: string }>,
) {
  mocks.findManyRepos.mockResolvedValue([
    {
      createdByUserId: "018f0000-0000-7000-8000-0000000000dd",
      defaultBranch: "main",
      id: REPO_ID,
      workspaceId: "018f0000-0000-7000-8000-0000000000ee",
    },
  ]);
  mocks.findManyPRAnalyses.mockResolvedValue(analyses);
  mocks.createManyAndReturn.mockResolvedValue(inserted);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getStore.mockReturnValue({});
  mocks.publish.mockResolvedValue(undefined);
});

describe("handleIssueCommentEvent", () => {
  it("selects only the columns the mirror and the mention reply read", async () => {
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);

    await handleIssueCommentEvent(makePayload());

    expect(mocks.findManyRepos).toHaveBeenCalledWith({
      select: {
        createdByUserId: true,
        defaultBranch: true,
        id: true,
        workspaceId: true,
      },
      where: { githubId: 4242 },
    });
  });

  it("revalidates the analysis tag of the page the comment was mirrored into", async () => {
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);

    const mention = await handleIssueCommentEvent(makePayload());

    expect(mocks.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(mocks.revalidateTag).toHaveBeenCalledTimes(1);
    expect(mocks.revalidateTag).toHaveBeenCalledWith(ANALYSIS_ID, { expire: 0 });
    expect(mocks.publish).toHaveBeenCalledTimes(1);
    expect(mention).toBeNull();
  });

  it("revalidates each distinct analysis id once", async () => {
    stubDb(
      [
        { id: ANALYSIS_ID, repoId: REPO_ID },
        { id: OTHER_ANALYSIS_ID, repoId: REPO_ID },
      ],
      [
        { analysisId: ANALYSIS_ID, id: "c1" },
        { analysisId: OTHER_ANALYSIS_ID, id: "c2" },
        { analysisId: OTHER_ANALYSIS_ID, id: "c3" },
      ],
    );

    await handleIssueCommentEvent(makePayload());

    expect(mocks.revalidateTag.mock.calls).toStrictEqual([
      [ANALYSIS_ID, { expire: 0 }],
      [OTHER_ANALYSIS_ID, { expire: 0 }],
    ]);
  });

  it("skips revalidation when there is no request scope to revalidate from", async () => {
    mocks.getStore.mockReturnValue(undefined);
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);

    const mention = await handleIssueCommentEvent(makePayload());

    expect(mocks.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
    expect(mocks.publish).toHaveBeenCalledTimes(1);
    expect(mention).toBeNull();
  });

  it("still returns a mention reply for an @doxynix comment", async () => {
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);

    const mention = await handleIssueCommentEvent(makePayload("@doxynix why is this big?"));

    expect(mention).toMatchObject({
      commentType: "issue",
      prNumber: 7,
      repoId: REPO_ID,
      repoName: "doxynix",
      userLogin: "ivan",
      workspaceId: "018f0000-0000-7000-8000-0000000000ee",
    });
  });

  it("matches the mention case-insensitively", async () => {
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);

    const mention = await handleIssueCommentEvent(makePayload("@Doxynix why is this big?"));

    expect(mention).toMatchObject({
      commentType: "issue",
      prNumber: 7,
      repoId: REPO_ID,
    });
  });

  it("does not touch caches when there is no analysis row to mirror into", async () => {
    stubDb([], []);

    const mention = await handleIssueCommentEvent(makePayload());

    expect(mention).toBeNull();
    expect(mocks.createManyAndReturn).not.toHaveBeenCalled();
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });

  it("ignores the bot's own comment before touching the database", async () => {
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);

    const payload = {
      ...makePayload(),
      sender: { avatar_url: "https://avatars.doxynix", login: "doxynix[bot]", type: "Bot" },
    } as unknown as IssueCommentCreatedPayload;

    await expect(handleIssueCommentEvent(payload)).resolves.toBeNull();
    expect(mocks.findManyRepos).not.toHaveBeenCalled();
    expect(mocks.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("mirrors a comment from a different GitHub App bot", async () => {
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);

    const payload = {
      ...makePayload(),
      sender: { avatar_url: "https://avatars.renovate", login: "renovate[bot]", type: "Bot" },
    } as unknown as IssueCommentCreatedPayload;

    await handleIssueCommentEvent(payload);

    expect(mocks.findManyRepos).toHaveBeenCalledTimes(1);
    expect(mocks.createManyAndReturn).toHaveBeenCalledTimes(1);
  });

  it("does not ignore a non-bot account that happens to share the bot's login", async () => {
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);

    // GitHub cannot mint a user login containing `[bot]`; the handler must key on the account type.
    const payload = {
      ...makePayload(),
      sender: { avatar_url: "https://avatars.ivan", login: "doxynix[bot]", type: "User" },
    } as unknown as IssueCommentCreatedPayload;

    await handleIssueCommentEvent(payload);

    expect(mocks.findManyRepos).toHaveBeenCalledTimes(1);
    expect(mocks.createManyAndReturn).toHaveBeenCalledTimes(1);
  });

  it("ignores a repository it does not mirror", async () => {
    mocks.findManyRepos.mockResolvedValue([]);

    await expect(handleIssueCommentEvent(makePayload())).resolves.toBeNull();
    expect(mocks.findManyPRAnalyses).not.toHaveBeenCalled();
    expect(mocks.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("looks up analyses only for this PR and the mirrored repositories", async () => {
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);

    await handleIssueCommentEvent(makePayload());

    expect(mocks.findManyPRAnalyses).toHaveBeenCalledWith({
      select: { id: true, repoId: true },
      where: { prNumber: 7, repoId: { in: [REPO_ID] } },
    });
  });

  it("warns with the PR number and repo ids when there is no analysis to mirror into", async () => {
    stubDb([], []);

    await handleIssueCommentEvent(makePayload());

    expect(mocks.appLogger.warn).toHaveBeenCalledWith({
      msg: "Skipping GitHub comment sync: PullRequestAnalysis record not found in DB",
      prNumber: 7,
      repoIds: [REPO_ID],
    });
    expect(mocks.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("mirrors the comment as a PR discussion finding for every analysis", async () => {
    stubDb(
      [
        { id: ANALYSIS_ID, repoId: REPO_ID },
        { id: OTHER_ANALYSIS_ID, repoId: REPO_ID },
      ],
      [
        { analysisId: ANALYSIS_ID, id: "c1" },
        { analysisId: OTHER_ANALYSIS_ID, id: "c2" },
      ],
    );

    await handleIssueCommentEvent(makePayload("please take a look"));

    expect(mocks.createManyAndReturn).toHaveBeenCalledWith({
      data: [
        {
          analysisId: ANALYSIS_ID,
          body: "please take a look",
          filePath: "PR_DISCUSSION",
          findingType: "GITHUB_USER_COMMENT",
          githubCommentId: 991,
          line: 0,
          riskLevel: 0,
        },
        {
          analysisId: OTHER_ANALYSIS_ID,
          body: "please take a look",
          filePath: "PR_DISCUSSION",
          findingType: "GITHUB_USER_COMMENT",
          githubCommentId: 991,
          line: 0,
          riskLevel: 0,
        },
      ],
      select: { analysisId: true, id: true },
    });
  });

  it("treats a CONFLICT from the mirror insert as an already-mirrored delivery", async () => {
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);
    mocks.createManyAndReturn.mockRejectedValue(
      new AppError({ code: "CONFLICT", publicMessage: "already mirrored" }),
    );

    await expect(handleIssueCommentEvent(makePayload())).resolves.toBeNull();

    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      commentId: 991,
      msg: "Skipping GitHub comment sync: already mirrored by an earlier delivery",
      prNumber: 7,
    });
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("rethrows a mirroring failure that is not a duplicate delivery", async () => {
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);
    mocks.createManyAndReturn.mockRejectedValue(new Error("connection reset by peer"));

    await expect(handleIssueCommentEvent(makePayload())).rejects.toThrow(
      "connection reset by peer",
    );
    expect(mocks.appLogger.info).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("does not publish a mirror row it cannot map back to a repository", async () => {
    // createManyAndReturn is a boundary: a row whose analysis is absent must not be published.
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: UNKNOWN_ANALYSIS_ID, id: "c1" }]);

    await expect(handleIssueCommentEvent(makePayload())).resolves.toBeNull();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("resolves the mention to a mirror row it can map back to a repository", async () => {
    stubDb(
      [{ id: ANALYSIS_ID, repoId: REPO_ID }],
      [
        { analysisId: UNKNOWN_ANALYSIS_ID, id: "c1" },
        { analysisId: ANALYSIS_ID, id: "c2" },
      ],
    );

    const mention = await handleIssueCommentEvent(makePayload("@doxynix why is this big?"));

    expect(mention).toMatchObject({ commentId: 991, repoId: REPO_ID });
    expect(mocks.publish).toHaveBeenCalledTimes(1);
  });

  it("publishes the mirrored comment to the repository owner's realtime channel", async () => {
    stubDb([{ id: ANALYSIS_ID, repoId: REPO_ID }], [{ analysisId: ANALYSIS_ID, id: "c1" }]);

    await handleIssueCommentEvent(makePayload());

    expect(mocks.publish).toHaveBeenCalledWith(REALTIME_CONFIG.events.user.prCommentReceived, {
      author: "ivan",
      authorAvatarUrl: "https://avatars.ivan",
      commentId: "c1",
      prNumber: 7,
      prTitle: "Bound the payload",
      repoName: "doxynix",
      repoOwner: "ivan",
    });
  });
});
