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

  describe("deriveGroupId", () => {
    it.each([
      ["/", "other"],
      ["src", "src"],
      [".github/workflows/ci.yml", ".github"],
      ["src/main/resources/application.yml", "src/main/resources"],
      ["src/test/resources/data.json", "src/test/resources"],
      ["src/main/java/com/foo/Foo.java", "src/main/java/com"],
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
      ["src/random", true],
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
    ])("getSemanticKinds(%s) === %j", (path, expected) => {
      expect(ProjectPolicy.getSemanticKinds(path)).toEqual(expected);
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
    ])("isFrameworkFactSource(%s) === %s", (path, expected) => {
      expect(ProjectPolicy.isFrameworkFactSource(path)).toBe(expected);
    });
  });

  describe("graph preview candidates", () => {
    it.each([
      ["src/server/service.ts", true],
      ["package.json", true],
      ["docs/guide.md", false],
      ["bun.lock", false],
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
