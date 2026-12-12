import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FileActionPreviewResult } from "./redis.types";

const {
  del,
  exec,
  expire,
  get,
  getdel,
  hdel,
  hgetall,
  hlen,
  hset,
  incr,
  loggerError,
  pipelineDel,
  set,
} = vi.hoisted(() => ({
  del: vi.fn(),
  exec: vi.fn(),
  expire: vi.fn(),
  get: vi.fn(),
  getdel: vi.fn(),
  hdel: vi.fn(),
  hgetall: vi.fn(),
  hlen: vi.fn(),
  hset: vi.fn(),
  incr: vi.fn(),
  loggerError: vi.fn(),
  pipelineDel: vi.fn(),
  set: vi.fn(),
}));

vi.mock("@upstash/redis", () => ({
  Redis: {
    fromEnv: () => ({
      del,
      get,
      getdel,
      hgetall,
      pipeline: () => ({ del: pipelineDel, exec, expire, hdel, hlen, hset, incr }),
      set,
    }),
  },
}));

vi.mock("./app-logger", () => ({
  appLogger: { error: loggerError, info: vi.fn(), warn: vi.fn() },
}));

import { redisService } from "./redis";

const OUTAGE = new Error("Failed to parse URL from /pipeline");

function healthy() {
  vi.clearAllMocks();
  del.mockResolvedValue(1);
  exec.mockResolvedValue([]);
  expire.mockResolvedValue(1);
  get.mockResolvedValue(null);
  getdel.mockResolvedValue(null);
  hdel.mockResolvedValue(1);
  hgetall.mockResolvedValue({});
  hlen.mockResolvedValue(0);
  hset.mockResolvedValue(1);
  incr.mockResolvedValue(1);
  set.mockResolvedValue("OK");
}

// The asymmetry is the whole point: a failed read is a cache miss, a failed write is a real fault.
// `delete` rethrows so `revokeSessions` records that Redis still serves a session the database revoked.
describe("authStorage when Redis is unreachable", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    del.mockRejectedValue(OUTAGE);
    exec.mockRejectedValue(OUTAGE);
    get.mockRejectedValue(OUTAGE);
    getdel.mockRejectedValue(OUTAGE);
    set.mockRejectedValue(OUTAGE);
  });

  it("resolves a read to a miss instead of throwing, so the declared fallback is reachable", async () => {
    await expect(redisService.authStorage.get("session:abc")).resolves.toBeNull();
    await expect(redisService.authStorage.getAndDelete("session:abc")).resolves.toBeNull();
  });

  it("propagates a failed delete, leaving the cache mismatch visible to the operator", async () => {
    await expect(redisService.authStorage.delete("session:abc")).rejects.toThrow(OUTAGE);
    await expect(redisService.authStorage.deleteMany(["session:abc"])).rejects.toThrow(OUTAGE);
  });

  it("propagates a failed write, since an uncached session cannot be read back", async () => {
    await expect(redisService.authStorage.set("session:abc", "value")).rejects.toThrow(OUTAGE);
  });

  it("returns the increment fallback of 0 when the pipeline fails", async () => {
    await expect(redisService.authStorage.increment("signin:abc", 60)).resolves.toBe(0);

    expect(loggerError).toHaveBeenCalledWith({
      error: OUTAGE.message,
      key: "signin:abc",
      msg: "Redis secondaryStorage increment error",
    });
  });
});

