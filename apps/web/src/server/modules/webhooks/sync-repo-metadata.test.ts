import { beforeEach, describe, expect, it, vi } from "vitest";

type DebugPayload = {
  affectedRows: number;
  githubId: number;
  msg: string;
  repoName: string;
};

type ErrorPayload = {
  error: string;
  githubId: number;
  msg: string;
};

type UpdateManyArgs = {
  data: {
    defaultBranch: string;
    description: string | null;
    forks: number;
    language: string | null;
    license: string | null;
    name: string;
    openIssues: number;
    owner: string;
    ownerAvatarUrl: string;
    pushedAt: Date | undefined;
    size: number;
    stars: number;
    topics: string[];
    url: string;
    visibility: "PRIVATE" | "PUBLIC";
  };
  where: { githubId: number };
};

const mocks = vi.hoisted(() => ({
  appLogger: {
    debug: vi.fn<(payload: DebugPayload) => void>(),
    error: vi.fn<(payload: ErrorPayload) => void>(),
  },
  updateMany: vi.fn<(args: UpdateManyArgs) => Promise<{ count: number }>>(),
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/db", () => ({
  prisma: { repo: { updateMany: mocks.updateMany } },
}));

import type { WebhookRepository } from "@/server/core/github/github-webhook.types";

import { syncRepoMetadata } from "./sync-repo-metadata";

const GITHUB_ID = 4242;
const TOPICS = ["documentation", "static-analysis"];
const PUSHED_AT = new Date("2025-11-10T18:40:00.000Z");

// Only the fields syncRepoMetadata reads; the cast keeps the fixture free of unused GitHub fields.
type RepoSyncFields = {
  default_branch: string;
  description: string | null;
  forks_count: number;
  full_name: string;
  html_url: string;
  id: number;
  language: string | null;
  license: { name: string; spdx_id: string } | null;
  name: string;
  open_issues_count: number;
  owner: { avatar_url: string; login: string };
  private: boolean;
  pushed_at: number | string | null;
  size: number;
  stargazers_count: number;
  topics: string[];
  visibility: "internal" | "private" | "public" | undefined;
};

function makeRepository(overrides: Partial<RepoSyncFields> = {}): WebhookRepository {
  return {
    default_branch: "main",
    description: "Documentation that stays in sync with the code.",
    forks_count: 12,
    full_name: "ivan/doxynix",
    html_url: "https://github.com/ivan/doxynix",
    id: GITHUB_ID,
    language: "TypeScript",
    license: { name: "MIT License", spdx_id: "MIT" },
    name: "doxynix",
    open_issues_count: 7,
    owner: { avatar_url: "https://avatars.githubusercontent.com/u/4242", login: "ivan" },
    private: false,
    pushed_at: 1_762_800_000,
    size: 4321,
    stargazers_count: 210,
    topics: TOPICS,
    visibility: "public",
    ...overrides,
  } as unknown as WebhookRepository;
}

