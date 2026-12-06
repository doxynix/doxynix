import type { RepoId, UserId, WorkspaceId } from "@doxynix/shared";
import { MAX_PAGE, PublicRepoSchema, Status, Visibility } from "@doxynix/shared";
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";
import { repoPublicSelect } from "@/server/modules/repos/repo.mapper";
import { repoService } from "@/server/modules/repos/repo.service";
import { clampPage, getPaginationMeta, PaginationSchema } from "@/server/utils/pagination";

const parseUrlMock = vi.hoisted(() => vi.fn());
const getRepoInfoMock = vi.hoisted(() => vi.fn());
const getEntitlementMock = vi.hoisted(() => vi.fn());
const assertPlanFeatureMock = vi.hoisted(() => vi.fn());
const publishMock = vi.hoisted(() => vi.fn());

const authErrorRef = vi.hoisted(() => {
  const GitHubAuthRequiredError = class extends Error {};
  return { GitHubAuthRequiredError };
});

vi.mock("@/server/core/github/github-client", () => ({
  GitHubAuthRequiredError: authErrorRef.GitHubAuthRequiredError,
  parseUrl: parseUrlMock,
}));
vi.mock("@/server/core/github/github-api", () => ({ getRepoInfo: getRepoInfoMock }));
vi.mock("@/server/core/entitlements", () => ({
  assertPlanFeature: assertPlanFeatureMock,
  getWorkspaceEntitlement: getEntitlementMock,
}));
vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: () => ({ publish: publishMock }) },
}));

function buildSearchClause(term: string) {
  return {
    OR: [
      { name: { contains: term, mode: "insensitive" } },
      { owner: { contains: term, mode: "insensitive" } },
      { description: { contains: term, mode: "insensitive" } },
    ],
  };
}

const NEW_STATUS_FILTER = {
  OR: [{ analyses: { none: {} } }, { analyses: { some: { status: Status.NEW } } }],
};

