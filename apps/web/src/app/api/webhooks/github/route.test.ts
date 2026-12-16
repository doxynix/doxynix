import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type RecordedHandler = (event: { payload: unknown }) => Promise<void>;

const mocks = vi.hoisted(() => ({
  appLogger: {
    debug: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
  handleInstallationEvent: vi.fn(),
  handleIssueCommentEvent: vi.fn(),
  handlePullRequestEvent: vi.fn(),
  handlePushEvent: vi.fn(),
  handleRepositoryEvent: vi.fn(),
  handleReviewCommentEvent: vi.fn(),
  handlers: new Map<string, (event: { payload: unknown }) => Promise<void>>(),
  markWebhookDeliveryFailed: vi.fn(),
  prisma: {
    webhookDelivery: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
  receive: vi.fn(),
  toInternalAppError: vi.fn<(error: unknown) => Error>(),
  trigger: vi.fn(),
  verify: vi.fn(),
  webhooksOptions: [] as unknown[],
}));

vi.mock("@octokit/webhooks", () => ({
  Webhooks: class {
    constructor(options: unknown) {
      mocks.webhooksOptions.push(options);
    }

    on(name: string, handler: RecordedHandler) {
      mocks.handlers.set(name, handler);
      return this;
    }

    receive = mocks.receive;
    verify = mocks.verify;
  },
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/server/modules/agent/tasks/agent-github-reply.task", () => ({
  agentGithubReplyTask: { trigger: mocks.trigger },
}));
vi.mock("@/server/modules/analysis/logic/pr-webhook-handler", () => ({
  handlePullRequestEvent: mocks.handlePullRequestEvent,
}));
vi.mock("@/server/modules/webhooks/installation-webhook-handler", () => ({
  handleInstallationEvent: mocks.handleInstallationEvent,
}));
vi.mock("@/server/modules/webhooks/issue-comment-webhook-handler", () => ({
  handleIssueCommentEvent: mocks.handleIssueCommentEvent,
}));
vi.mock("@/server/modules/webhooks/push-webhook-handler", () => ({
  handlePushEvent: mocks.handlePushEvent,
}));
vi.mock("@/server/modules/webhooks/repository-webhook-handler", () => ({
  handleRepositoryEvent: mocks.handleRepositoryEvent,
}));
vi.mock("@/server/modules/webhooks/review-comment-webhook-handler", () => ({
  handleReviewCommentEvent: mocks.handleReviewCommentEvent,
}));
vi.mock("@/server/modules/webhooks/webhook-delivery-failure", () => ({
  markWebhookDeliveryFailed: mocks.markWebhookDeliveryFailed,
  toInternalAppError: mocks.toInternalAppError,
}));

import { POST } from "./route";

const BODY = JSON.stringify({ action: "opened", number: 42 });
const DELIVERY_ID = "delivery-abc-123";
const PR_NUMBER = 42;
const ROW_ID = "delivery-row-1";
const SIGNATURE = "sha256=test-signature";

type RequestOptions = {
  body?: string;
  delivery?: null | string;
  event?: null | string;
  signature?: null | string;
};

function webhookRequest(options: RequestOptions = {}): Request {
  const {
    body = BODY,
    delivery = DELIVERY_ID,
    event = "pull_request",
    signature = SIGNATURE,
  } = options;
  const headers = new Headers();

  if (event !== null) {
    headers.set("x-github-event", event);
  }
  if (delivery !== null) {
    headers.set("x-github-delivery", delivery);
  }
  if (signature !== null) {
    headers.set("x-hub-signature-256", signature);
  }

  return new Request("http://localhost/api/webhooks/github", { body, headers, method: "POST" });
}

function duplicateDeliveryError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields", {
    clientVersion: Prisma.prismaVersion.client,
    code: "P2002",
  });
}

function writeConflictError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("Write conflict", {
    clientVersion: Prisma.prismaVersion.client,
    code: "P2034",
  });
}

function registeredHandler(name: string): RecordedHandler {
  const handler = mocks.handlers.get(name);
  if (handler == null) {
    throw new Error(`No handler registered for ${name}`);
  }
  return handler;
}

