import { describe, expect, it } from "vitest";

import { REDIS_CONFIG } from "./redis";

describe("REDIS_CONFIG", () => {
  describe("keys", () => {
    it("should build a file action key from user, action and path", () => {
      expect(REDIS_CONFIG.keys.fileAction("user-1", "docs/readme.md", "quick-file-audit")).toBe(
        "file-result:user-1:quick-file-audit:docs/readme.md",
      );
    });

    it("should build a fix result key", () => {
      expect(REDIS_CONFIG.keys.fixResult("fix-9")).toBe("fix-result:fix-9");
    });

    it("should build a pr staging key from user and repo", () => {
      expect(REDIS_CONFIG.keys.prStaging("user-1", "repo-7")).toBe("pr-stage:user-1:repo-7");
    });
  });

  describe("rate limit", () => {
    it("should expose the shared bucket names", () => {
      expect(REDIS_CONFIG.rateLimit.docsChatGlobal).toBe("global");
      expect(REDIS_CONFIG.rateLimit.llmTpm).toBe("global-llm-tpm");
    });

    it("should build an email and ip identifier", () => {
      expect(REDIS_CONFIG.rateLimit.emailAndIp("a@b.test", "203.0.113.0")).toBe(
        "a@b.test:203.0.113.0",
      );
    });

    it("should prefix ip and user identifiers with their bucket kind", () => {
      expect(REDIS_CONFIG.rateLimit.ip("203.0.113.0")).toBe("ip:203.0.113.0");
      expect(REDIS_CONFIG.rateLimit.user("user-1")).toBe("user:user-1");
    });

    it("should key a token bucket by the last 16 characters", () => {
      expect(REDIS_CONFIG.rateLimit.userToken("pfx-ABCDEFGHIJKLMNOP")).toBe(
        "user:ABCDEFGHIJKLMNOP",
      );
    });
  });

  describe("ttl", () => {
    it("should keep long-lived results for a day and fix results for an hour", () => {
      expect(REDIS_CONFIG.ttl.fileAction).toBe(86_400);
      expect(REDIS_CONFIG.ttl.prStaging).toBe(86_400);
      expect(REDIS_CONFIG.ttl.fixResult).toBe(3600);
    });
  });
});