describe("repoService.buildWhereClause", () => {
  describe("no filters", () => {
    it("should return an empty object when no filters are provided", () => {
      expect(repoService.buildWhereClause({})).toEqual({});
    });

    it("should return an empty object when every filter is explicitly undefined", () => {
      expect(
        repoService.buildWhereClause({
          owner: undefined,
          search: undefined,
          status: undefined,
          visibility: undefined,
        }),
      ).toEqual({});
    });
  });

  describe("owner", () => {
    it("should pass owner through so citext handles case-insensitivity", () => {
      expect(repoService.buildWhereClause({ owner: "acme" })).toEqual({
        owner: "acme",
      });
    });

    it("should trim surrounding whitespace from owner", () => {
      expect(repoService.buildWhereClause({ owner: "  acme  " })).toEqual({
        owner: "acme",
      });
    });

    it("should drop an owner that is whitespace only", () => {
      expect(repoService.buildWhereClause({ owner: "   " })).toEqual({});
    });

    it("should drop an empty owner string", () => {
      expect(repoService.buildWhereClause({ owner: "" })).toEqual({});
    });

    it("should preserve owner casing rather than lowercasing it", () => {
      expect(repoService.buildWhereClause({ owner: "AcMe" })).toEqual({
        owner: "AcMe",
      });
    });
  });

  describe("status", () => {
    it("should emit the special no-analyses OR some-NEW filter for Status.NEW", () => {
      expect(repoService.buildWhereClause({ status: Status.NEW })).toEqual(NEW_STATUS_FILTER);
    });

    it.each([Status.DONE, Status.FAILED, Status.PENDING])(
      "should emit a plain analyses.some filter for Status.%s",
      (status) => {
        expect(repoService.buildWhereClause({ status })).toEqual({
          analyses: { some: { status } },
        });
      },
    );

    it("should not emit a status key when status is omitted", () => {
      expect(repoService.buildWhereClause({ owner: "acme" })).not.toHaveProperty("analyses");
      expect(repoService.buildWhereClause({})).not.toHaveProperty("analyses");
    });
  });

  describe("visibility", () => {
    it.each([Visibility.PRIVATE, Visibility.PUBLIC])(
      "should pass visibility %s straight through",
      (visibility) => {
        expect(repoService.buildWhereClause({ visibility })).toEqual({ visibility });
      },
    );

    it("should not emit a visibility key when omitted", () => {
      expect(repoService.buildWhereClause({})).not.toHaveProperty("visibility");
    });
  });

  describe("search", () => {
    it("should yield only the raw filter for a single-word search", () => {
      expect(repoService.buildWhereClause({ search: "React" })).toEqual(buildSearchClause("react"));
    });

    it("should trim and lowercase a single-word search", () => {
      expect(repoService.buildWhereClause({ search: "  ReAcT  " })).toEqual(
        buildSearchClause("react"),
      );
    });

    it("should yield OR[raw, tokenised] for a multi-word search", () => {
      expect(repoService.buildWhereClause({ search: "  React Query  " })).toEqual({
        OR: [
          buildSearchClause("react query"),
          { AND: [buildSearchClause("react"), buildSearchClause("query")] },
        ],
      });
    });

    it("should tokenise on hyphens and slashes and keep the raw term", () => {
      expect(repoService.buildWhereClause({ search: "@tanstack/react-query" })).toEqual({
        OR: [
          buildSearchClause("@tanstack/react-query"),
          {
            AND: [
              buildSearchClause("tanstack"),
              buildSearchClause("react"),
              buildSearchClause("query"),
            ],
          },
        ],
      });
    });

    it("should deduplicate repeated tokens", () => {
      expect(repoService.buildWhereClause({ search: "react react query" })).toEqual({
        OR: [
          buildSearchClause("react react query"),
          { AND: [buildSearchClause("react"), buildSearchClause("query")] },
        ],
      });
    });

    it("should return an empty object for a whitespace-only search", () => {
      expect(repoService.buildWhereClause({ search: "   " })).toEqual({});
    });

    it("should return an empty object for an empty search string", () => {
      expect(repoService.buildWhereClause({ search: "" })).toEqual({});
    });

    it("should keep the surviving token when the raw search has sub-2-char words", () => {
      expect(repoService.buildWhereClause({ search: "a react" })).toEqual({
        OR: [buildSearchClause("a react"), { AND: [buildSearchClause("react")] }],
      });
    });

    it("should fall back to the literal phrase when every token is sub-2-char", () => {
      expect(repoService.buildWhereClause({ search: "a b" })).toEqual(buildSearchClause("a b"));
    });
  });

  describe("status composed with search (both constraints survive)", () => {
    it("should keep the Status.NEW filter when combined with a single-word search", () => {
      expect(repoService.buildWhereClause({ search: "react", status: Status.NEW })).toEqual({
        AND: [NEW_STATUS_FILTER, buildSearchClause("react")],
      });
    });

    it("should keep the Status.NEW filter when combined with a multi-word search", () => {
      expect(repoService.buildWhereClause({ search: "react query", status: Status.NEW })).toEqual({
        AND: [
          NEW_STATUS_FILTER,
          {
            OR: [
              buildSearchClause("react query"),
              { AND: [buildSearchClause("react"), buildSearchClause("query")] },
            ],
          },
        ],
      });
    });

    it("should keep a non-NEW status filter when combined with a search", () => {
      expect(repoService.buildWhereClause({ search: "react", status: Status.DONE })).toEqual({
        AND: [{ analyses: { some: { status: Status.DONE } } }, buildSearchClause("react")],
      });
    });
  });

  describe("combinations", () => {
    it("should combine owner, visibility, a non-NEW status and a multi-word search", () => {
      expect(
        repoService.buildWhereClause({
          owner: "  AcMe  ",
          search: "  React Query  ",
          status: Status.DONE,
          visibility: Visibility.PUBLIC,
        }),
      ).toEqual({
        AND: [
          { visibility: Visibility.PUBLIC },
          { owner: "AcMe" },
          { analyses: { some: { status: Status.DONE } } },
          {
            OR: [
              buildSearchClause("react query"),
              { AND: [buildSearchClause("react"), buildSearchClause("query")] },
            ],
          },
        ],
      });
    });

    it("should combine owner and the Status.NEW special filter", () => {
      expect(repoService.buildWhereClause({ owner: "acme", status: Status.NEW })).toEqual({
        AND: [{ owner: "acme" }, NEW_STATUS_FILTER],
      });
    });

    it("should not nest the fragments under AND when only one filter is present", () => {
      expect(repoService.buildWhereClause({ status: Status.NEW })).not.toHaveProperty("AND");
      expect(repoService.buildWhereClause({ owner: "acme" })).not.toHaveProperty("AND");
      expect(repoService.buildWhereClause({ search: "react" })).not.toHaveProperty("AND");
      expect(repoService.buildWhereClause({})).not.toHaveProperty("AND");
    });
  });
});

