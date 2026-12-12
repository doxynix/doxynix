import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { MAX_PAGE, MAX_PAGE_SIZE } from "@doxynix/shared";
import { describe, expect, it, vi } from "vitest";
import * as z from "zod";

import {
  buildDateRangeWhere,
  CursorSchema,
  cappedCount,
  clampPage,
  cursorPageSchema,
  DateRangeSchema,
  dateRangeMustBeOrdered,
  getPaginatedList,
  getPaginationMeta,
  keysetArgs,
  ORDER_CREATED_AT_DESC,
  orderWithTiebreak,
  PaginationSchema,
  splitKeysetPage,
} from "./pagination";

// Every offset-paginated list in the app, by the service that owns it. A new one is not covered
// until it is added here, which is the point: the list of paginated lists is short and known.
const PAGINATED_SERVICES = [
  "audit-logs/admin-audit.service.ts",
  "banned-emails/banned-email.service.ts",
  "notifications/notifications.service.ts",
  "repos/repo.service.ts",
  "users/admin-user.service.ts",
  "analysis/admin-review.service.ts",
];

const MODULES_DIR = join(dirname(fileURLToPath(import.meta.url)), "../modules");

function readService(relative: string): string {
  return readFileSync(join(MODULES_DIR, relative), "utf8");
}

