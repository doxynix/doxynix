import { simpleGit } from "simple-git";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { taskLogger } from "@/server/utils/task-logger";

import {
  calculateTeamRoles,
  computeChangeCoupling,
  computeGitChurnHotspots,
} from "./common-metrics";

vi.mock("simple-git", () => ({ simpleGit: vi.fn() }));

vi.mock("@/server/core/app-logger", () => ({ appLogger: { debug: vi.fn(), error: vi.fn() } }));
vi.mock("@/server/utils/task-logger", () => ({
  taskLogger: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warn: vi.fn() },
}));

describe("calculateTeamRoles", () => {
  it("classifies contributors by share of total contributions", () => {
    const roles = calculateTeamRoles([
      { contributions: 60, login: "alice" },
      { contributions: 25, login: "bob" },
      { contributions: 10, login: "charlie" },
      { contributions: 5, login: "dana" },
    ]);

    expect(roles).toEqual([
      { login: "alice", role: "Project Guardian", share: 60 },
      { login: "bob", role: "Key Architect", share: 25 },
      { login: "charlie", role: "Active Maintainer", share: 10 },
      { login: "dana", role: "Contributor", share: 5 },
    ]);
  });

  it("returns empty roles when no contributions exist", () => {
    expect(calculateTeamRoles([])).toEqual([]);
  });
});

describe("computeGitChurnHotspots", () => {
  const gitMock = vi.mocked(simpleGit);

  beforeEach(() => {
    gitMock.mockReset();
    vi.clearAllMocks();
  });

  it("counts recent churn for selected files and normalizes paths", async () => {
    gitMock.mockReturnValue({
      raw: vi.fn().mockResolvedValue("src/server/a.ts\nsrc/server/a.ts\nsrc/shared/util.ts\n"),
    } as any);

    const result = await computeGitChurnHotspots("/tmp/repo", [
      "src/server/a.ts",
      "src/shared/util.ts",
      "src/ignored.ts",
    ]);

    expect(result).toEqual([
      { churnScore: 100, commitsInWindow: 2, path: "src/server/a.ts" },
      { churnScore: 50, commitsInWindow: 1, path: "src/shared/util.ts" },
    ]);
  });

  it("ignores files outside the selected set", async () => {
    gitMock.mockReturnValue({
      raw: vi.fn().mockResolvedValue("src/server/a.ts\nsrc/server/a.ts\nsrc/shared/unrelated.ts\n"),
    } as any);

    const result = await computeGitChurnHotspots("/tmp/repo", ["src/server/a.ts"]);

    expect(result).toEqual([{ churnScore: 100, commitsInWindow: 2, path: "src/server/a.ts" }]);
  });

  it("returns an empty list when git history is unavailable", async () => {
    gitMock.mockReturnValue({
      raw: vi.fn().mockRejectedValue(new Error("git failed")),
    } as any);

    await expect(computeGitChurnHotspots("/tmp/repo", ["src/server/a.ts"])).resolves.toEqual([]);
    expect(taskLogger.warn).toHaveBeenCalledWith(expect.stringContaining("Churn"));
  });
});

describe("computeChangeCoupling", () => {
  const gitMock = vi.mocked(simpleGit);

  beforeEach(() => {
    gitMock.mockReset();
    vi.clearAllMocks();
  });

  it("finds pairs that change together across relevant architecture files", async () => {
    gitMock.mockReturnValue({
      raw: vi
        .fn()
        .mockResolvedValue(
          "--commit--\nsrc/server/a.ts\nsrc/server/b.ts\n--commit--\nsrc/server/a.ts\nsrc/server/c.ts\n--commit--\nsrc/server/a.ts\nsrc/server/b.ts\nsrc/server/c.ts\n",
        ),
    } as any);

    const result = await computeChangeCoupling("/tmp/repo", [
      "src/server/a.ts",
      "src/server/b.ts",
      "src/server/c.ts",
    ]);

    expect(result).toEqual([
      { commits: 2, fromPath: "src/server/a.ts", toPath: "src/server/b.ts" },
      { commits: 2, fromPath: "src/server/a.ts", toPath: "src/server/c.ts" },
    ]);
  });

  it("ignores files outside the selected set", async () => {
    gitMock.mockReturnValue({
      raw: vi
        .fn()
        .mockResolvedValue(
          "--commit--\nsrc/server/a.ts\nsrc/server/b.ts\nsrc/shared/unrelated.ts\n--commit--\nsrc/server/a.ts\nsrc/server/b.ts\nsrc/shared/unrelated.ts\n",
        ),
    } as any);

    const result = await computeChangeCoupling("/tmp/repo", ["src/server/a.ts", "src/server/b.ts"]);

    expect(result).toEqual([
      { commits: 2, fromPath: "src/server/a.ts", toPath: "src/server/b.ts" },
    ]);
  });

  it("does not couple architecture files to docs or other non-architecture files", async () => {
    gitMock.mockReturnValue({
      raw: vi
        .fn()
        .mockResolvedValue(
          "--commit--\nsrc/server/a.ts\ndocs/guide.md\n--commit--\nsrc/server/a.ts\ndocs/guide.md\n",
        ),
    } as any);

    const result = await computeChangeCoupling("/tmp/repo", ["src/server/a.ts", "docs/guide.md"]);

    expect(result).toEqual([]);
  });

  it("returns an empty list when the allowed file set is empty", async () => {
    await expect(computeChangeCoupling("/tmp/repo", [])).resolves.toEqual([]);
  });

  it("returns an empty list and warns when git history is unavailable", async () => {
    gitMock.mockReturnValue({
      raw: vi.fn().mockRejectedValue(new Error("git failed")),
    } as any);

    await expect(
      computeChangeCoupling("/tmp/repo", ["src/server/a.ts", "src/server/b.ts"]),
    ).resolves.toEqual([]);
    expect(taskLogger.warn).toHaveBeenCalledWith(expect.stringContaining("Change coupling"));
  });
});