function createRepoDbMock(rows: unknown[] = [], first: unknown = null) {
  const count = vi.fn().mockResolvedValue(0);
  const findFirst = vi.fn().mockResolvedValue(first);
  const findMany = vi.fn().mockResolvedValue(rows);

  const db = { repo: { count, findFirst, findMany } } as unknown as DbClient;

  return { count, db, findFirst, findMany };
}

function makeRepoRecord(overrides?: Record<string, unknown>) {
  return {
    createdAt: new Date("2025-01-01"),
    defaultBranch: "main",
    description: "A test repo",
    forks: 7,
    githubCreatedAt: new Date("2024-01-01"),
    githubId: 12_345,
    id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
    language: "TypeScript",
    license: "MIT",
    name: "test-repo",
    openIssues: 3,
    owner: "test-owner",
    ownerAvatarUrl: null,
    pushedAt: new Date("2025-01-15"),
    size: 1024,
    stars: 42,
    topics: ["test"],
    updatedAt: new Date("2025-01-15"),
    url: "https://github.com/test-owner/test-repo",
    userId: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d",
    visibility: Visibility.PUBLIC,
    ...overrides,
  };
}

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a71" as WorkspaceId;
const REPO_INPUT = {
  limit: 10,
  sortBy: "updatedAt",
  sortOrder: "desc",
} as const;

describe("clampPage", () => {
  it("should return the first page for a missing or null cursor", () => {
    expect(clampPage(undefined)).toBe(1);
    expect(clampPage(null)).toBe(1);
  });

  it.each([0, 1, -1, -1_000_000])("should return %i unchanged when it is a valid page", (page) => {
    expect(clampPage(page)).toBe(Math.max(1, page));
  });

  it("should clamp non-positive pages up to the first page", () => {
    expect(clampPage(0)).toBe(1);
    expect(clampPage(-1)).toBe(1);
    expect(clampPage(-999_999)).toBe(1);
  });

  it("should keep a page inside the range untouched", () => {
    expect(clampPage(2)).toBe(2);
    expect(clampPage(MAX_PAGE)).toBe(MAX_PAGE);
  });

  it("should clamp a page above the cap down to the cap", () => {
    expect(clampPage(MAX_PAGE + 1)).toBe(MAX_PAGE);
    expect(clampPage(Number.MAX_SAFE_INTEGER)).toBe(MAX_PAGE);
  });

  it("should never advertise a page that clampPage would refuse", () => {
    // The count is capped at MAX_PAGE * limit, so totalPages must land exactly on MAX_PAGE.
    // With a `+ 1` in the cap it came out at 101 and the pager rendered a dead link.
    const limit = 20;
    const meta = getPaginationMeta({
      filteredCount: MAX_PAGE * limit,
      limit,
      page: 1,
      totalCount: MAX_PAGE * limit,
    });

    expect(meta.totalPages).toBe(MAX_PAGE);
    expect(clampPage(meta.totalPages)).toBe(meta.totalPages);
  });

  it("should accept an out-of-range page and leave the clamping to clampPage", () => {
    expect(PaginationSchema.safeParse({ cursor: MAX_PAGE }).success).toBe(true);

    const far = PaginationSchema.parse({ page: Number.MAX_SAFE_INTEGER });
    expect(clampPage(far.page)).toBe(MAX_PAGE);
  });
});

describe("repoService.getAll page clamping", () => {
  it.each([
    { expectedSkip: 0, label: "zero", page: 0 },
    { expectedSkip: 0, label: "one", page: 1 },
    { expectedSkip: 0, label: "negative", page: -5 },
    { expectedSkip: 0, label: "missing", page: undefined },
    { expectedSkip: 20, label: "in range", page: 3 },
  ])("should translate a $label page into skip $expectedSkip", async ({ expectedSkip, page }) => {
    const { db, findMany } = createRepoDbMock();

    await repoService.getAll(db, { ...REPO_INPUT, limit: 10, page }, WORKSPACE_ID);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: expectedSkip, take: 10 }),
    );
  });

  it("should cap a page above the maximum so skip cannot explode", async () => {
    const { db, findMany } = createRepoDbMock();

    await repoService.getAll(db, { ...REPO_INPUT, limit: 100, page: MAX_PAGE + 1 }, WORKSPACE_ID);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: (MAX_PAGE - 1) * 100, take: 100 }),
    );
  });

  it("should report the clamped page in the meta", async () => {
    const { db } = createRepoDbMock();

    const result = await repoService.getAll(db, { ...REPO_INPUT, page: 0 }, WORKSPACE_ID);

    expect(result.meta.currentPage).toBe(1);
    expect(result.meta.pageSize).toBe(10);
  });
});

