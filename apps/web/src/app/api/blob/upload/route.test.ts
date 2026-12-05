import { MessageCode } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

type GenerateTokenOptions = {
  body: Record<string, unknown>;
  onBeforeGenerateToken: (
    pathname: string,
    clientPayload: null | string,
    multipart: boolean,
  ) => Promise<Record<string, unknown>>;
  onUploadCompleted: (payload: {
    blob: { pathname: string; url: string };
    tokenPayload?: null | string;
  }) => Promise<void>;
  request: Request;
};

type ErrorBody = {
  error: {
    code: string;
    message: string;
    messageCode: null | string;
    params: unknown;
    requestId: string;
  };
};

const mocks = vi.hoisted(() => ({
  appLogger: {
    debug: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
  del: vi.fn(),
  getSession: vi.fn(),
  handleUpload: vi.fn(),
  prisma: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/auth", () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock("@/server/core/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/shared/config/env.server", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();

  return { ...actual, VERCEL_BLOB_CALLBACK_URL: "https://app.example.test" };
});
vi.mock("@vercel/blob", () => ({ del: mocks.del }));
vi.mock("@vercel/blob/client", () => ({ handleUpload: mocks.handleUpload }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

import { POST } from "./route";

const USER_ID = "5b0f6a3e-8a2c-4b1e-9f7d-0c1e2a3b4c5d";
const BLOB_URL = "https://blob.example.test/avatars/next.png";
const BLOB_PATHNAME = "avatars/next.png";
const PREVIOUS_PATHNAME = "avatars/previous.png";
const MAX_FILE_SIZE = 5_242_880;
const CALLBACK_URL = "https://app.example.test/api/blob/upload";

const TOKEN_REQUEST = { pathname: "avatars/next.png", type: "blob.generate-client-token" };
const COMPLETED_REQUEST = { type: "blob.upload-completed" };

const nullSession = null;
const anonymousSession = { user: null };

function uploadRequest(body: string): Request {
  return new Request("http://localhost/api/blob/upload", { body, method: "POST" });
}

function lastHandleUploadOptions(): GenerateTokenOptions {
  const call: unknown = mocks.handleUpload.mock.calls.at(-1)?.[0];
  if (call == null) {
    throw new Error("handleUpload was not called");
  }
  return call as GenerateTokenOptions;
}

async function readErrorBody(response: Response): Promise<ErrorBody> {
  return (await response.json()) as ErrorBody;
}

function tokenImplementation(options: GenerateTokenOptions) {
  return options.onBeforeGenerateToken("avatars/next.png", null, false).then((config) => ({
    clientToken: JSON.stringify(config),
    type: "blob.generate-client-token",
  }));
}

function completionImplementation(tokenPayload?: null | string) {
  return async (options: GenerateTokenOptions) => {
    await options.onUploadCompleted({
      blob: { pathname: BLOB_PATHNAME, url: BLOB_URL },
      tokenPayload,
    });
    return { response: "ok", type: "blob.upload-completed" };
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.del.mockResolvedValue(undefined);
  mocks.prisma.user.update.mockResolvedValue({ id: USER_ID });
  mocks.handleUpload.mockImplementation(async () => {
    throw new Error("handleUpload stub: no implementation set for this test");
  });
});

describe("POST /api/blob/upload — token issuance", () => {
  // breaks when: the `session?.user == null` guard is dropped, so an anonymous caller is handed a
  // token that carries a user id.
  it("rejects an unauthenticated token request with 401", async () => {
    for (const session of [nullSession, anonymousSession]) {
      mocks.getSession.mockResolvedValueOnce(session);
      mocks.handleUpload.mockImplementationOnce(tokenImplementation);

      const response = await POST(uploadRequest(JSON.stringify(TOKEN_REQUEST)));
      const body = await readErrorBody(response);

      expect(response.status).toBe(401);
      expect(body.error.code).toBe("UNAUTHORIZED");
      expect(body.error.message).toBe("Unauthorized");
      expect(body.error.messageCode).toBe(MessageCode.UNAUTHORIZED);
    }

    expect(mocks.prisma.user.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.user.update).not.toHaveBeenCalled();
  });

  // breaks when: the `handleUpload` result stops being serialized as JSON, so the browser never
  // receives its client token.
  it("returns the blob client result untouched", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.handleUpload.mockImplementation(async () => ({
      clientToken: "client-token-abc",
      type: "blob.generate-client-token",
    }));

    const response = await POST(uploadRequest(JSON.stringify(TOKEN_REQUEST)));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      clientToken: "client-token-abc",
      type: "blob.generate-client-token",
    });
  });

  // breaks when: the content-type allowlist widens (SVG/HTML), the size limit moves past 5 MiB, the
  // callback URL loses its path, or the token stops carrying the session user id.
  it("scopes the token to image content types, 5 MiB and the session user", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.handleUpload.mockImplementation(async (options: GenerateTokenOptions) => ({
      clientToken: JSON.stringify(
        await options.onBeforeGenerateToken("avatars/next.png", null, false),
      ),
      type: "blob.generate-client-token",
    }));

    const request = uploadRequest(JSON.stringify(TOKEN_REQUEST));
    const response = await POST(request);
    const body = (await response.json()) as { clientToken: string };

    expect(JSON.parse(body.clientToken)).toEqual({
      allowedContentTypes: ["image/jpeg", "image/png", "image/webp"],
      callbackUrl: CALLBACK_URL,
      maximumSizeInBytes: MAX_FILE_SIZE,
      tokenPayload: JSON.stringify({ userId: USER_ID }),
    });
  });

  // breaks when: the raw body stops being forwarded to the blob client, so the completion callback
  // can never be verified against the request it belongs to.
  it("forwards the parsed body and the incoming request to the blob client", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.handleUpload.mockImplementation(tokenImplementation);

    const request = uploadRequest(JSON.stringify(COMPLETED_REQUEST));
    await POST(request);

    expect(lastHandleUploadOptions().body).toEqual(COMPLETED_REQUEST);
    expect(lastHandleUploadOptions().request).toBe(request);
  });
});

