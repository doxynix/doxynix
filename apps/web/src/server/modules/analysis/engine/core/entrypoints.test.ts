import { describe, expect, it } from "vitest";

import { getLikelyEntrypoints } from "./entrypoints";

describe("getLikelyEntrypoints", () => {
  it("keeps real runtime entrypoints and ignores config files", () => {
    const files = [
      { content: "", path: "src/app.ts" },
      { content: "", path: "src/server/routes.ts" },
      { content: "", path: "tsconfig.json" },
      { content: "", path: "src/shared/util.ts" },
    ];

    const inboundByFile = new Map([
      ["src/app.ts", 0],
      ["src/server/routes.ts", 1],
      ["tsconfig.json", 5],
      ["src/shared/util.ts", 2],
    ]);
    const apiSurfaceByFile = new Map([
      ["src/app.ts", 0],
      ["src/server/routes.ts", 4],
      ["tsconfig.json", 0],
      ["src/shared/util.ts", 0],
    ]);

    const result = getLikelyEntrypoints(
      files,
      inboundByFile,
      apiSurfaceByFile,
      new Set(["src/app.ts"]),
    );

    expect(result).toContain("src/app.ts");
    expect(result).toContain("src/server/routes.ts");
    expect(result).not.toContain("tsconfig.json");
  });

  it("detects api files with zero inbound references", () => {
    const files = [{ content: "", path: "src/api/user.ts" }];
    const result = getLikelyEntrypoints(
      files,
      new Map([["src/api/user.ts", 0]]),
      new Map([["src/api/user.ts", 2]]),
      new Set(),
    );

    expect(result).toEqual(["src/api/user.ts"]);
  });

  it("drops docs, test, and config paths from hints and from the file scan", () => {
    const files = [
      { content: "", path: "docs/guide.md" },
      { content: "", path: "src/app.test.ts" },
      { content: "", path: "tsconfig.json" },
      { content: "", path: "src/main.ts" },
    ];

    const result = getLikelyEntrypoints(
      files,
      new Map(),
      new Map(),
      new Set(["docs/guide.md", "tsconfig.json", "src/main.ts"]),
    );

    expect(result).toEqual(["src/main.ts"]);
  });

  it("rejects infra files that have no inbound references", () => {
    const files = [
      { content: "", path: "infra/main.tf" },
      { content: "", path: "infra/build.tf" },
    ];

    const result = getLikelyEntrypoints(
      files,
      new Map([["infra/build.tf", 3]]),
      new Map(),
      new Set(),
    );

    expect(result).toEqual([]);
  });

  it("keeps frontend components that nothing imports", () => {
    const files = [{ content: "", path: "components/button.tsx" }];

    const result = getLikelyEntrypoints(files, new Map(), new Map(), new Set());

    expect(result).toEqual(["components/button.tsx"]);
  });

  it("orders by path depth, then alphabetically, and deduplicates hints", () => {
    const files = [
      { content: "", path: "src/zeta/main.ts" },
      { content: "", path: "src/alpha/main.ts" },
      { content: "", path: "src/boot.ts" },
    ];

    const result = getLikelyEntrypoints(files, new Map(), new Map(), new Set(["src/boot.ts"]));

    expect(result).toEqual(["src/boot.ts", "src/alpha/main.ts", "src/zeta/main.ts"]);
  });

  it("returns nothing when there are no files", () => {
    expect(getLikelyEntrypoints([], new Map(), new Map(), new Set())).toEqual([]);
  });
});