describe("repoService.getAll date range", () => {
  const from = new Date("2026-01-01T00:00:00.000Z");
  const to = new Date("2026-01-31T00:00:00.000Z");
  const afterEndDay = new Date("2026-02-01T00:00:00.000Z");
  const rangeWhere = { createdAt: { gte: from, lt: afterEndDay }, workspaceId: WORKSPACE_ID };

  function mockCounts(findMany: ReturnType<typeof createRepoDbMock>["findMany"]) {
    findMany
      .mockResolvedValueOnce([]) // page
      .mockResolvedValueOnce([{ id: "f1" }]) // filtered count
      .mockResolvedValueOnce([{ id: "u1" }, { id: "u2" }]); // unfiltered count
  }

  it("should apply the date filter to the list and to both counts", async () => {
    const { db, findMany } = createRepoDbMock();
    mockCounts(findMany);

    const result = await repoService.getAll(db, { ...REPO_INPUT, from, to }, WORKSPACE_ID);

    expect(findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: rangeWhere }));
    expect(findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: rangeWhere }));
    expect(findMany).toHaveBeenCalledTimes(3);
    expect(result.meta.filteredCount).toBe(1);
    expect(result.meta.totalCount).toBe(2);
  });

  // The range used to be read off `updatedAt`, which no other list filters on, while `getAll`
  // dropped every date field on the floor: the toolbar changed the URL and nothing else.
  it("should filter on createdAt rather than updatedAt", async () => {
    const { db, findMany } = createRepoDbMock();

    await repoService.getAll(db, { ...REPO_INPUT, from, to }, WORKSPACE_ID);

    const where = findMany.mock.calls[0]?.[0]?.where as Record<string, unknown> | undefined;
    expect(where).toHaveProperty("createdAt");
    expect(where).not.toHaveProperty("updatedAt");
  });

  it("should not treat a date-only filter as unfiltered", async () => {
    const { db, findMany } = createRepoDbMock();
    mockCounts(findMany);

    await repoService.getAll(db, { ...REPO_INPUT, from, to }, WORKSPACE_ID);

    expect(findMany).toHaveBeenCalledTimes(3);
  });

  // The owner page passes `owner` on every request, so an owner-derived denominator made
  // "42 repos by acme" read as "42 repos in total". The denominator is the workspace.
  it("should count the whole workspace as the total on the owner page", async () => {
    const { db, findMany } = createRepoDbMock();
    mockCounts(findMany);

    await repoService.getAll(db, { ...REPO_INPUT, owner: "acme" }, WORKSPACE_ID);

    expect(findMany).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ where: { workspaceId: WORKSPACE_ID } }),
    );
  });
});

describe("repoService.getSlim keyset", () => {
  it("should page by cursor and not by skip", async () => {
    const { db, findMany } = createRepoDbMock();

    await repoService.getSlim(
      db,
      {
        ...REPO_INPUT,
        cursor: "0192f0c1-0000-7000-8000-000000000001",
        limit: 10,
      },
      WORKSPACE_ID,
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        cursor: { id: "0192f0c1-0000-7000-8000-000000000001" },
        take: 11,
      }),
    );
    expect(findMany.mock.calls[0]?.[0]).not.toHaveProperty("skip");
  });

  it("should report a cursor and hasNextPage on a full page", async () => {
    const { db, findMany } = createRepoDbMock();
    findMany.mockResolvedValueOnce(
      Array.from({ length: 11 }, (_, i) => ({ id: `r${i}`, name: "n", owner: "o" })),
    );

    const result = await repoService.getSlim(db, { ...REPO_INPUT, limit: 10 }, WORKSPACE_ID);

    expect(result.items).toHaveLength(10);
    expect(result.meta.hasNextPage).toBe(true);
    expect(result.meta.nextCursor).toBe("r10");
  });

  it("should close the page when the extra probe row is absent", async () => {
    const { db, findMany } = createRepoDbMock();
    findMany.mockResolvedValueOnce(
      Array.from({ length: 3 }, (_, i) => ({ id: `r${i}`, name: "n", owner: "o" })),
    );

    const result = await repoService.getSlim(db, { ...REPO_INPUT, limit: 10 }, WORKSPACE_ID);

    expect(result.meta.hasNextPage).toBe(false);
    expect(result.meta.nextCursor).toBeUndefined();
  });

  it("should serve every row exactly once across pages", async () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({ id: `r${i}`, name: "n", owner: "o" }));
    const findMany = vi.fn(async (args: { cursor?: { id: string }; take: number }) => {
      const start = args.cursor == null ? 0 : rows.findIndex((row) => row.id === args.cursor?.id);
      return rows.slice(start, start + args.take);
    });
    const db = { repo: { findMany } } as unknown as DbClient;

    const seen: string[] = [];
    let cursor: string | undefined;

    for (let page = 0; page < 5; page += 1) {
      const result = await repoService.getSlim(
        db,
        { ...REPO_INPUT, cursor, limit: 3 },
        WORKSPACE_ID,
      );
      seen.push(...result.items.map((item) => item.id));
      cursor = result.meta.nextCursor;
      if (cursor == null) {
        break;
      }
    }

    expect(seen).toStrictEqual(rows.map((row) => row.id));
  });
});

