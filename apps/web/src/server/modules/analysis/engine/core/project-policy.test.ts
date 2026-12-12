import { describe, expect, it } from "vitest";

import type { FileCategory } from "./discovery.types";
import { ProjectPolicy } from "./project-policy";
import type { ProjectPolicySemanticKind } from "./project-policy-rules";

const allSemanticKinds = (counts: Partial<Record<ProjectPolicySemanticKind, number>>) => {
  const base: Record<ProjectPolicySemanticKind, number> = {
    api: 0,
    backend: 0,
    config: 0,
    core: 0,
    data: 0,
    frontend: 0,
    infrastructure: 0,
    ml: 0,
    mobile: 0,
    shared: 0,
    unknown: 0,
  };

  return { ...base, ...counts };
};

describe("ProjectPolicy", () => {
  it("classifies sensitive files and envs", () => {
    expect(ProjectPolicy.isSensitive(".env")).toBe(true);
    expect(ProjectPolicy.isSensitive(".env.production")).toBe(true);
    expect(ProjectPolicy.isSensitive(".env.example")).toBe(false);
    expect(ProjectPolicy.isSensitive(".env.example.bak")).toBe(true);
  });

  it("identifies low-signal config and lockfiles", () => {
    expect(ProjectPolicy.isLowSignalConfig("bun.lock")).toBe(true);
    expect(ProjectPolicy.isLowSignalConfig("package-lock.json")).toBe(true);
    expect(ProjectPolicy.isLowSignalConfig("tsconfig.json")).toBe(false);
  });

  it("identifies entrypoints vs secondary files", () => {
    expect(ProjectPolicy.isPrimaryEntrypoint("src/main.ts")).toBe(true);
    expect(ProjectPolicy.isPrimaryEntrypoint("scripts/seed.ts")).toBe(false);
  });

  it("derives correct group IDs for monorepo paths", () => {
    expect(ProjectPolicy.deriveGroupId("src/modules/auth/service.ts")).toBe("src/modules/auth");
    expect(ProjectPolicy.deriveGroupId("packages/shared/src/index.ts")).toBe("packages/shared");
  });

  describe("dependency lockfiles", () => {
    it.each([
      ["package-lock.json", true],
      ["src/package-lock.json", true],
      ["package.json", false],
      ["tsconfig.json", false],
    ])("isDependencyLockfile(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isDependencyLockfile(path)).toBe(expected);
    });
  });

  describe("path classifier delegation", () => {
    it.each([
      [
        "isApiPath",
        ProjectPolicy.isApiPath,
        "src/server/api/route.ts",
        "src/features/auth/service.ts",
      ],
      ["isAssetFile", ProjectPolicy.isAssetFile, "public/logo.png", "src/server/service.ts"],
      ["isBenchmarkFile", ProjectPolicy.isBenchmarkFile, "bench/perf.ts", "src/server/service.ts"],
      ["isDocsFile", ProjectPolicy.isDocsFile, "docs/guide.md", "src/server/service.ts"],
      [
        "isFrontendComponent",
        ProjectPolicy.isFrontendComponent,
        "src/components/button.tsx",
        "src/server/service.ts",
      ],
      ["isGeneratedFile", ProjectPolicy.isGeneratedFile, "dist/app.js", "src/server/service.ts"],
      ["isToolingFile", ProjectPolicy.isToolingFile, "scripts/build.ts", "src/server/service.ts"],
    ] as Array<[string, (path: string) => boolean, string, string]>)(
      "%s delegates to path-classify",
      (_name, predicate, positive, negative) => {
        expect(predicate(positive)).toBe(true);
        expect(predicate(negative)).toBe(false);
      },
    );
  });

  describe("deriveGroupId", () => {
    it.each([
      ["/", "other"],
      ["src", "src"],
      [".github/workflows/ci.yml", ".github"],
      ["/src/main/java/com/Foo.java", "src/main/java/com"],
      ["src/main/resources/application.yml", "src/main/resources"],
      ["src/test/resources/data.json", "src/test/resources"],
      ["src/main/java/com/foo/Foo.java", "src/main/java/com"],
      ["src/test/java/com/Foo.java", "src/test/java/com"],
      ["src/modules/java/com/Foo.java", "src/modules/java"],
      ["src/modules/auth", "src/modules/auth"],
      ["app/main/resources/app.yml", "app/main"],
      ["modules/test/java/X.java", "modules/test"],
      ["modules/main/java/X.java", "modules/main"],
      ["app/foo/java/Bar.java", "app/foo"],
      ["pages/test/java/X.java", "pages/test"],
      ["src/app.ts", "src/app.ts"],
      ["src/modules/auth/service.ts", "src/modules/auth"],
      ["packages/shared/src/index.ts", "packages/shared"],
      ["README.md", "README.md"],
    ])("deriveGroupId(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.deriveGroupId(path)).toBe(expected);
    });
  });

  describe("generic group paths", () => {
    it.each([
      ["other", true],
      [".github", true],
      ["/", true],
      ["src", true],
      ["app", true],
      ["backend", true],
      ["custom", false],
      ["src/random", true],
      // "src/apple" shares a prefix with the "app" whitelist entry but is still a generic group.
      ["src/apple", true],
      ["x/src/random", false],
      ["src/random/extra", false],
      ["src/features", false],
      ["packages/shared", false],
    ])("isBroadGenericGroupPath(%s) === %s", (groupPath, expected) => {
      expect(ProjectPolicy.isBroadGenericGroupPath(groupPath)).toBe(expected);
    });

    it.each([
      ["other", 12],
      ["src/random", 10],
      ["src/features", 0],
    ])("getGenericGroupPathPenalty(%s) === %s", (groupPath, expected) => {
      expect(ProjectPolicy.getGenericGroupPathPenalty(groupPath)).toBe(expected);
    });

    it.each([
      ["src/features/auth", "features / auth"],
      ["src/modules/user-profile", "modules / user profile"],
      ["src/main/java", "src / main / java"],
      ["src/main/java/com", "main / java / com"],
      ["src/test/java", "src / test / java"],
      ["features/main/auth", "main / auth"],
      ["/a", "a"],
      ["other", "other"],
    ])("getGroupLabel(%s) === %s", (groupId, expected) => {
      expect(ProjectPolicy.getGroupLabel(groupId)).toBe(expected);
    });

    it("explains a broad generic decision", () => {
      expect(ProjectPolicy.explainGroupDecision("src/random")).toEqual({
        broadGeneric: true,
        genericPenalty: 10,
        groupId: "src/random",
        label: "src / random",
      });
    });

    it("explains a named group decision", () => {
      expect(ProjectPolicy.explainGroupDecision("src/features")).toEqual({
        broadGeneric: false,
        genericPenalty: 0,
        groupId: "src/features",
        label: "src / features",
      });
    });
  });

  describe("categories", () => {
    it.each([
      ["public/logo.png", ["asset"]],
      ["bench/perf.ts", ["benchmark"]],
      ["dist/app.js", ["generated"]],
      ["docs/guide.md", ["docs"]],
      ["src/foo.test.ts", ["test"]],
      ["infra/main.tf", ["infra"]],
      ["scripts/build.ts", ["tooling"]],
      ["package.json", ["config"]],
      ["src/index.ts", ["runtime-source"]],
      ["src/infra/deploy.ts", ["infra", "runtime-source"]],
      ["secrets/private.pem", []],
      ["foo/bar.xyz", ["runtime-source"]],
      [".git/config", []],
    ])("getCategories(%s) === %j", (path, expected) => {
      expect(ProjectPolicy.getCategories(path)).toEqual(expected);
    });

    it.each([
      ["dist/app.js", "generated"],
      ["public/logo.png", "asset"],
      ["docs/guide.md", "docs"],
      ["bench/perf.ts", "benchmark"],
      ["src/foo.test.ts", "test"],
      ["infra/main.tf", "infra"],
      ["scripts/build.ts", "tooling"],
      ["package.json", "config"],
      ["src/index.ts", "runtime-source"],
      ["secrets/private.pem", "runtime-source"],
    ] as Array<[string, FileCategory]>)("getPrimaryCategory(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.getPrimaryCategory(path)).toBe(expected);
    });
  });

  describe("semantic kinds", () => {
    it.each([
      ["src/shared/utils/format.ts", ["shared"]],
      ["prisma/schema.ts", ["data"]],
      ["infra/main.tf", ["infrastructure"]],
      ["src/server/api/route.ts", ["api", "backend"]],
      ["src/app/dashboard/page.tsx", ["frontend"]],
      ["src/engine/core/runner.ts", ["core"]],
      ["README.md", ["unknown"]],
      ["src/foo.controller.ts", ["api"]],
      ["services/api/x.ts", ["api", "backend"]],
      ["lib/utils/x.ts", ["shared"]],
      ["main.tf", ["infrastructure"]],
      ["ci/build.ts", ["infrastructure"]],
      ["go.mod.bak", ["unknown"]],
    ])("getSemanticKinds(%s) === %j", (path, expected) => {
      expect(ProjectPolicy.getSemanticKinds(path)).toEqual(expected);
    });

    it("uses the caller's API path set even when the path has no API segment", () => {
      expect(
        ProjectPolicy.getSemanticKinds("entities/user.ts", {
          apiPaths: new Set(["entities/user.ts"]),
        }),
      ).toEqual(["api"]);
    });

    it("tolerates an options object without apiPaths", () => {
      expect(ProjectPolicy.getSemanticKinds("README.md", {})).toEqual(["unknown"]);
    });

    it("prefers the most frequent semantic kind", () => {
      expect(ProjectPolicy.getPrimarySemanticKind(allSemanticKinds({ api: 5, config: 1 }))).toBe(
        "api",
      );
    });

    it("breaks semantic-kind ties by ascending name", () => {
      expect(ProjectPolicy.getPrimarySemanticKind(allSemanticKinds({ api: 1, backend: 1 }))).toBe(
        "api",
      );
      expect(ProjectPolicy.getPrimarySemanticKind(allSemanticKinds({ backend: 1, data: 1 }))).toBe(
        "backend",
      );
    });

    it("sorts a tie by name regardless of insertion order", () => {
      const counts = Object.fromEntries([
        ["backend", 1],
        ["api", 1],
      ]);

      expect(ProjectPolicy.getPrimarySemanticKind(counts as never)).toBe("api");
    });

    it("ranks by count before name", () => {
      const counts = Object.fromEntries([
        ["api", 1],
        ["backend", 5],
      ]);

      expect(ProjectPolicy.getPrimarySemanticKind(counts as never)).toBe("backend");
    });

    it("falls back to unknown when no kind was counted", () => {
      expect(ProjectPolicy.getPrimarySemanticKind({} as never)).toBe("unknown");
    });
  });

  describe("architecture contour", () => {
    it.each([
      ["src/server/service.ts", true, true],
      ["src/infra/deploy.ts", true, false],
      ["docs/guide.md", false, false],
      ["package.json", false, false],
      ["src/foo.test.ts", false, false],
    ])("architecture(%s) -> relevant=%s primary=%s", (path, relevant, primary) => {
      expect({
        primary: ProjectPolicy.isPrimaryArchitecturePath(path),
        relevant: ProjectPolicy.isArchitectureRelevant(path),
      }).toEqual({
        primary,
        relevant,
      });
    });
  });

  describe("entrypoints", () => {
    it.each([
      ["src/main.ts", true],
      ["src/server/service.ts", true],
      ["index.ts", true],
      ["src/main.test.ts", false],
      ["package.json", false],
      ["deploy/main.tf", false],
      ["scripts/build.ts", false],
      ["package-lock.json", false],
      ["README.md", false],
      ["docs/api/guide.md", false],
      ["src/app.min.js", false],
      ["main.ts/nested.ts", false],
    ])("isPrimaryEntrypoint(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isPrimaryEntrypoint(path)).toBe(expected);
    });
  });

  describe("primary API surface", () => {
    it.each([
      ["src/server/api/route.ts", true],
      ["src/features/auth/service.ts", true],
      ["public/logo.png", false],
      ["package.json", false],
      ["scripts/build.ts", false],
      ["package-lock.json", false],
      ["deploy/main.tf", false],
      ["docs/api/guide.md", false],
      ["scripts/api/handler.ts", false],
      ["app/api/route.ts", true],
      ["infra/api/route.ts", true],
    ])("isPrimaryApiSurface(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isPrimaryApiSurface(path)).toBe(expected);
    });
  });

  describe("barrel files", () => {
    it.each([
      ["src/features/auth/index.ts", true],
      ["src/index.ts", false],
      ["src/pages/foo/index.ts", false],
      ["src/api/users/index.ts", false],
      ["src/features/auth/service.ts", false],
      ["server/foo/bar/index.ts", false],
      ["features/index.ts", false],
      ["packages/app/foo/index.ts", true],
      // A directory named "index.ts" must not make its children look like a barrel.
      ["src/features/auth/index.ts/nested.ts", false],
    ])("isLikelyBarrelFile(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isLikelyBarrelFile(path)).toBe(expected);
    });
  });

  describe("structure candidates", () => {
    it.each([
      ["src/server/service.ts", true],
      ["src/server/api/route.ts", true],
      ["package.json", true],
      ["public/logo.png", false],
      ["src/features/auth/index.ts", false],
      ["package-lock.json", false],
      ["infra/main.tf", false],
    ])("isStructureCandidate(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isStructureCandidate(path)).toBe(expected);
    });
  });

  describe("complexity and framework candidates", () => {
    it.each([
      ["src/server/service.ts", true],
      ["src/server/api/route.ts", true],
      ["public/logo.png", false],
      ["package.json", false],
      ["docs/guide.md", false],
      ["scripts/build.ts", false],
      ["package-lock.json", false],
      ["src/features/auth/index.ts", false],
      ["src/generated/api/route.ts", false],
      ["scripts/api/handler.ts", false],
      ["src/api/config.yml", false],
      ["src/app.min.js", false],
      ["infra/main.tf", false],
    ])("isUsefulComplexityCandidate(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isUsefulComplexityCandidate(path)).toBe(expected);
    });

    it.each([
      ["src/server/service.ts", true],
      ["api/handler.ts", true],
      ["scripts/build.ts", false],
      ["package-lock.json", false],
      ["deploy/main.tf", false],
      ["docs/guide.md", false],
      ["docs/api/guide.md", false],
      ["scripts/api/handler.ts", false],
      ["infra/api/route.ts", true],
      [".git/config", false],
    ])("isFrameworkFactSource(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isFrameworkFactSource(path)).toBe(expected);
    });
  });

  describe("file policy exclusions", () => {
    it.each([
      ["secrets/private.pem", true],
      [".git/config", true],
      ["docs/guide.md", true],
      ["src/generated/client.ts", true],
      ["src/foo.test.ts", true],
      ["assets/app.css", true],
      ["scripts/build.ts", true],
      ["bun.lock", true],
      ["src/server/service.ts", false],
    ])("isExcludedByFilePolicy(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isExcludedByFilePolicy(path)).toBe(expected);
    });

    it.each([
      ["assets/app.css", true],
      ["bench/perf.ts", true],
      ["docs/guide.md", true],
      ["src/generated/client.ts", true],
      ["src/foo.test.ts", true],
      ["src/server/service.ts", false],
    ])("isPrimaryContourExcluded(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isPrimaryContourExcluded(path)).toBe(expected);
    });

    it.each([
      ["src/assets/app.css", false],
      ["src/package.json", false],
      ["src/bench/perf.ts", false],
      ["src/docs/guide.md", false],
      ["src/generated/client.ts", false],
      ["src/foo.test.ts", false],
      ["src/scripts/build.ts", false],
      ["foo/bar.xyz", false],
      ["src/server/service.ts", true],
      ["api/handler.ts", true],
    ])("isRuntimeSource(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isRuntimeSource(path)).toBe(expected);
    });
  });

  describe("graph preview candidates", () => {
    it.each([
      ["src/server/service.ts", true],
      ["package.json", true],
      ["docs/guide.md", false],
      ["bun.lock", false],
      ["infra/main.tf", false],
      ["bench/perf.ts", false],
    ])("isGraphPreviewCandidate(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isGraphPreviewCandidate(path)).toBe(expected);
    });
  });

  describe("filterPrimaryApiSurfacePaths", () => {
    it("dedupes and keeps only API-surface paths", () => {
      const paths = [
        "src/server/api/route.ts",
        "src/server/api/route.ts",
        "docs/guide.md",
        "src/server/service.ts",
      ];

      expect(ProjectPolicy.filterPrimaryApiSurfacePaths(paths)).toEqual([
        "src/server/api/route.ts",
        "src/server/service.ts",
      ]);
    });

    it("applies a limit after deduping", () => {
      const paths = ["src/a/api/one.ts", "src/a/api/two.ts"];

      expect(ProjectPolicy.filterPrimaryApiSurfacePaths(paths, 1)).toEqual(["src/a/api/one.ts"]);
    });
  });

  describe("filterPrimaryEntrypointPaths", () => {
    it("prefers non-barrel entrypoints", () => {
      const paths = ["src/features/auth/index.ts", "src/main.ts"];

      expect(ProjectPolicy.filterPrimaryEntrypointPaths(paths)).toEqual(["src/main.ts"]);
    });

    it("falls back to barrels when no other entrypoint exists", () => {
      const paths = ["src/features/auth/index.ts"];

      expect(ProjectPolicy.filterPrimaryEntrypointPaths(paths)).toEqual([
        "src/features/auth/index.ts",
      ]);
    });

    it("drops paths that are not entrypoints", () => {
      expect(
        ProjectPolicy.filterPrimaryEntrypointPaths(["src/main.ts", "public/logo.png"]),
      ).toEqual(["src/main.ts"]);
    });

    it("applies a limit after preferring non-barrels", () => {
      const paths = ["src/main.ts", "src/app.ts", "index.ts"];

      expect(ProjectPolicy.filterPrimaryEntrypointPaths(paths, 2)).toEqual([
        "src/main.ts",
        "src/app.ts",
      ]);
    });
  });

  describe("classifyPath", () => {
    it("marks a primary API route as an architecture-relevant entrypoint", () => {
      const explanation = ProjectPolicy.classifyPath("src/server/api/route.ts");

      expect(explanation).toEqual({
        categories: ["runtime-source"],
        groupId: "src/server/api",
        ignored: false,
        isApiSurface: true,
        isArchitectureRelevant: true,
        isEntrypoint: true,
        isGraphPreviewCandidate: true,
        isLowSignalConfig: false,
        isRuntimeSource: true,
        reasons: [
          "primary-entrypoint",
          "api-surface",
          "architecture-relevant",
          "graph-preview-candidate",
        ],
        semanticKinds: ["api", "backend"],
        sensitive: false,
      });
    });

    it("marks a frontend service as architecture-relevant", () => {
      const explanation = ProjectPolicy.classifyPath("src/features/auth/service.ts");

      expect(explanation.categories).toEqual(["runtime-source"]);
      expect(explanation.groupId).toBe("src/features/auth");
      expect(explanation.isEntrypoint).toBe(true);
      expect(explanation.reasons).toContain("architecture-relevant");
      expect(explanation.semanticKinds).toEqual(["frontend"]);
    });

    it("records a low-signal config reason", () => {
      const explanation = ProjectPolicy.classifyPath("bun.lock");

      expect(explanation.categories).toEqual(["config"]);
      expect(explanation.isLowSignalConfig).toBe(true);
      expect(explanation.reasons).toEqual(["low-signal-config"]);
      expect(explanation.semanticKinds).toEqual(["config"]);
    });

    it("records a sensitive reason and excludes the file from previews", () => {
      const explanation = ProjectPolicy.classifyPath("secrets/private.pem");

      expect(explanation.categories).toEqual([]);
      expect(explanation.isGraphPreviewCandidate).toBe(false);
      expect(explanation.reasons).toEqual(["sensitive"]);
      expect(explanation.sensitive).toBe(true);
    });

    it("records an ignored reason for injected directories", () => {
      const explanation = ProjectPolicy.classifyPath("public/logo.png");

      expect(explanation.categories).toEqual(["asset"]);
      expect(explanation.ignored).toBe(true);
      expect(explanation.reasons).toEqual(["ignored-by-policy"]);
    });

    it("treats docs as secondary evidence only", () => {
      const explanation = ProjectPolicy.classifyPath("docs/guide.md");

      expect(explanation.categories).toEqual(["docs"]);
      expect(explanation.groupId).toBe("docs");
      expect(explanation.isArchitectureRelevant).toBe(false);
      expect(explanation.isEntrypoint).toBe(false);
      expect(explanation.isGraphPreviewCandidate).toBe(false);
      expect(explanation.reasons).toEqual([]);
    });

    it("treats infra files as secondary evidence even when they are runtime source", () => {
      const explanation = ProjectPolicy.classifyPath("src/infra/deploy.ts");

      expect(explanation.categories).toEqual(["infra", "runtime-source"]);
      expect(explanation.isArchitectureRelevant).toBe(true);
      expect(explanation.isApiSurface).toBe(false);
      expect(explanation.isEntrypoint).toBe(false);
      expect(explanation.isGraphPreviewCandidate).toBe(true);
      expect(explanation.reasons).toEqual(["architecture-relevant", "graph-preview-candidate"]);
      expect(explanation.semanticKinds).toEqual(["infrastructure"]);
    });
  });
});
