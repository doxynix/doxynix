import { ApiKeyScope } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  analyze: vi.fn(),
  appLogger: {
    debug: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
  prisma: { repo: { findFirst: vi.fn() } },
  verifyAndUseApiKey: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/auth/verify-api-key", () => ({
  verifyAndUseApiKey: mocks.verifyAndUseApiKey,
}));
vi.mock("@/server/core/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/server/modules/analysis/services/analysis-lifecycle.service", () => ({
  analysisLifecycleService: { analyze: mocks.analyze },
}));

import { POST } from "./route";

const API_KEY = "dxnx_test_payload_checksum";
const JOB_ID = "job_abc123";
const ROW_ID = "repo-row-1";
const WORKSPACE_ID = "workspace-1";
const USER_ID = "user-1";

const DOC_TYPES = ["README", "API", "ARCHITECTURE", "CONTRIBUTING", "CHANGELOG"];

const KEY_RECORD = {
  scopes: [ApiKeyScope.CLI],
  userId: USER_ID,
  workspaceId: WORKSPACE_ID,
};

const DB_REPO = {
  defaultBranch: "main",
  id: ROW_ID,
  name: "doxynix",
  owner: "ivan",
  workspaceId: WORKSPACE_ID,
};

type RequestOptions = {
  auth?: null | string;
  body?: string;
};

function actionRequest(options: RequestOptions = {}): Request {
  const { auth = `Bearer ${API_KEY}`, body = JSON.stringify({ repository: "ivan/doxynix" }) } =
    options;
  const headers = new Headers({ "x-request-id": "req-action-1" });

  if (auth != null) {
    headers.set("Authorization", auth);
  }

  return new Request("http://localhost/api/webhooks/github/action", {
    body,
    headers,
    method: "POST",
  });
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

  mocks.verifyAndUseApiKey.mockResolvedValue(KEY_RECORD);
  mocks.prisma.repo.findFirst.mockResolvedValue(DB_REPO);
  mocks.analyze.mockResolvedValue({ jobId: JOB_ID });
});

describe("POST /api/webhooks/github/action — API key gate", () => {
  // breaks when: the `authHeader == null` branch is dropped, so an anonymous request reaches the
  // key verifier (and the repo lookup).
  it("rejects a request with no Authorization header", async () => {
    const response = await POST(actionRequest({ auth: null }));

    expect(response.status).toBe(401);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("UNAUTHORIZED");
    expect(body.error.message).toBe("Unauthorized");
    expect(body.error.requestId).toBe("req-action-1");
    expect(mocks.verifyAndUseApiKey).not.toHaveBeenCalled();
    expect(mocks.prisma.repo.findFirst).not.toHaveBeenCalled();
  });

  // breaks when: the `startsWith("Bearer ")` check is dropped or loosened to accept any scheme, so
  // a Basic credential is treated as an API key.
  it.each([
    { auth: "Basic basic-credentials", label: "a Basic scheme" },
    { auth: "Bearer", label: "the bare word Bearer" },
    { auth: `bearer ${API_KEY}`, label: "a lowercase scheme" },
    { auth: `Bearer${API_KEY}`, label: "no separator after the scheme" },
  ])("rejects $label with 401 before verifying anything", async ({ auth }) => {
    const response = await POST(actionRequest({ auth }));

    expect(response.status).toBe(401);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("UNAUTHORIZED");
    expect(mocks.verifyAndUseApiKey).not.toHaveBeenCalled();
  });

  // breaks when: `authHeader.slice(7)` becomes `slice(6)`/`slice(8)`, so the verifier receives the
  // token with a stray character and every real key fails to match.
  it("verifies exactly the token after the Bearer prefix", async () => {
    mocks.verifyAndUseApiKey.mockResolvedValueOnce(null);

    const response = await POST(actionRequest());

    expect(mocks.verifyAndUseApiKey).toHaveBeenCalledWith(API_KEY);
    expect(response.status).toBe(401);
  });

  // breaks when: the `keyRecord == null` guard is dropped, so an unknown or revoked key falls
  // through to the repo lookup and can launch an analysis.
  it("rejects an API key that does not resolve to a record", async () => {
    mocks.verifyAndUseApiKey.mockResolvedValueOnce(null);

    const response = await POST(actionRequest());

    expect(response.status).toBe(401);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("UNAUTHORIZED");
    expect(body.error.message).toBe("Invalid API Key");
    expect(mocks.prisma.repo.findFirst).not.toHaveBeenCalled();
    expect(mocks.analyze).not.toHaveBeenCalled();
  });

  // breaks when: the `hasApiKeyScope(..., CLI)` check is removed, so an MCP-only key can trigger a
  // repository analysis over the CLI endpoint.
  it("rejects a key that lacks the CLI scope with 403", async () => {
    mocks.verifyAndUseApiKey.mockResolvedValueOnce({
      ...KEY_RECORD,
      scopes: [ApiKeyScope.MCP],
    });

    const response = await POST(actionRequest());

    expect(response.status).toBe(403);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("FORBIDDEN");
    expect(body.error.message).toBe("This API key lacks the required scope");
    expect(mocks.prisma.repo.findFirst).not.toHaveBeenCalled();
    expect(mocks.analyze).not.toHaveBeenCalled();
  });

  // breaks when: the scope guard is narrowed to an equality check on CLI only, so a FULL key (which
  // is meant to cover every scope) is refused.
  it("accepts a FULL-scope key and launches the analysis", async () => {
    mocks.verifyAndUseApiKey.mockResolvedValueOnce({
      ...KEY_RECORD,
      scopes: [ApiKeyScope.FULL],
    });

    const response = await POST(actionRequest());

    expect(response.status).toBe(200);
    expect(mocks.analyze).toHaveBeenCalledOnce();
  });
});