describe("POST /api/blob/upload — request validation", () => {
  // breaks when: the `request.json()` try/catch is removed, so a truncated body surfaces as a 500
  // instead of the documented bad request.
  it("rejects an unparseable body with 400", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });

    const response = await POST(uploadRequest('{"type":'));
    const body = await readErrorBody(response);

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("BAD_REQUEST");
    expect(body.error.message).toBe("Invalid upload request");
    expect(body.error.messageCode).toBe(MessageCode.REQUEST_INVALID);
    expect(mocks.handleUpload).not.toHaveBeenCalled();
    expect(mocks.getSession).not.toHaveBeenCalled();
  });

  // breaks when: the `typeof rawBody !== "object"` guard is dropped, so a primitively-typed JSON
  // body reaches the blob client.
  it("rejects a JSON body that is not an object with 400", async () => {
    for (const body of ["null", "42", '"blob"', "true"]) {
      const response = await POST(uploadRequest(body));
      const error = await readErrorBody(response);

      expect(response.status).toBe(400);
      expect(error.error.message).toBe("Invalid upload request");
    }

    expect(mocks.handleUpload).not.toHaveBeenCalled();
  });

  // breaks when: an unrelated blob-client failure is re-thrown as-is, which turns a client-token
  // problem into a 500 or lets a caller retry forever.
  it("wraps an unrecognised blob-client failure as a bad request", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.handleUpload.mockRejectedValue(new Error("blob store unavailable"));

    const response = await POST(uploadRequest(JSON.stringify(TOKEN_REQUEST)));
    const body = await readErrorBody(response);

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("BAD_REQUEST");
    expect(body.error.message).toBe("Upload authorization failed");
    expect(body.error.requestId).toEqual(expect.any(String));
    expect(JSON.stringify(body)).not.toContain("blob store unavailable");
    expect(mocks.prisma.user.update).not.toHaveBeenCalled();
  });
});