async function readErrorBody(response: Response) {
  return (await response.json()) as {
    error: {
      code: string;
      message: string;
      messageCode: null | string;
      params: unknown;
      requestId: string;
    };
  };
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.verify.mockResolvedValue(true);
  mocks.receive.mockResolvedValue(undefined);
  mocks.prisma.webhookDelivery.create.mockResolvedValue({ id: ROW_ID });
  mocks.prisma.webhookDelivery.update.mockResolvedValue({ id: ROW_ID });
  mocks.markWebhookDeliveryFailed.mockResolvedValue(undefined);
  mocks.toInternalAppError.mockImplementation(() => new Error("Internal Error"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GitHub webhook route", () => {
  // breaks when: the `githubEventHeader == null` guard is dropped (a request with no event header
  // reaches signature verification and the delivery insert).
  it("rejects a request without the x-github-event header", async () => {
    const response = await POST(webhookRequest({ event: null }));

    expect(response.status).toBe(400);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("BAD_REQUEST");
    expect(body.error.message).toBe("Missing x-github-event");
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.prisma.webhookDelivery.create).not.toHaveBeenCalled();
  });

  // breaks when: the `deliveryId.length === 0` guard is dropped, so a header-less delivery is
  // inserted with an empty id.
  it("rejects a request without the x-github-delivery header", async () => {
    const response = await POST(webhookRequest({ delivery: null }));

    expect(response.status).toBe(400);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("BAD_REQUEST");
    expect(body.error.message).toBe("Bad Request");
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.prisma.webhookDelivery.create).not.toHaveBeenCalled();
  });

  // breaks when: the `if (!(await webhooks.verify(...)))` check is removed, so a forged signature
  // is accepted and a delivery row is created.
  it("rejects an invalid signature before creating a delivery row", async () => {
    mocks.verify.mockResolvedValue(false);

    const response = await POST(webhookRequest());

    expect(response.status).toBe(401);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("UNAUTHORIZED");
    expect(body.error.message).toBe("Invalid signature");
    expect(mocks.prisma.webhookDelivery.create).not.toHaveBeenCalled();
    expect(mocks.prisma.webhookDelivery.findUnique).not.toHaveBeenCalled();
    expect(mocks.receive).not.toHaveBeenCalled();
  });

  // breaks when: the `?? ""` fallback becomes `&&` or a non-empty string, so the verifier sees a
  // different signature when the header is absent.
  it("passes an empty signature to verify when the header is absent", async () => {
    mocks.verify.mockImplementation((_payload: unknown, signature: unknown) => signature === "");

    const response = await POST(webhookRequest({ signature: null }));

    expect(response.status).toBe(200);
    expect(mocks.receive).toHaveBeenCalledOnce();
  });

  // breaks when: the new-delivery path stops writing PROCESSING, stops calling receive with the
  // parsed payload, or stops flipping the row to SUCCESS.
  it("verifies, dispatches and marks a new delivery as SUCCESS", async () => {
    const response = await POST(webhookRequest());

    expect(mocks.prisma.webhookDelivery.create).toHaveBeenCalledWith({
      data: {
        deliveryId: DELIVERY_ID,
        event: "pull_request",
        provider: "github",
        status: "PROCESSING",
      },
    });
    expect(mocks.receive).toHaveBeenCalledWith({
      id: DELIVERY_ID,
      name: "pull_request",
      payload: { action: "opened", number: PR_NUMBER },
    });
    expect(mocks.prisma.webhookDelivery.update).toHaveBeenCalledWith({
      data: { status: "SUCCESS" },
      where: { id: ROW_ID },
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  // breaks when: the `existing.status === "SUCCESS"` early return is removed, so a replayed
  // delivery is dispatched a second time.
  it("returns 200 without redispatching a delivery that already succeeded", async () => {
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(duplicateDeliveryError());
    mocks.prisma.webhookDelivery.findUnique.mockResolvedValueOnce({
      createdAt: new Date(),
      id: ROW_ID,
      status: "SUCCESS",
    });

    const response = await POST(webhookRequest());

    expect(mocks.prisma.webhookDelivery.findUnique).toHaveBeenCalledWith({
      where: { provider_deliveryId: { deliveryId: DELIVERY_ID, provider: "github" } },
    });
    expect(mocks.receive).not.toHaveBeenCalled();
    expect(mocks.prisma.webhookDelivery.update).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ msg: "Already processed", ok: true });
  });

  // breaks when: the fresh-PROCESSING branch stops returning 202, so a concurrent replay is
  // dispatched again or an error is surfaced.
  it("returns 202 while a fresh delivery is still processing", async () => {
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(duplicateDeliveryError());
    mocks.prisma.webhookDelivery.findUnique.mockResolvedValueOnce({
      createdAt: new Date(Date.now() - 60_000),
      id: ROW_ID,
      status: "PROCESSING",
    });

    const response = await POST(webhookRequest());

    const body = await readErrorBody(response);
    expect(response.status).toBe(202);
    expect(body.error.code).toBe("CONFLICT");
    expect(body.error.message).toBe("Processing in progress");
    expect(body.error.requestId).toBe(DELIVERY_ID);
    expect(mocks.receive).not.toHaveBeenCalled();
    expect(mocks.prisma.webhookDelivery.update).not.toHaveBeenCalled();
  });

  // breaks when: the `existing.status === "PROCESSING"` guard becomes unconditional, so a FAILED
  // delivery is reported as still processing instead of being retried.
  it("reprocesses a failed delivery instead of reporting it as processing", async () => {
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(duplicateDeliveryError());
    mocks.prisma.webhookDelivery.findUnique.mockResolvedValueOnce({
      createdAt: new Date(),
      id: ROW_ID,
      status: "FAILED",
    });

    const response = await POST(webhookRequest());

    expect(mocks.prisma.webhookDelivery.update.mock.calls).toEqual([
      [{ data: { error: null, status: "PROCESSING" }, where: { id: ROW_ID } }],
      [{ data: { status: "SUCCESS" }, where: { id: ROW_ID } }],
    ]);
    expect(mocks.receive).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
  });

  // breaks when: the five-minute staleness check is dropped or inverted, so a stuck PROCESSING row
  // is either never reclaimed or reclaimed immediately.
  it("reclaims and reprocesses a stale processing delivery", async () => {
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(duplicateDeliveryError());
    mocks.prisma.webhookDelivery.findUnique.mockResolvedValueOnce({
      createdAt: new Date(Date.now() - 30 * 60 * 1000),
      id: ROW_ID,
      status: "PROCESSING",
    });

    const response = await POST(webhookRequest());

    expect(mocks.prisma.webhookDelivery.update.mock.calls).toEqual([
      [{ data: { error: null, status: "PROCESSING" }, where: { id: ROW_ID } }],
      [{ data: { status: "SUCCESS" }, where: { id: ROW_ID } }],
    ]);
    expect(mocks.receive).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  // breaks when: the staleness comparison becomes `>=`, so a delivery exactly five minutes old is
  // reclaimed instead of being reported as still processing.
  it("keeps a delivery processing at exactly the five-minute boundary", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-24T12:00:00.000Z"));
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(duplicateDeliveryError());
    mocks.prisma.webhookDelivery.findUnique.mockResolvedValueOnce({
      createdAt: new Date(Date.now() - 5 * 60 * 1000),
      id: ROW_ID,
      status: "PROCESSING",
    });

    const response = await POST(webhookRequest());

    expect(response.status).toBe(202);
    expect(mocks.receive).not.toHaveBeenCalled();
  });

  // breaks when: the `existing == null` guard after P2002 is dropped, so a lost duplicate lookup
  // crashes on `existing.status` instead of answering 409.
  it("returns 409 when the duplicate row cannot be found", async () => {
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(duplicateDeliveryError());
    mocks.prisma.webhookDelivery.findUnique.mockResolvedValueOnce(null);

    const response = await POST(webhookRequest());

    const body = await readErrorBody(response);
    expect(response.status).toBe(409);
    expect(body.error.code).toBe("CONFLICT");
    expect(body.error.message).toBe("Conflict error");
    expect(body.error.requestId).toBe(DELIVERY_ID);
    expect(mocks.receive).not.toHaveBeenCalled();
  });

  // breaks when: the P2002 narrowing (`instanceof` + `code === "P2002"`) becomes unconditional or
  // an OR, so a write conflict is treated as a duplicate and looked up instead of surfacing as a
  // DB error. Also pins the unexpected-error logging that carries the route scope.
  it("surfaces a non-duplicate Prisma failure as a DB error without a duplicate lookup", async () => {
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(writeConflictError());

    const response = await POST(webhookRequest());

    const body = await readErrorBody(response);
    expect(response.status).toBe(500);
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error.message).toBe("DB Error");
    expect(mocks.prisma.webhookDelivery.findUnique).not.toHaveBeenCalled();
    expect(mocks.markWebhookDeliveryFailed).not.toHaveBeenCalled();
    expect(mocks.receive).not.toHaveBeenCalled();
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "INTERNAL_SERVER_ERROR",
        msg: "Unhandled API error in webhooks/github",
        unexpected: true,
      }),
    );
  });

  // breaks when: the catch block stops marking the delivery FAILED, or stops rethrowing through
  // `toInternalAppError`, so a failed receive leaves a PROCESSING row and/or answers 200.
  it("marks the delivery failed and returns 500 when receive rejects", async () => {
    const receiveError = new Error("octokit exploded");
    mocks.receive.mockRejectedValueOnce(receiveError);

    const response = await POST(webhookRequest());

    expect(mocks.markWebhookDeliveryFailed).toHaveBeenCalledWith(ROW_ID, receiveError);
    expect(mocks.toInternalAppError).toHaveBeenCalledWith(receiveError);
    expect(mocks.prisma.webhookDelivery.update).not.toHaveBeenCalled();
    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      error: receiveError,
      msg: "Webhook processing failed",
    });
    const body = await readErrorBody(response);
    expect(response.status).toBe(500);
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error.message).toBe("Internal Error");
  });

  // breaks when: the `{ secret: GITHUB_WEBHOOK_SECRET }` options object is dropped, so the
  // Webhooks client is constructed without the secret it needs to verify signatures.
  it("constructs the Webhooks client with the webhook secret", () => {
    expect(mocks.webhooksOptions).toHaveLength(1);
    expect(mocks.webhooksOptions[0]).toHaveProperty("secret");
  });

  // breaks when: one of the six `webhooks.on` registrations is removed or renamed.
  it("registers all six GitHub event handlers", () => {
    expect([...mocks.handlers.keys()].sort()).toEqual([
      "installation",
      "issue_comment.created",
      "pull_request",
      "pull_request_review_comment",
      "push",
      "repository",
    ]);
  });

  // breaks when: the pull_request handler stops forwarding the payload (or the registration is
  // dropped, which makes `registeredHandler` throw).
  it("dispatches a pull_request event to handlePullRequestEvent", async () => {
    const payload = { action: "opened", number: PR_NUMBER, pull_request: { id: 99 } };

    await registeredHandler("pull_request")({ payload });

    expect(mocks.handlePullRequestEvent).toHaveBeenCalledOnce();
    expect(mocks.handlePullRequestEvent).toHaveBeenCalledWith(payload);
  });

  // breaks when: any of the installation/repository/push registrations stops delegating to its
  // handler.
  it("dispatches installation, repository and push events to their handlers", async () => {
    const payloads = {
      installation: { action: "created", installation: { id: 1 } },
      push: { ref: "refs/heads/main", repository: { default_branch: "main" } },
      repository: { action: "edited", repository: { id: 7 } },
    };

    await registeredHandler("installation")({ payload: payloads.installation });
    await registeredHandler("repository")({ payload: payloads.repository });
    await registeredHandler("push")({ payload: payloads.push });

    expect(mocks.handleInstallationEvent).toHaveBeenCalledWith(payloads.installation);
    expect(mocks.handleRepositoryEvent).toHaveBeenCalledWith(payloads.repository);
    expect(mocks.handlePushEvent).toHaveBeenCalledWith(payloads.push);
  });

  // breaks when: the `mention != null` guard becomes unconditional (trigger on null) or the
  // trigger call is dropped.
  it("triggers an agent reply for an issue_comment mention only", async () => {
    const payload = { action: "created", comment: { body: "@doxynix please review" } };
    const mention = {
      branch: "feature",
      commentBody: "@doxynix please review",
      commentId: 11,
      commentType: "issue",
      owner: "ivan",
      prNumber: PR_NUMBER,
      repoId: "repo-1",
      repoName: "doxynix",
      userId: "user-1",
      userLogin: "ivan",
      workspaceId: "workspace-1",
    };

    mocks.handleIssueCommentEvent.mockResolvedValueOnce(null);
    await registeredHandler("issue_comment.created")({ payload });
    expect(mocks.trigger).not.toHaveBeenCalled();

    mocks.handleIssueCommentEvent.mockResolvedValueOnce(mention);
    await registeredHandler("issue_comment.created")({ payload });

    expect(mocks.trigger).toHaveBeenCalledOnce();
    expect(mocks.trigger).toHaveBeenCalledWith(mention);
  });

  // breaks when: the review-comment fan-out drops a mention (or the `Promise.all` mapping is
  // removed, leaving no trigger calls).
  it("triggers an agent reply for every review-comment mention", async () => {
    const payload = { action: "created", comment: { body: "@doxynix and @doxynix again" } };
    const mentions = [
      {
        branch: "feature",
        commentBody: "@doxynix",
        commentId: 21,
        commentType: "review",
        owner: "ivan",
        prNumber: PR_NUMBER,
        repoId: "repo-1",
        repoName: "doxynix",
        userId: "user-1",
        userLogin: "ivan",
        workspaceId: "workspace-1",
      },
      {
        branch: "feature",
        commentBody: "@doxynix again",
        commentId: 22,
        commentType: "review",
        owner: "ivan",
        prNumber: PR_NUMBER,
        repoId: "repo-1",
        repoName: "doxynix",
        userId: "user-1",
        userLogin: "ivan",
        workspaceId: "workspace-1",
      },
    ];

    mocks.handleReviewCommentEvent.mockResolvedValueOnce(mentions);
    await registeredHandler("pull_request_review_comment")({ payload });

    expect(mocks.trigger).toHaveBeenCalledTimes(2);
    expect(mocks.trigger).toHaveBeenNthCalledWith(1, mentions[0]);
    expect(mocks.trigger).toHaveBeenNthCalledWith(2, mentions[1]);
  });
});