describe("authStorage when Redis is healthy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    del.mockResolvedValue(1);
    exec.mockResolvedValue([[null, 1]]);
    get.mockResolvedValue('{"ok":true}');
    getdel.mockResolvedValue('{"ok":true}');
    set.mockResolvedValue("OK");
  });

  it("returns the cached value as a string and deletes without throwing", async () => {
    await expect(redisService.authStorage.get("session:abc")).resolves.toBe('{"ok":true}');
    await expect(redisService.authStorage.delete("session:abc")).resolves.toBeUndefined();

    expect(del).toHaveBeenCalledWith("session:abc");
  });

  it("deletes a token batch in one pipeline", async () => {
    await expect(
      redisService.authStorage.deleteMany(["token-a", "token-b"]),
    ).resolves.toBeUndefined();

    expect(pipelineDel.mock.calls).toStrictEqual([["token-a"], ["token-b"]]);
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("skips the round trip for an empty batch", async () => {
    await expect(redisService.authStorage.deleteMany([])).resolves.toBeUndefined();

    expect(exec).not.toHaveBeenCalled();
  });

  it("reports a miss as null rather than as an error", async () => {
    get.mockResolvedValue(null);

    await expect(redisService.authStorage.get("session:absent")).resolves.toBeNull();
  });

  it("stringifies a cached object so the session store only ever sees a string", async () => {
    get.mockResolvedValue({ ok: true });

    await expect(redisService.authStorage.get("session:abc")).resolves.toBe('{"ok":true}');
  });

  it("returns the stringified value from getAndDelete, or null for a miss", async () => {
    getdel.mockResolvedValueOnce('{"stored":true}');
    getdel.mockResolvedValueOnce({ stored: true });
    getdel.mockResolvedValueOnce(null);

    await expect(redisService.authStorage.getAndDelete("session:abc")).resolves.toBe(
      '{"stored":true}',
    );
    await expect(redisService.authStorage.getAndDelete("session:abc")).resolves.toBe(
      '{"stored":true}',
    );
    await expect(redisService.authStorage.getAndDelete("session:abc")).resolves.toBeNull();

    expect(getdel).toHaveBeenCalledWith("session:abc");
  });

  it("sets a TTL only when one is given", async () => {
    await redisService.authStorage.set("session:abc", "plain");
    await redisService.authStorage.set("session:def", { userId: "u1" }, 60);

    expect(set.mock.calls).toStrictEqual([
      ["session:abc", "plain"],
      ["session:def", '{"userId":"u1"}', { ex: 60 }],
    ]);
  });

  it("increments and refreshes the TTL in one pipeline", async () => {
    exec.mockResolvedValue([3, 1]);

    await expect(redisService.authStorage.increment("signin:abc", 60)).resolves.toBe(3);

    expect(incr).toHaveBeenCalledWith("signin:abc");
    expect(expire).toHaveBeenCalledWith("signin:abc", 60);
    expect(exec).toHaveBeenCalledTimes(1);
  });
});

describe("safeRedis fallback cursor", () => {
  beforeEach(() => {
    healthy();
    get.mockRejectedValue(OUTAGE);
  });

  it("logs the failing call's msg and meta before returning its fallback", async () => {
    await expect(redisService.fileActions.get("u1", "/src/a.ts", "quick-file-audit")).resolves.toBe(
      null,
    );

    expect(loggerError).toHaveBeenCalledWith({
      error: OUTAGE.message,
      msg: "Redis fileActions.get failed",
      path: "/src/a.ts",
      userId: "u1",
    });
  });

  it("stringifies a non-Error rejection for the log", async () => {
    hgetall.mockRejectedValue("socket hang up");

    await expect(redisService.staging.getAll("u1", "repo-1")).resolves.toStrictEqual([]);

    expect(loggerError).toHaveBeenCalledWith({
      error: "socket hang up",
      msg: "Redis staging.getAll failed",
      repoId: "repo-1",
      userId: "u1",
    });
  });
});

describe("fileActions", () => {
  const DATA = { content: "cached preview" } as unknown as FileActionPreviewResult;

  beforeEach(healthy);

  it("reads the exact userId/action/path key and distinguishes a hit from a miss", async () => {
    await expect(
      redisService.fileActions.get("u1", "/a.md", "document-file-preview"),
    ).resolves.toBeNull();
    expect(get).toHaveBeenCalledWith("file-result:u1:document-file-preview:/a.md");

    get.mockResolvedValue(DATA);

    await expect(
      redisService.fileActions.get("u1", "/a.md", "document-file-preview"),
    ).resolves.toBe(DATA);
  });

  it("writes the exact key with the configured 24h TTL", async () => {
    await redisService.fileActions.set("u1", "/a.md", "quick-file-audit", DATA);

    expect(set).toHaveBeenCalledWith("file-result:u1:quick-file-audit:/a.md", DATA, {
      ex: 86_400,
    });
  });

  it("propagates a failed write so the caller does not believe the preview is cached", async () => {
    set.mockRejectedValue(OUTAGE);

    await expect(
      redisService.fileActions.set("u1", "/a.md", "quick-file-audit", DATA),
    ).rejects.toThrow(OUTAGE);
  });
});

