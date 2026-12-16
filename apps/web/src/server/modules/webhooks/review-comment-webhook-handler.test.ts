import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findManyRepos: vi.fn() }));

vi.mock("@/server/core/db", () => ({ prisma: { repo: { findMany: mocks.findManyRepos } } }));

import type { PullRequestReviewCommentPayload } from "@/server/core/github/github-webhook.types";

import { handleReviewCommentEvent } from "./review-comment-webhook-handler";

const REPO_ID = "018f0000-0000-7000-8000-0000000000cc";

function makePayload(body = "@doxynix why is this big?"): PullRequestReviewCommentPayload {
  return {
    action: "created",
    comment: { body, id: 991, user: { login: "ivan" } },
    pull_request: { number: 7, title: "Bound the payload" },
    repository: { id: 4242, name: "doxynix", owner: { login: "ivan" } },
    sender: { avatar_url: "https://avatars.ivan", login: "ivan", type: "User" },
  } as unknown as PullRequestReviewCommentPayload;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findManyRepos.mockResolvedValue([
    {
      createdByUserId: "018f0000-0000-7000-8000-0000000000dd",
      defaultBranch: "main",
      id: REPO_ID,
      workspaceId: "018f0000-0000-7000-8000-0000000000ee",
    },
  ]);
});

describe("handleReviewCommentEvent", () => {
  it("builds one reply per repo that mirrors the webhook", async () => {
    await expect(handleReviewCommentEvent(makePayload())).resolves.toStrictEqual([
      {
        branch: "main",
        commentBody: "@doxynix why is this big?",
        commentId: 991,
        commentType: "review",
        owner: "ivan",
        prNumber: 7,
        repoId: REPO_ID,
        repoName: "doxynix",
        userId: "018f0000-0000-7000-8000-0000000000dd",
        userLogin: "ivan",
        workspaceId: "018f0000-0000-7000-8000-0000000000ee",
      },
    ]);
  });

  it("matches the mention case-insensitively", async () => {
    const replies = await handleReviewCommentEvent(makePayload("@Doxynix why is this big?"));

    expect(replies).toHaveLength(1);
    expect(replies[0]?.commentBody).toBe("@Doxynix why is this big?");
  });

  it("ignores a comment without a mention", async () => {
    await expect(handleReviewCommentEvent(makePayload("nice"))).resolves.toStrictEqual([]);
    expect(mocks.findManyRepos).not.toHaveBeenCalled();
  });

  it("ignores our own bot's comment so the reply cannot loop", async () => {
    const payload = {
      ...makePayload(),
      sender: { avatar_url: "https://avatars.doxynix", login: "doxynix[bot]", type: "Bot" },
    } as unknown as PullRequestReviewCommentPayload;

    await expect(handleReviewCommentEvent(payload)).resolves.toStrictEqual([]);
    expect(mocks.findManyRepos).not.toHaveBeenCalled();
  });

  it("ignores a comment that was edited rather than created", async () => {
    const payload = {
      ...makePayload(),
      action: "edited" as const,
    } as unknown as PullRequestReviewCommentPayload;

    await expect(handleReviewCommentEvent(payload)).resolves.toStrictEqual([]);
    expect(mocks.findManyRepos).not.toHaveBeenCalled();
  });

  it("answers another bot's mention", async () => {
    const payload = {
      ...makePayload(),
      sender: { avatar_url: "https://avatars.dependabot", login: "dependabot[bot]", type: "Bot" },
    } as unknown as PullRequestReviewCommentPayload;

    await expect(handleReviewCommentEvent(payload)).resolves.toHaveLength(1);
  });

  it("does not treat a human account named like the bot as the bot", async () => {
    const payload = {
      ...makePayload(),
      sender: { avatar_url: "https://avatars.impostor", login: "doxynix[bot]", type: "User" },
    } as unknown as PullRequestReviewCommentPayload;

    await expect(handleReviewCommentEvent(payload)).resolves.toHaveLength(1);
  });

  it("looks the repository up by its GitHub id and reads only the fields it needs", async () => {
    await handleReviewCommentEvent(makePayload());

    expect(mocks.findManyRepos).toHaveBeenCalledWith({
      select: { createdByUserId: true, defaultBranch: true, id: true, workspaceId: true },
      where: { githubId: 4242 },
    });
  });
});