describe("repoService.getByName", () => {
  it("should return null when no repo matches", async () => {
    const { db, findFirst } = createRepoDbMock([], null);

    await expect(
      repoService.getByName(db, "test-owner", "test-repo", WORKSPACE_ID),
    ).resolves.toBeNull();
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          name: "test-repo",
          owner: "test-owner",
          workspaceId: WORKSPACE_ID,
        },
      }),
    );
  });

  it("should return the latest analysis status", async () => {
    const { db } = createRepoDbMock([], {
      ...makeRepoRecord(),
      analyses: [{ status: Status.DONE }],
    });

    const result = await repoService.getByName(db, "test-owner", "test-repo", WORKSPACE_ID);

    expect(result?.status).toBe(Status.DONE);
    expect(result?.id).toBe("0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b");
  });

  it("should fall back to Status.NEW when there is no analysis", async () => {
    const { db } = createRepoDbMock([], { ...makeRepoRecord(), analyses: [] });

    const result = await repoService.getByName(db, "test-owner", "test-repo", WORKSPACE_ID);

    expect(result?.status).toBe(Status.NEW);
  });

  it("should not return a message key", async () => {
    const { db } = createRepoDbMock([], { ...makeRepoRecord(), analyses: [] });

    const result = await repoService.getByName(db, "test-owner", "test-repo", WORKSPACE_ID);

    expect(result).not.toHaveProperty("message");
  });

  it("should leak no internal column", async () => {
    const { db } = createRepoDbMock([], { ...makeRepoRecord(), analyses: [] });

    const result = await repoService.getByName(db, "test-owner", "test-repo", WORKSPACE_ID);

    expect(Object.keys(result ?? {})).not.toContain("publicId");
    expect(Object.keys(result ?? {})).not.toContain("userId");
    expect(Object.keys(result ?? {})).not.toContain("analyses");
  });

  it("should satisfy PublicRepoSchema", async () => {
    const { db } = createRepoDbMock([], { ...makeRepoRecord(), analyses: [] });

    const result = await repoService.getByName(db, "test-owner", "test-repo", WORKSPACE_ID);

    expect(() => PublicRepoSchema.parse(result)).not.toThrow();
  });
});

describe("repoService.getByOwner", () => {
  it("should return null when no repo matches", async () => {
    const { db } = createRepoDbMock([], null);

    await expect(repoService.getByOwner(db, "test-owner", WORKSPACE_ID)).resolves.toBeNull();
  });

  it("should return status Status.NEW so the result validates against PublicRepoSchema", async () => {
    const { db } = createRepoDbMock([], makeRepoRecord());

    const result = await repoService.getByOwner(db, "test-owner", WORKSPACE_ID);

    expect(result).toHaveProperty("status", Status.NEW);
    expect(() => PublicRepoSchema.parse(result)).not.toThrow();
  });

  it("should not return a message key", async () => {
    const { db } = createRepoDbMock([], makeRepoRecord());

    const result = await repoService.getByOwner(db, "test-owner", WORKSPACE_ID);

    expect(result).not.toHaveProperty("message");
  });

  it("should leak no internal column", async () => {
    const { db } = createRepoDbMock([], makeRepoRecord());

    const result = await repoService.getByOwner(db, "test-owner", WORKSPACE_ID);

    expect(Object.keys(result ?? {})).not.toContain("publicId");
    expect(Object.keys(result ?? {})).not.toContain("userId");
  });
});