describe("pagination", () => {
  it("builds page metadata for the next cursor and total pages", () => {
    expect(
      getPaginationMeta({
        filteredCount: 35,
        limit: 10,
        page: 2,
        totalCount: 35,
      }),
    ).toEqual({
      currentPage: 2,
      filteredCount: 35,
      hasNextPage: true,
      pageSize: 10,
      searchQuery: undefined,
      totalCount: 35,
      totalPages: 4,
    });
  });

  it("returns no next cursor on the last page and keeps the last page at minimum 1", () => {
    expect(
      getPaginationMeta({
        filteredCount: 0,
        limit: 10,
        page: 1,
        totalCount: 50,
      }),
    ).toEqual({
      currentPage: 1,
      filteredCount: 0,
      hasNextPage: false,
      pageSize: 10,
      searchQuery: undefined,
      totalCount: 50,
      totalPages: 1,
    });
  });

  it("rejects invalid limits and pages", () => {
    expect(() =>
      getPaginationMeta({
        filteredCount: 5,
        limit: 0,
        page: 1,
        totalCount: 5,
      }),
    ).toThrow("Pagination limit must be a positive integer");

    expect(() =>
      getPaginationMeta({
        filteredCount: 5,
        limit: 2,
        page: 0,
        totalCount: 5,
      }),
    ).toThrow("Pagination page must be a positive integer");
  });

  it("coerces and validates page, limit, and search zod input", () => {
    expect(PaginationSchema.parse({ limit: "20", page: "3", search: "  foo  " })).toMatchObject({
      limit: 20,
      page: 3,
      search: "foo",
    });

    expect(PaginationSchema.parse({})).toMatchObject({
      limit: 10,
    });

    expect(() => PaginationSchema.parse({ limit: 0 })).toThrow(
      "Too small: expected number to be >=1",
    );
    expect(() => PaginationSchema.parse({ page: 0 })).toThrow(
      "Too small: expected number to be >=1",
    );
  });

  it("keeps the server bounds on the shared constants the client clamps against", () => {
    // The client clamps `?page=` and the page-size param to these same constants, so raising one
    // side without the other is the drift this guards.
    expect(PaginationSchema.safeParse({ limit: MAX_PAGE_SIZE }).success).toBe(true);
    expect(PaginationSchema.safeParse({ limit: MAX_PAGE_SIZE + 1 }).success).toBe(false);
    expect(clampPage(MAX_PAGE)).toBe(MAX_PAGE);
    expect(clampPage(MAX_PAGE + 1)).toBe(MAX_PAGE);
  });

  it("coerces and trims the cursor schema while keeping the same limit bounds", () => {
    expect(CursorSchema.parse({ limit: "5", search: "  foo  " })).toMatchObject({
      limit: 5,
      search: "foo",
    });
    expect(CursorSchema.parse({}).limit).toBe(10);
    expect(CursorSchema.safeParse({ limit: 1 }).success).toBe(true);
    expect(CursorSchema.safeParse({ limit: MAX_PAGE_SIZE }).success).toBe(true);
    expect(CursorSchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(CursorSchema.safeParse({ limit: MAX_PAGE_SIZE + 1 }).success).toBe(false);
    expect(CursorSchema.safeParse({ cursor: "not-a-uuid" }).success).toBe(false);
  });

  it("builds a cursor page schema with the caller's default and no raw search field", () => {
    const parsed = cursorPageSchema(50).parse({});

    expect(parsed).toStrictEqual({ limit: 50 });
    expect("search" in parsed).toBe(false);
    expect("cursor" in parsed).toBe(false);
    // A supplied search must be dropped by the omit, not passed through as an unknown key.
    expect("search" in cursorPageSchema(50).parse({ search: "x" })).toBe(false);
    expect(cursorPageSchema(5).parse({}).limit).toBe(5);
    expect(cursorPageSchema(50).safeParse({ limit: 0 }).success).toBe(false);
    expect(cursorPageSchema(50).safeParse({ limit: MAX_PAGE_SIZE + 1 }).success).toBe(false);
  });

  it("flags a capped count so the UI can tell the user to narrow instead of implying the end", () => {
    const capped = getPaginationMeta({
      capped: true,
      filteredCount: 2000,
      limit: 20,
      page: 1,
      totalCount: 2000,
    });

    expect(capped.capped).toBe(true);

    // Absent, not false, when the count was exact — keeps the common payload unchanged.
    const exact = getPaginationMeta({ filteredCount: 35, limit: 10, page: 1, totalCount: 35 });
    expect(exact.capped).toBeUndefined();
  });
});

/**
 * The toolbar sends `to` as the URL's ISO date, which the schema coerces to UTC midnight of the
 * selected day — so an `lte` bound dropped that entire day from every list. `getTrends.sql` and
 * `getDashboardStats.sql` already end at `< to + 1 day`; the list helper matches them now.
 */
describe("buildDateRangeWhere", () => {
  const from = new Date("2026-01-01T00:00:00.000Z");
  const to = new Date("2026-01-31T00:00:00.000Z");
  const afterEndDay = new Date("2026-02-01T00:00:00.000Z");

  it("includes the selected end day when `to` is date-only", () => {
    expect(buildDateRangeWhere({ from, to }, "createdAt")).toStrictEqual({
      createdAt: { gte: from, lt: afterEndDay },
    });
  });

  it("keeps `lte` when `to` carries a time", () => {
    const timestamp = new Date("2026-01-31T14:30:00.000Z");

    expect(buildDateRangeWhere({ to: timestamp }, "createdAt")).toStrictEqual({
      createdAt: { lte: timestamp },
    });
  });

  it("emits only the start bound when `to` is absent", () => {
    expect(buildDateRangeWhere({ from }, "updatedAt")).toStrictEqual({ updatedAt: { gte: from } });
  });

  it("emits only the end bound when `from` is absent", () => {
    expect(buildDateRangeWhere({ to }, "updatedAt")).toStrictEqual({
      updatedAt: { lt: afterEndDay },
    });
  });

  it("emits nothing when both ends are open", () => {
    expect(buildDateRangeWhere({}, "createdAt")).toStrictEqual({});
  });

  it("rejects only a reversed range and reports the start field", () => {
    expect(DateRangeSchema.safeParse({ from, to }).success).toBe(true);
    // An open-ended range is valid in either direction.
    expect(DateRangeSchema.safeParse({ from }).success).toBe(true);
    expect(DateRangeSchema.safeParse({ to }).success).toBe(true);
    // Equal ends are ordered, not reversed.
    expect(DateRangeSchema.safeParse({ from, to: new Date(from) }).success).toBe(true);

    const result = DateRangeSchema.safeParse({ from: to, to: from });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toHaveLength(1);
    expect(result.error?.issues[0]).toMatchObject({
      message: "The start of the range must not be after its end",
      path: ["from"],
    });
  });
});

describe("dateRangeMustBeOrdered", () => {
  const OrderedSchema = z
    .object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() })
    .superRefine(dateRangeMustBeOrdered);

  it("reports the reversed range on the start field", () => {
    const reversed = OrderedSchema.safeParse({
      from: "2026-01-31T00:00:00.000Z",
      to: "2026-01-01T00:00:00.000Z",
    });

    expect(reversed.success).toBe(false);
    expect(reversed.error?.issues).toEqual([
      {
        code: "custom",
        message: "The start of the range must not be after its end",
        path: ["from"],
      },
    ]);
  });

  it("accepts a single end or a timestamp range", () => {
    expect(OrderedSchema.safeParse({ from: "2026-01-31T00:00:00.000Z" }).success).toBe(true);
    expect(OrderedSchema.safeParse({}).success).toBe(true);
    expect(
      OrderedSchema.safeParse({
        from: "2026-01-31T00:00:00.000Z",
        to: "2026-01-31T00:00:00.000Z",
      }).success,
    ).toBe(true);
  });
});