describe("POST /api/webhooks/github/action — payload validation", () => {
  // breaks when: the `try { req.json() }` wrapper is dropped, so a malformed body surfaces as a
  // 500 from the parser instead of a 400.
  it("rejects a body that is not JSON with 400", async () => {
    const response = await POST(actionRequest({ body: "{not json" }));

    expect(response.status).toBe(400);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("BAD_REQUEST");
    expect(body.error.message).toBe("Invalid JSON payload");
    expect(mocks.prisma.repo.findFirst).not.toHaveBeenCalled();
    expect(mocks.analyze).not.toHaveBeenCalled();
  });

  // breaks when: the `split("/").length === 2` refinement is removed, so `ivan` or `a/b/c` reaches
  // the lookup with an undefined owner/name half.
  it.each([
    { label: "a bare name", repository: "bare-name" },
    { label: "three path segments", repository: "a/b/c" },
    { label: "an empty string", repository: "" },
    { label: "an empty owner half", repository: "/repo" },
    { label: "an empty name half", repository: "ivan/" },
  ])("rejects $label as repository with 400", async ({ repository }) => {
    const response = await POST(actionRequest({ body: JSON.stringify({ repository }) }));

    expect(response.status).toBe(400);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("BAD_REQUEST");
    expect(mocks.prisma.repo.findFirst).not.toHaveBeenCalled();
  });

  // breaks when: the refinement message changes or the schema stops running before the lookup, so
  // the client cannot tell which field it got wrong.
  it("names the owner/name requirement in the 400 message", async () => {
    const response = await POST(
      actionRequest({ body: JSON.stringify({ repository: "bare-name" }) }),
    );

    const body = await readErrorBody(response);
    expect(body.error.message).toBe("Repository must be in 'owner/name' format");
  });

  // breaks when: the `repository` key becomes optional, so `{}` passes validation and the lookup
  // runs with `undefined` name/owner.
  it("rejects a body without a repository field", async () => {
    const response = await POST(actionRequest({ body: JSON.stringify({ branch: "dev" }) }));

    expect(response.status).toBe(400);
    expect(mocks.prisma.repo.findFirst).not.toHaveBeenCalled();
  });
});

describe("POST /api/webhooks/github/action — workspace scoping", () => {
  // breaks when: `workspaceId: keyRecord.workspaceId` is removed from the where clause, so a key
  // from one workspace can find (and analyse) another workspace's repo with the same owner/name.
  it("looks the repository up inside the key's workspace only", async () => {
    const response = await POST(
      actionRequest({ body: JSON.stringify({ branch: "dev", repository: "ivan/doxynix" }) }),
    );

    expect(mocks.prisma.repo.findFirst).toHaveBeenCalledWith({
      where: { name: "doxynix", owner: "ivan", workspaceId: WORKSPACE_ID },
    });
    expect(response.status).toBe(200);
  });

  // breaks when: the `dbRepo == null` guard is dropped or turned into a fallback repo, so an
  // unregistered repo still launches an analysis.
  it("answers 404 when the repo is not registered in that workspace", async () => {
    mocks.prisma.repo.findFirst.mockResolvedValueOnce(null);

    const response = await POST(actionRequest());

    expect(response.status).toBe(404);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("NOT_FOUND");
    expect(body.error.message).toBe("Repository not registered");
    expect(mocks.analyze).not.toHaveBeenCalled();
  });
});

describe("POST /api/webhooks/github/action — analysis launch", () => {
  // breaks when: any argument of `analyze` drifts — the db client, the key owner/workspace, the
  // repo id, the doc types, the file glob or the language.
  it("launches the analysis with the key's identity and the requested branch", async () => {
    const response = await POST(
      actionRequest({
        body: JSON.stringify({ branch: "release/1.x", repository: "ivan/doxynix" }),
      }),
    );

    expect(mocks.analyze).toHaveBeenCalledWith(mocks.prisma, USER_ID, WORKSPACE_ID, {
      branch: "release/1.x",
      docTypes: DOC_TYPES,
      files: ["**/*"],
      language: "English",
      repoId: ROW_ID,
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ jobId: JOB_ID });
  });

  // breaks when: `branch ?? dbRepo.defaultBranch` becomes `branch` (undefined reaches the task) or
  // the repo's own default branch, so a branch-less CLI call analyses the wrong revision.
  it("falls back to the repository default branch when branch is omitted", async () => {
    mocks.prisma.repo.findFirst.mockResolvedValueOnce({ ...DB_REPO, defaultBranch: "trunk" });

    const response = await POST(
      actionRequest({ body: JSON.stringify({ repository: "ivan/doxynix" }) }),
    );

    expect(mocks.analyze).toHaveBeenCalledWith(
      mocks.prisma,
      USER_ID,
      WORKSPACE_ID,
      expect.objectContaining({ branch: "trunk", repoId: ROW_ID }),
    );
    expect(response.status).toBe(200);
  });

  // breaks when: the handler stops returning `analysisResponse.jobId`, so the CLI receives the
  // whole analysis object (or nothing) instead of the id it polls.
  it("returns only the job id in the success body", async () => {
    mocks.analyze.mockResolvedValueOnce({ jobId: JOB_ID, status: "QUEUED" });

    const response = await POST(actionRequest());

    await expect(response.json()).resolves.toEqual({ jobId: JOB_ID });
  });

  // breaks when: the launch failure is swallowed or answered 200, so the CLI believes an analysis
  // started when the service threw.
  it("surfaces a failed launch as 500 with the shared error envelope", async () => {
    mocks.analyze.mockRejectedValueOnce(new Error("entitlement exhausted"));

    const response = await POST(actionRequest());

    expect(response.status).toBe(500);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error.requestId).toBe("req-action-1");
  });
});