describe("repoService.deleteAll", () => {
  function createDeleteAllDbMock() {
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 });

    return { db: { repo: { deleteMany } } as unknown as DbClient, deleteMany };
  }

  // Deleting zero rows is an idempotent no-op, and the web client only toasts on success, so an empty list must still answer success.
  it("returns success when there is nothing to delete", async () => {
    const { db, deleteMany } = createDeleteAllDbMock();

    const result = await repoService.deleteAll(db, WORKSPACE_ID, "user-1" as UserId);

    expect(result).toStrictEqual({ success: true });
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });

  // The ZenStack policy is `auth() == user || role == ADMIN`, so an unfiltered `deleteMany()`
  // meant "every repository on the platform" for an admin — reachable from their own settings
  // danger zone by pressing "delete all repos". The scope is stated in the query now, so this
  // fails if anyone removes it again.
  it("never issues an unfiltered delete, even for an admin", async () => {
    const { db, deleteMany } = createDeleteAllDbMock();

    await repoService.deleteAll(db, WORKSPACE_ID, "admin-1" as UserId);

    expect(deleteMany).toHaveBeenCalledWith({ where: { workspaceId: WORKSPACE_ID } });
    const args = deleteMany.mock.calls[0]?.[0] as { where?: unknown } | undefined;
    expect(args?.where).toBeDefined();
  });
});

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d" as UserId;

const GITHUB_REPO = {
  created_at: "2024-01-01T00:00:00Z",
  default_branch: "main",
  description: "A repo",
  forks_count: 2,
  html_url: "https://github.com/acme/repo",
  id: 12_345,
  language: "TypeScript",
  license: { name: "MIT" },
  name: "repo",
  open_issues_count: 1,
  owner: { avatar_url: "https://a", login: "acme" },
  private: false,
  pushed_at: "2025-01-15T00:00:00Z",
  size: 10,
  stargazers_count: 5,
  topics: ["x"],
};

function stubGithub() {
  parseUrlMock.mockReturnValue({ name: "repo", owner: "acme" });
  getRepoInfoMock.mockResolvedValue(GITHUB_REPO);
  getEntitlementMock.mockResolvedValue({ privateReposAllowed: true });
}

function createRepoDb(repo: unknown = { id: "repo-1" }) {
  const create = vi.fn().mockResolvedValue(repo);

  return { create, db: { repo: { create } } as unknown as DbClient };
}