describe("POST /api/blob/upload — upload completed", () => {
  // breaks when: the completion callback stops writing imageKey/image, or scopes the update to a
  // user other than the one carried in the token payload.
  it("writes the uploaded blob onto the session user row", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.prisma.user.findUnique.mockResolvedValue({ imageKey: null });
    mocks.handleUpload.mockImplementation(
      completionImplementation(JSON.stringify({ userId: USER_ID })),
    );

    const response = await POST(uploadRequest(JSON.stringify(COMPLETED_REQUEST)));

    expect(mocks.prisma.user.findUnique).toHaveBeenCalledWith({
      select: { imageKey: true },
      where: { id: USER_ID },
    });
    expect(mocks.prisma.user.update).toHaveBeenCalledWith({
      data: { image: BLOB_URL, imageKey: BLOB_PATHNAME },
      where: { id: USER_ID },
    });
    expect(mocks.del).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      response: "ok",
      type: "blob.upload-completed",
    });
  });

  // breaks when: the old-key delete is dropped, moves before the update, or reads the avatar key of
  // a row other than the token payload's user.
  it("deletes the previous avatar after the row points at the new blob", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.prisma.user.findUnique.mockResolvedValue({ imageKey: PREVIOUS_PATHNAME });
    mocks.handleUpload.mockImplementation(
      completionImplementation(JSON.stringify({ userId: USER_ID })),
    );

    await POST(uploadRequest(JSON.stringify(COMPLETED_REQUEST)));

    expect(mocks.prisma.user.findUnique).toHaveBeenCalledWith({
      select: { imageKey: true },
      where: { id: USER_ID },
    });
    expect(mocks.del).toHaveBeenCalledExactlyOnceWith(PREVIOUS_PATHNAME);
    expect(mocks.del.mock.invocationCallOrder[0]).toBeGreaterThan(
      mocks.prisma.user.update.mock.invocationCallOrder[0] as number,
    );
  });

  // breaks when: the `oldKey !== blob.pathname` guard is dropped, so an overwrite in place deletes
  // the blob the row was just pointed at.
  it("keeps the blob when the previous key is the new key", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.prisma.user.findUnique.mockResolvedValue({ imageKey: BLOB_PATHNAME });
    mocks.handleUpload.mockImplementation(
      completionImplementation(JSON.stringify({ userId: USER_ID })),
    );

    await POST(uploadRequest(JSON.stringify(COMPLETED_REQUEST)));

    expect(mocks.prisma.user.update).toHaveBeenCalledOnce();
    expect(mocks.del).not.toHaveBeenCalled();
  });

  // breaks when: the delete error is no longer caught, so Vercel sees a failed completion callback
  // even though the row already points at the new avatar.
  it("completes the upload when deleting the previous avatar fails", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.prisma.user.findUnique.mockResolvedValue({ imageKey: PREVIOUS_PATHNAME });
    mocks.del.mockRejectedValue(new Error("blob delete rejected"));
    mocks.handleUpload.mockImplementation(
      completionImplementation(JSON.stringify({ userId: USER_ID })),
    );

    const response = await POST(uploadRequest(JSON.stringify(COMPLETED_REQUEST)));

    expect(mocks.del).toHaveBeenCalledExactlyOnceWith(PREVIOUS_PATHNAME);
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ oldKey: PREVIOUS_PATHNAME, userId: USER_ID }),
    );
    await expect(response.json()).resolves.toEqual({
      response: "ok",
      type: "blob.upload-completed",
    });
  });

  // breaks when: the DB error escapes the completion callback, so the upload is reported as failed
  // after it already succeeded, or the error text is put in the response.
  it("completes the upload when the user row update fails", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });
    mocks.prisma.user.findUnique.mockResolvedValue({ imageKey: PREVIOUS_PATHNAME });
    mocks.prisma.user.update.mockRejectedValue(new Error("user row is locked"));
    mocks.handleUpload.mockImplementation(
      completionImplementation(JSON.stringify({ userId: USER_ID })),
    );

    const response = await POST(uploadRequest(JSON.stringify(COMPLETED_REQUEST)));

    expect(mocks.del).not.toHaveBeenCalled();
    expect(mocks.appLogger.error).toHaveBeenCalledTimes(1);
    await expect(response.json()).resolves.toEqual({
      response: "ok",
      type: "blob.upload-completed",
    });
  });

  // breaks when: a missing, malformed or non-uuid userId in the token payload is trusted, so an
  // unattributable upload rewrites some other row (or crashes the callback).
  it("ignores a completion whose token payload names no valid user", async () => {
    const tokenPayloads = [
      undefined,
      null,
      "not-json",
      JSON.stringify({ userId: "not-a-uuid" }),
      JSON.stringify({}),
    ];

    for (const tokenPayload of tokenPayloads) {
      mocks.handleUpload.mockImplementation(completionImplementation(tokenPayload));

      const response = await POST(uploadRequest(JSON.stringify(COMPLETED_REQUEST)));

      expect(response.status).toBe(200);
    }

    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.prisma.user.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.user.update).not.toHaveBeenCalled();
    expect(mocks.del).not.toHaveBeenCalled();
  });
});