describe("fixes", () => {
  beforeEach(healthy);

  it("reads and writes the fix-result key with the configured 1h TTL", async () => {
    await expect(redisService.fixes.get("fix-9")).resolves.toBeNull();
    expect(get).toHaveBeenCalledWith("fix-result:fix-9");

    await redisService.fixes.set("fix-9", { patch: "diff" });

    expect(set).toHaveBeenCalledWith("fix-result:fix-9", { patch: "diff" }, { ex: 3600 });
  });

  // breaks when: the declared fallback stops being null, so a cache outage surfaces as undefined.
  it("treats a failed fix lookup as a miss so the patch is simply regenerated", async () => {
    get.mockRejectedValue(OUTAGE);

    await expect(redisService.fixes.get("fix-9")).resolves.toBeNull();
  });

  it("propagates a failed fix write so a patch is never reported as stored", async () => {
    set.mockRejectedValue(OUTAGE);

    await expect(redisService.fixes.set("fix-9", { patch: "diff" })).rejects.toThrow(OUTAGE);
  });
});

describe("staging", () => {
  const KEY = "pr-stage:u1:repo-1";

  beforeEach(healthy);

  it("adds every entry in one pipeline and returns the resulting hash size", async () => {
    exec.mockResolvedValue([1, 1, 3]);

    await expect(
      redisService.staging.addFiles("u1", "repo-1", { "a.ts": "A", "b.ts": "B" }),
    ).resolves.toBe(3);

    expect(hset).toHaveBeenCalledWith(KEY, { "a.ts": "A", "b.ts": "B" });
    expect(expire).toHaveBeenCalledWith(KEY, 86_400);
    expect(hlen).toHaveBeenCalledWith(KEY);
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("propagates a failed staging write instead of reporting an empty staging area", async () => {
    exec.mockRejectedValue(OUTAGE);

    await expect(redisService.staging.addFiles("u1", "repo-1", { "a.ts": "A" })).rejects.toThrow(
      OUTAGE,
    );
  });

  it("clears the exact staging key", async () => {
    await redisService.staging.clear("u1", "repo-1");

    expect(del).toHaveBeenCalledWith(KEY);
  });

  it("propagates a failed clear so a revoked staging area cannot look empty", async () => {
    del.mockRejectedValue(OUTAGE);

    await expect(redisService.staging.clear("u1", "repo-1")).rejects.toThrow(OUTAGE);
  });

  it("returns no staged files for a missing or empty hash", async () => {
    await expect(redisService.staging.getAll("u1", "repo-1")).resolves.toStrictEqual([]);

    hgetall.mockResolvedValue({});
    await expect(redisService.staging.getAll("u1", "repo-1")).resolves.toStrictEqual([]);

    expect(hgetall).toHaveBeenCalledWith(KEY);
  });

  it("maps the staging hash into ordered staged files", async () => {
    hgetall.mockResolvedValue({ "a.ts": "A", "b.ts": "B" });

    await expect(redisService.staging.getAll("u1", "repo-1")).resolves.toStrictEqual([
      { content: "A", filePath: "a.ts" },
      { content: "B", filePath: "b.ts" },
    ]);
  });

  it("falls back to an empty staging area when the read fails", async () => {
    hgetall.mockRejectedValue(OUTAGE);

    await expect(redisService.staging.getAll("u1", "repo-1")).resolves.toStrictEqual([]);
  });

  it("removes one file and reports how many remain", async () => {
    exec.mockResolvedValue([1, 2]);

    await expect(redisService.staging.removeFile("u1", "repo-1", "a.ts")).resolves.toBe(2);

    expect(hdel).toHaveBeenCalledWith(KEY, "a.ts");
    expect(hlen).toHaveBeenCalledWith(KEY);
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("propagates a failed removal so a revoked path cannot look staged", async () => {
    exec.mockRejectedValue(OUTAGE);

    await expect(redisService.staging.removeFile("u1", "repo-1", "a.ts")).rejects.toThrow(OUTAGE);
  });
});