function lastUpdateArgs(): UpdateManyArgs {
  const call = mocks.updateMany.mock.calls.at(-1);
  if (!call) {
    throw new Error("repo.updateMany was never called");
  }
  return call[0];
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

describe("syncRepoMetadata", () => {
  it("maps a public repository onto the full repo column set", async () => {
    // breaks when: the public/private condition inverts, or a mapped column changes its
    // source field, name or value.
    await syncRepoMetadata(makeRepository());

    expect(mocks.updateMany).toHaveBeenCalledWith({
      data: {
        defaultBranch: "main",
        description: "Documentation that stays in sync with the code.",
        forks: 12,
        language: "TypeScript",
        license: "MIT",
        name: "doxynix",
        openIssues: 7,
        owner: "ivan",
        ownerAvatarUrl: "https://avatars.githubusercontent.com/u/4242",
        pushedAt: PUSHED_AT,
        size: 4321,
        stars: 210,
        topics: TOPICS,
        url: "https://github.com/ivan/doxynix",
        visibility: "PUBLIC",
      },
      where: { githubId: GITHUB_ID },
    });
  });

  it("maps an internal repository to PRIVATE", async () => {
    // breaks when: the `visibility: "internal"` branch stops producing PRIVATE.
    await syncRepoMetadata(makeRepository({ private: true, visibility: "internal" }));

    expect(lastUpdateArgs().data.visibility).toBe("PRIVATE");
  });

  it("maps a private repository to PRIVATE", async () => {
    // breaks when: the initial visibility flips to PUBLIC for a private repo.
    await syncRepoMetadata(makeRepository({ private: true, visibility: "private" }));

    expect(lastUpdateArgs().data.visibility).toBe("PRIVATE");
  });

  it("prefers an explicit public visibility over a true private flag", async () => {
    // breaks when: the `visibility === "public"` operand is dropped from the condition.
    // GitHub never sends this pair; the case pins which field wins when both are present.
    await syncRepoMetadata(makeRepository({ private: true, visibility: "public" }));

    expect(lastUpdateArgs().data.visibility).toBe("PUBLIC");
  });

  it("treats a repository without a visibility as public when private is false", async () => {
    // breaks when: the `!private` fallback is dropped or OR-ed differently.
    await syncRepoMetadata(makeRepository({ private: false, visibility: undefined }));

    expect(lastUpdateArgs().data.visibility).toBe("PUBLIC");
  });

  it("falls back to the license name when GitHub reports NOASSERTION", async () => {
    // breaks when: the spdx_id/name ternary inverts or NOASSERTION stops being special.
    await syncRepoMetadata(
      makeRepository({ license: { name: "MIT License", spdx_id: "NOASSERTION" } }),
    );

    expect(lastUpdateArgs().data.license).toBe("MIT License");
  });

  it("maps a missing license to null", async () => {
    // breaks when: the missing-license branch throws instead of writing null.
    await syncRepoMetadata(makeRepository({ license: null }));

    expect(lastUpdateArgs().data.license).toBeNull();
  });

  it("reads pushed_at given as unix seconds", async () => {
    // breaks when: the seconds-to-milliseconds conversion is dropped or changed.
    await syncRepoMetadata(makeRepository({ pushed_at: 1_762_800_000 }));

    expect(lastUpdateArgs().data.pushedAt).toStrictEqual(new Date("2025-11-10T18:40:00.000Z"));
  });

  it("reads pushed_at given as an ISO string", async () => {
    // breaks when: the string branch is routed through the seconds conversion or removed.
    await syncRepoMetadata(makeRepository({ pushed_at: "2025-11-10T18:40:00.000Z" }));

    expect(lastUpdateArgs().data.pushedAt).toStrictEqual(new Date("2025-11-10T18:40:00.000Z"));
  });

  it("leaves pushedAt unset when pushed_at is null", async () => {
    // breaks when: the null guard is removed and the epoch is written instead.
    await syncRepoMetadata(makeRepository({ pushed_at: null }));

    expect(lastUpdateArgs().data.pushedAt).toBeUndefined();
  });

  it("truncates a description longer than 1000 characters to exactly 1000", async () => {
    // breaks when: the slice boundary moves or the slice is dropped.
    await syncRepoMetadata(makeRepository({ description: "a".repeat(1001) }));

    expect(lastUpdateArgs().data.description).toBe("a".repeat(1000));
  });

  it("keeps a null description as null", async () => {
    // breaks when: the optional chain or the null fallback is removed.
    await syncRepoMetadata(makeRepository({ description: null }));

    expect(lastUpdateArgs().data.description).toBeNull();
  });

  it("logs the synced repo only when the update matched a row", async () => {
    // breaks when: the debug log drops a field or loses its affected-row guard.
    mocks.updateMany.mockResolvedValue({ count: 3 });

    await syncRepoMetadata(makeRepository());

    expect(mocks.appLogger.debug).toHaveBeenCalledWith({
      affectedRows: 3,
      githubId: GITHUB_ID,
      msg: "repo_metadata_opportunistically_synced",
      repoName: "ivan/doxynix",
    });
  });

  it("stays quiet when no repo row matched", async () => {
    // breaks when: the count guard is loosened to always log.
    mocks.updateMany.mockResolvedValue({ count: 0 });

    await syncRepoMetadata(makeRepository());

    expect(mocks.appLogger.debug).not.toHaveBeenCalled();
  });

  it("logs an Error rejection and resolves", async () => {
    // breaks when: the try/catch is removed, so the rejection escapes the handler.
    mocks.updateMany.mockRejectedValue(new Error("database is down"));

    await expect(syncRepoMetadata(makeRepository())).resolves.toBeUndefined();
    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      error: "database is down",
      githubId: GITHUB_ID,
      msg: "failed_to_sync_repo_metadata",
    });
  });

  it("stringifies a non-Error rejection and resolves", async () => {
    // breaks when: the instanceof narrowing is forced on, losing the thrown value.
    mocks.updateMany.mockRejectedValue("database is down");

    await expect(syncRepoMetadata(makeRepository())).resolves.toBeUndefined();
    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      error: "database is down",
      githubId: GITHUB_ID,
      msg: "failed_to_sync_repo_metadata",
    });
  });
});