describe("repoService.createRepo", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("rejects a URL that cannot be parsed as owner/repo", async () => {
    stubGithub();
    parseUrlMock.mockImplementation(() => {
      throw new Error("bad url");
    });
    const { create, db } = createRepoDb();

    await expect(repoService.createRepo(db, USER_ID, WORKSPACE_ID, "nope")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Invalid URL. Use 'owner/repo' format or 'https://github.com/...'",
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("asks the user to connect GitHub when the API requires authorization", async () => {
    stubGithub();
    getRepoInfoMock.mockRejectedValue(new authErrorRef.GitHubAuthRequiredError("no token"));
    const { create, db } = createRepoDb();

    await expect(
      repoService.createRepo(db, USER_ID, WORKSPACE_ID, "acme/repo"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Connect your GitHub account or install the app to access this repository.",
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("maps a GitHub HTTP failure through the shared normalizer", async () => {
    stubGithub();
    getRepoInfoMock.mockRejectedValue({ message: "Not Found", status: 404 });
    const { create, db } = createRepoDb();

    await expect(
      repoService.createRepo(db, USER_ID, WORKSPACE_ID, "acme/repo"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(create).not.toHaveBeenCalled();
  });

  it("rethrows an unrecognized error untouched", async () => {
    stubGithub();
    const boom = new Error("boom");
    getRepoInfoMock.mockRejectedValue(boom);
    const { db } = createRepoDb();

    await expect(repoService.createRepo(db, USER_ID, WORKSPACE_ID, "acme/repo")).rejects.toBe(boom);
  });

  it("checks the private-repo paywall before writing anything", async () => {
    stubGithub();
    getRepoInfoMock.mockResolvedValue({ ...GITHUB_REPO, private: true });
    getEntitlementMock.mockResolvedValue({ privateReposAllowed: false });
    assertPlanFeatureMock.mockImplementation(() => {
      throw new Error("UPGRADE_REQUIRED");
    });
    const { create, db } = createRepoDb();

    await expect(repoService.createRepo(db, USER_ID, WORKSPACE_ID, "acme/repo")).rejects.toThrow(
      "UPGRADE_REQUIRED",
    );

    expect(assertPlanFeatureMock).toHaveBeenCalledWith(
      { privateReposAllowed: false },
      "privateReposAllowed",
    );
    expect(create).not.toHaveBeenCalled();
  });

  it("stores every GitHub field and publishes the repo update", async () => {
    stubGithub();
    const { create, db } = createRepoDb();

    const result = await repoService.createRepo(db, USER_ID, WORKSPACE_ID, "acme/repo");

    expect(result).toStrictEqual({ id: "repo-1" });
    expect(create).toHaveBeenCalledWith({
      data: {
        createdByUserId: USER_ID,
        defaultBranch: "main",
        description: "A repo",
        forks: 2,
        githubCreatedAt: new Date("2024-01-01T00:00:00Z"),
        githubId: 12_345,
        language: "TypeScript",
        license: "MIT",
        name: "repo",
        openIssues: 1,
        owner: "acme",
        ownerAvatarUrl: "https://a",
        pushedAt: new Date("2025-01-15T00:00:00Z"),
        size: 10,
        stars: 5,
        topics: ["x"],
        url: "https://github.com/acme/repo",
        visibility: Visibility.PUBLIC,
        workspaceId: WORKSPACE_ID,
      },
    });
    expect(publishMock).toHaveBeenCalledWith("repo-updated", {});
    expect(assertPlanFeatureMock).not.toHaveBeenCalled();
  });

  it("defaults missing topics and license instead of writing undefined", async () => {
    stubGithub();
    getRepoInfoMock.mockResolvedValue({ ...GITHUB_REPO, license: null, topics: null });
    const { create, db } = createRepoDb();

    await repoService.createRepo(db, USER_ID, WORKSPACE_ID, "acme/repo");

    expect(create.mock.calls[0]?.[0].data).toMatchObject({ license: undefined, topics: [] });
  });

  it("marks a private repository as PRIVATE after the plan check passes", async () => {
    stubGithub();
    getRepoInfoMock.mockResolvedValue({ ...GITHUB_REPO, private: true });
    const { create, db } = createRepoDb();

    await repoService.createRepo(db, USER_ID, WORKSPACE_ID, "acme/repo");

    expect(assertPlanFeatureMock).toHaveBeenCalledWith(
      { privateReposAllowed: true },
      "privateReposAllowed",
    );
    expect(create.mock.calls[0]?.[0].data.visibility).toBe(Visibility.PRIVATE);
  });

  it("maps a duplicate repository to the moderator-facing conflict", async () => {
    stubGithub();
    const { create, db } = createRepoDb();
    create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        clientVersion: "6",
        code: "P2002",
        meta: { target: ["githubId"] },
      }),
    );

    await expect(
      repoService.createRepo(db, USER_ID, WORKSPACE_ID, "acme/repo"),
    ).rejects.toMatchObject({ code: "CONFLICT", message: "This repository is already added" });
    expect(publishMock).not.toHaveBeenCalled();
  });

  it("uses the generic duplicate copy when Prisma does not name the constraint", async () => {
    stubGithub();
    const { create, db } = createRepoDb();
    create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        clientVersion: "6",
        code: "P2002",
      }),
    );

    await expect(
      repoService.createRepo(db, USER_ID, WORKSPACE_ID, "acme/repo"),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "You have already added this repository",
    });
  });

  it("uses the generic copy for the composite index, which Prisma reports by name", async () => {
    stubGithub();
    const { create, db } = createRepoDb();
    create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        clientVersion: "6",
        code: "P2002",
        meta: { target: "repos_github_id_workspace_id_key" },
      }),
    );

    await expect(
      repoService.createRepo(db, USER_ID, WORKSPACE_ID, "acme/repo"),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "You have already added this repository",
    });
  });
});

describe("repoService.delete", () => {
  it("deletes by id inside the workspace and publishes the update", async () => {
    const remove = vi.fn().mockResolvedValue({});
    const db = { repo: { delete: remove } } as unknown as DbClient;

    await expect(
      repoService.delete(db, "repo-1" as RepoId, WORKSPACE_ID, USER_ID),
    ).resolves.toStrictEqual({
      success: true,
    });

    expect(remove).toHaveBeenCalledWith({ where: { id: "repo-1", workspaceId: WORKSPACE_ID } });
    expect(publishMock).toHaveBeenCalledWith("repo-updated", {});
  });

  it("answers NOT_FOUND for a repository outside the workspace", async () => {
    const db = {
      repo: {
        delete: vi.fn().mockRejectedValue(
          new Prisma.PrismaClientKnownRequestError("Record not found", {
            clientVersion: "6",
            code: "P2025",
          }),
        ),
      },
    } as unknown as DbClient;

    await expect(
      repoService.delete(db, "repo-1" as RepoId, WORKSPACE_ID, USER_ID),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Repository not found",
    });
  });
});