/**
 * `created_at` is not unique — `audit_logs` holds 245 000 groups of rows sharing a timestamp. An
 * order that does not end in a unique column is not an order at all: Postgres may return tied
 * rows in any sequence, so with `skip` a row can appear on two pages or on none. It is also the
 * slower of the two shapes, because an index on `(scope, created_at)` cannot serve
 * `ORDER BY created_at DESC, id DESC` and the planner falls back to materialising every matching
 * row and sorting before applying LIMIT. Measured: 803 ms → 0.66 ms on one user's notifications.
 *
 * The second failure mode — a new row shifting every later page while a user paginates — is not
 * fixable with a tiebreaker. It needs keyset, which gives up page numbers, and is a product
 * decision rather than a property this file can assert.
 */
describe("list ordering", () => {
  it("orders by the created-at column and closes with the unique id column", () => {
    expect(ORDER_CREATED_AT_DESC).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
  });

  it("closes a caller-chosen sort column with the id, in the same direction", () => {
    expect(orderWithTiebreak("name", "asc")).toEqual([{ name: "asc" }, { id: "asc" }]);
    expect(orderWithTiebreak("updatedAt", "desc")).toEqual([{ updatedAt: "desc" }, { id: "desc" }]);
  });

  it.each(PAGINATED_SERVICES)("%s never orders by a non-unique column alone", (service) => {
    const source = readService(service);
    const violations: string[] = [];

    // An array form is always a deliberate composite order, so it must be closed.
    for (const match of source.matchAll(/orderBy:\s*\[([^\]]*)\]/g)) {
      const fields = match[1];
      if (!/\{\s*id\s*:\s*"(asc|desc)"\s*\}\s*$/.test(fields ?? "")) {
        violations.push(`unclosed composite orderBy: orderBy: [${fields}]`);
      }
    }

    // An object form is a single column. That is safe in two places: a pick-one (`take: 1`),
    // where any row of a tied group is an acceptable answer, and a nested relation inside a
    // parent's `select`, which is bounded by the parent's cardinality and is never paginated.
    // It is unsafe as the top-level order of a list, where the tie order decides which page a row
    // lands on. A nested relation is recognisable because the object literal is opened by a field
    // assignment (`generatedFixes: { … }`) rather than by a `findMany(` call.
    for (const match of source.matchAll(/orderBy:\s*\{\s*(createdAt|updatedAt)\s*:/g)) {
      const at = match.index;
      const before = source.slice(Math.max(0, at - 120), at);
      const nested = /\w+:\s*\{\s*$/.test(before);
      const pickOne = /(take|skip)\s*:\s*\d/.test(source.slice(at, at + 400));
      if (!nested && !pickOne) {
        violations.push(
          `orderBy: { ${match[1]}: … } with no id tiebreaker, no take and no enclosing relation`,
        );
      }
    }

    expect(violations).toEqual([]);
  });

  it("routes the caller-chosen sort column through the helper rather than an inline object", () => {
    // `repo.getAll` lets the caller pick `name | updatedAt | createdAt` and the direction, which
    // is six combinations; an inline object per branch is exactly how the tiebreaker got lost.
    expect(readService("repos/repo.service.ts")).toContain("orderWithTiebreak(sortBy, sortOrder)");
  });
});

/**
 * Prisma's cursor is inclusive: the row it points at comes back with the next page. A cursor
 * pointing at the last row already returned therefore repeats it, once per page boundary, and a
 * cursor handed out on the last page keeps a "load more" affordance alive forever. Both were live
 * bugs, so the two halves of the contract live here and the services only supply the query.
 */
describe("keyset pagination", () => {
  it("omits the cursor on the first page and over-fetches one probe row", () => {
    expect(keysetArgs(undefined, 10)).toEqual({ cursor: undefined, take: 11 });
    expect(keysetArgs(null, 10)).toEqual({ cursor: undefined, take: 11 });
  });

  it("points the cursor at the id of the row the next page starts from", () => {
    expect(keysetArgs("0192f0c1-0000-7000-8000-000000000001", 10)).toEqual({
      cursor: { id: "0192f0c1-0000-7000-8000-000000000001" },
      take: 11,
    });
  });

  it("drops the probe row and hands its id back as the next cursor", () => {
    const rows = Array.from({ length: 3 }, (_, i) => ({ id: `r${i}` }));

    expect(splitKeysetPage(rows, 2)).toEqual({
      hasNextPage: true,
      items: [{ id: "r0" }, { id: "r1" }],
      nextCursor: "r2",
    });
  });

  it("keeps a short page whole and hands back no cursor", () => {
    const rows = Array.from({ length: 2 }, (_, i) => ({ id: `r${i}` }));

    expect(splitKeysetPage(rows, 2)).toEqual({
      hasNextPage: false,
      items: [{ id: "r0" }, { id: "r1" }],
      nextCursor: undefined,
    });
  });

  it("leaves the caller's rows untouched", () => {
    const rows = Array.from({ length: 3 }, (_, i) => ({ id: `r${i}` }));

    splitKeysetPage(rows, 2);

    expect(rows).toHaveLength(3);
  });
});

describe("cappedCount", () => {
  it("returns how many ids the capped query produced", async () => {
    const fetchIds = vi.fn(async (cap: number) => Array.from({ length: cap }, (_, i) => i));

    await expect(cappedCount(fetchIds, 7)).resolves.toBe(7);
    expect(fetchIds).toHaveBeenCalledWith(7);
  });
});

describe("getPaginatedList", () => {
  it("turns the requested page into a skip/take window and reports both counts", async () => {
    const ranges: { skip: number; take: number }[] = [];
    const result = await getPaginatedList({
      countCap: 5000,
      countFiltered: async () => 35,
      countUnfiltered: async () => 120,
      fetchItems: async (range) => {
        ranges.push(range);
        return [{ id: "a" }];
      },
      input: { limit: 10, page: 2 },
    });

    expect(ranges).toEqual([{ skip: 10, take: 10 }]);
    expect(result.items).toEqual([{ id: "a" }]);
    expect(result.meta).toMatchObject({
      currentPage: 2,
      filteredCount: 35,
      hasNextPage: true,
      pageSize: 10,
      totalCount: 120,
    });
    expect(result.meta.capped).toBeUndefined();
  });

  it("clamps an oversized page, flags a count at the cap and falls back to the filtered total", async () => {
    const result = await getPaginatedList({
      countCap: 250,
      countFiltered: async () => 250,
      countUnfiltered: null,
      fetchItems: async () => [],
      input: { limit: 20, page: MAX_PAGE + 5, search: "needle" },
    });

    expect(result.meta.currentPage).toBe(MAX_PAGE);
    expect(result.meta.totalCount).toBe(250);
    expect(result.meta.capped).toBe(true);
    expect(result.meta.searchQuery).toBe("needle");
  });
});
