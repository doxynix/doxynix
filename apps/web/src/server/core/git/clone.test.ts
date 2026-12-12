import fs from "node:fs/promises";

import type { Repo } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGit = {
  clone: vi.fn().mockResolvedValue(undefined),
  cwd: vi.fn().mockResolvedValue(undefined),
};

vi.mock("node:fs/promises", () => ({
  default: { mkdir: vi.fn(), rm: vi.fn() },
}));

vi.mock("simple-git", () => ({ simpleGit: () => mockGit }));

vi.mock("@/server/utils/task-logger", () => ({
  taskLogger: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}));

vi.mock("./parse-url", () => ({
  parseGitUrl: () => ({ full_name: "doxynix/app", resource: "github.com" }),
}));

import { taskLogger } from "@/server/utils/task-logger";

import { cloneRepository, shouldUseCache } from "./clone";

describe("git utilities — Security & Performance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("1. cloneRepository security token masking", () => {
    const repo = {
      defaultBranch: "main",
      name: "app",
      owner: "doxynix",
      url: "https://github.com",
    } as Repo;

    it("masks secret tokens in error outputs to prevent credential leak in logs", async () => {
      const secretToken = "ghp_super_secret_token_12345";

      mockGit.clone.mockRejectedValueOnce(
        new Error(`fatal: Auth failed for https://x-access-token:${secretToken}@github.com`),
      );

      await expect(cloneRepository(repo, secretToken, "/tmp/dir")).rejects.toThrow(
        "Failed to clone repository: fatal: Auth failed for https://x-access-token:***@github.com",
      );
    });

    it("injects base64 basic auth header into git clone options when token is present", async () => {
      const token = "ghp_token123";
      const expectedAuth = Buffer.from(`x-access-token:${token}`).toString("base64");

      await cloneRepository(repo, token, "/tmp/dir");

      expect(mockGit.clone).toHaveBeenCalledWith(
        "https://github.com/doxynix/app.git",
        "/tmp/dir",
        expect.arrayContaining(["-c", `http.extraheader=Authorization: Basic ${expectedAuth}`]),
      );
    });

    // breaks when: the low-speed guard is dropped and a hung transfer keeps the worker busy forever.
    it("aborts a stalled transfer with git's own low-speed guard", async () => {
      await cloneRepository(repo, null, "/tmp/dir");

      expect(mockGit.clone).toHaveBeenCalledWith("https://github.com/doxynix/app.git", "/tmp/dir", [
        "--filter=blob:none",
        "--single-branch",
        "--branch",
        "main",
        "--no-tags",
        "-c",
        "http.lowSpeedLimit=1000",
        "-c",
        "http.lowSpeedTime=60",
      ]);
    });

    it("clones the default branch with no credential header when no token is available", async () => {
      // breaks when: a null token is still sent as an empty Authorization header.
      await cloneRepository(repo, null, "/tmp/dir");

      expect(mockGit.clone).toHaveBeenCalledWith("https://github.com/doxynix/app.git", "/tmp/dir", [
        "--filter=blob:none",
        "--single-branch",
        "--branch",
        "main",
        "--no-tags",
        "-c",
        "http.lowSpeedLimit=1000",
        "-c",
        "http.lowSpeedTime=60",
      ]);
      expect(mockGit.cwd).toHaveBeenCalledWith("/tmp/dir");
      expect(taskLogger.success).toHaveBeenCalledWith(
        "Git: Repository cloned to local worker storage",
      );
      expect(taskLogger.error).not.toHaveBeenCalled();
    });

    it("clones the explicitly requested branch instead of the repository default", async () => {
      // breaks when: selectedBranch is ignored and the default branch is always cloned.
      await cloneRepository(repo, undefined, "/tmp/dir", "release/2.0");

      expect(mockGit.clone).toHaveBeenCalledWith("https://github.com/doxynix/app.git", "/tmp/dir", [
        "--filter=blob:none",
        "--single-branch",
        "--branch",
        "release/2.0",
        "--no-tags",
        "-c",
        "http.lowSpeedLimit=1000",
        "-c",
        "http.lowSpeedTime=60",
      ]);
    });

    it("removes the target directory and keeps the cause when the clone fails", async () => {
      // breaks when: a failed clone leaves a half-written directory behind.
      const failure = new Error("network down");
      mockGit.clone.mockRejectedValueOnce(failure);

      await expect(cloneRepository(repo, null, "/tmp/dir")).rejects.toMatchObject({
        cause: failure,
        message: "Failed to clone repository: network down",
      });

      const rm = vi.mocked(fs.rm);
      const mkdir = vi.mocked(fs.mkdir);
      expect(rm).toHaveBeenCalledTimes(2);
      expect(rm).toHaveBeenLastCalledWith("/tmp/dir", { force: true, recursive: true });
      expect(rm.mock.invocationCallOrder[0]!).toBeLessThan(mkdir.mock.invocationCallOrder[0]!);
      expect(mkdir.mock.invocationCallOrder[0]!).toBeLessThan(rm.mock.invocationCallOrder[1]!);
      expect(taskLogger.success).not.toHaveBeenCalled();
      expect(taskLogger.error).toHaveBeenCalledWith("Git: Clone failed. network down");
    });

    it("stringifies a non-Error rejection without trying to redact an absent token", async () => {
      // breaks when: a thrown string crashes the formatter or gets replaced by "undefined".
      mockGit.clone.mockRejectedValueOnce("remote hung up");

      await expect(cloneRepository(repo, undefined, "/tmp/dir")).rejects.toThrow(
        "Failed to clone repository: remote hung up",
      );
      expect(taskLogger.error).toHaveBeenCalledWith("Git: Clone failed. remote hung up");
    });
  });

  describe("2. shouldUseCache (Analysis caching matrix)", () => {
    it("returns true when SHAs match and forceRefresh is not true", () => {
      const result = shouldUseCache({
        currentSha: "sha-123",
        forceRefresh: false,
        lastSuccessfulSha: "sha-123",
      });

      expect(result).toBe(true);
    });

    it("returns false when SHAs match but forceRefresh is explicitly enabled", () => {
      const result = shouldUseCache({
        currentSha: "sha-123",
        forceRefresh: true,
        lastSuccessfulSha: "sha-123",
      });

      expect(result).toBe(false);
    });

    it("returns false when SHAs are completely different", () => {
      const result = shouldUseCache({
        currentSha: "sha-new",
        forceRefresh: false,
        lastSuccessfulSha: "sha-old",
      });

      expect(result).toBe(false);
    });
  });
});