describe("repoService.deleteByOwner", () => {
  it("scopes the bulk delete to the owner and workspace and returns the count", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 3 });
    const db = { repo: { deleteMany } } as unknown as DbClient;

    await expect(
      repoService.deleteByOwner(db, "acme", WORKSPACE_ID, USER_ID),
    ).resolves.toStrictEqual({ count: 3, success: true });

    expect(deleteMany).toHaveBeenCalledWith({
      where: { owner: "acme", workspaceId: WORKSPACE_ID },
    });
    expect(publishMock).toHaveBeenCalledWith("repo-updated", {});
  });
});

describe("repoService.getAll request shape", () => {
  it("asks for the newest page with the latest analysis and counts the workspace twice", async () => {
    const { db, findMany } = createRepoDbMock();

    await repoService.getAll(db, { ...REPO_INPUT, limit: 10 }, WORKSPACE_ID);

    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany).toHaveBeenNthCalledWith(1, {
      include: {
        analyses: {
          orderBy: { createdAt: "desc" },
          select: {
            complexityScore: true,
            createdAt: true,
            onboardingScore: true,
            score: true,
            securityScore: true,
            status: true,
            techDebtScore: true,
          },
          take: 1,
        },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: 0,
      take: 10,
      where: { workspaceId: WORKSPACE_ID },
    });
    expect(findMany).toHaveBeenNthCalledWith(2, {
      select: { id: true },
      take: MAX_PAGE * 10,
      where: { workspaceId: WORKSPACE_ID },
    });
  });

  it("counts the unfiltered workspace and records the search term in the meta", async () => {
    const { db, findMany } = createRepoDbMock();

    const result = await repoService.getAll(
      db,
      { ...REPO_INPUT, limit: 10, search: "react" },
      WORKSPACE_ID,
    );

    expect(findMany).toHaveBeenCalledTimes(3);
    expect(findMany).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ where: { workspaceId: WORKSPACE_ID } }),
    );
    expect(result.meta.searchQuery).toBe("react");
  });
});

describe("repoService.getSlim request shape", () => {
  it("keysets on updatedAt with the four slim columns", async () => {
    const { db, findMany } = createRepoDbMock();

    await repoService.getSlim(
      db,
      { cursor: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a99", limit: 5 },
      WORKSPACE_ID,
    );

    expect(findMany).toHaveBeenCalledWith({
      cursor: { id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a99" },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      select: { id: true, name: true, owner: true, ownerAvatarUrl: true },
      take: 6,
      where: { workspaceId: WORKSPACE_ID },
    });
  });
});

describe("repoService.getByOwner request shape", () => {
  it("reads the public columns scoped to the owner and workspace", async () => {
    const { db, findFirst } = createRepoDbMock();

    await repoService.getByOwner(db, "acme", WORKSPACE_ID);

    expect(findFirst).toHaveBeenCalledWith({
      select: repoPublicSelect,
      where: { owner: "acme", workspaceId: WORKSPACE_ID },
    });
  });
});

describe("repoService.deleteAll failures", () => {
  it("maps a vanished bulk delete to the plural NOT_FOUND copy", async () => {
    const db = {
      repo: {
        deleteMany: vi.fn().mockRejectedValue(
          new Prisma.PrismaClientKnownRequestError("Record not found", {
            clientVersion: "6",
            code: "P2025",
          }),
        ),
      },
    } as unknown as DbClient;

    await expect(repoService.deleteAll(db, WORKSPACE_ID, USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Repositories not found",
    });
  });
});

describe("repoService.getSlim filters", () => {
  it("keeps the visibility filter in the slim where clause", async () => {
    const { db, findMany } = createRepoDbMock();

    await repoService.getSlim(db, { limit: 5, visibility: Visibility.PRIVATE }, WORKSPACE_ID);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { visibility: Visibility.PRIVATE, workspaceId: WORKSPACE_ID },
      }),
    );
  });
});
