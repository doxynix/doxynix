import { describe, expect, it } from "vitest";

import type { FileSignals } from "./discovery.types";
import { collectStructuralSignals, scoreStructuralModularity } from "./structure";

const makeSignals = (path: string, overrides: Partial<FileSignals> = {}): FileSignals => ({
  analysisMode: "typescript-ast",
  apiSurface: 2,
  complexityMetrics: { complexity: 5, maxNesting: 2 },
  confidence: 90,
  entrypointHint: true,
  entrypointRefs: [{ confidence: 90, kind: "runtime", path, reason: "main" }],
  exports: 3,
  frameworkHints: [],
  imports: ["./util"],
  path,
  routes: [],
  source: "extraction",
  symbols: [],
  ...overrides,
});

describe("structure.ts", () => {
  describe("collectStructuralSignals", () => {
    it("assembles structural signals and graph preview edges from analyzed files", async () => {
      const files = [
        { content: "import './util';", path: "src/app.ts" },
        { content: "export const x = 1;", path: "src/util.ts" },
        { content: "{}", path: "tsconfig.json" },
      ];

      const fileSignalsByPath = new Map<string, FileSignals>([
        ["src/app.ts", makeSignals("src/app.ts", { imports: ["./util"] })],
        ["src/util.ts", makeSignals("src/util.ts", { entrypointHint: false, entrypointRefs: [] })],
        ["tsconfig.json", makeSignals("tsconfig.json", { analysisMode: "heuristic", imports: [] })],
      ]);

      const complexities = [
        { path: "src/app.ts", score: 10 },
        { path: "src/util.ts", score: 2 },
      ];

      const { evidence, structuralSignals } = await collectStructuralSignals(
        files,
        complexities,
        fileSignalsByPath,
      );

      expect(evidence).toBeDefined();
      expect(structuralSignals.entrypoints).toContain("src/app.ts");
      expect(structuralSignals.configInventory).toContain("tsconfig.json");
      expect(structuralSignals.graphPreviewEdges).toContainEqual({
        fromPath: "src/app.ts",
        toPath: "src/util.ts",
        weight: 1,
      });
    });

    it("skips unresolved and non-candidate edges and orders the rest deterministically", async () => {
      const files = [
        { content: "", path: "src/app.ts" },
        { content: "", path: "src/util.ts" },
        { content: "", path: "src/alpha.ts" },
        { content: "", path: "src/beta.ts" },
        { content: "", path: "src/zeta.ts" },
        { content: "", path: "src/entry.ts" },
        { content: "", path: "docs/guide.ts" },
        { content: "", path: "docs/helper.ts" },
      ];

      const fileSignalsByPath = new Map<string, FileSignals>([
        [
          "src/app.ts",
          makeSignals("src/app.ts", { imports: ["./util", "src/util.ts", "./missing"] }),
        ],
        [
          "src/util.ts",
          makeSignals("src/util.ts", { entrypointHint: false, entrypointRefs: [], imports: [] }),
        ],
        ["src/alpha.ts", makeSignals("src/alpha.ts", { imports: ["./util", "./beta"] })],
        ["src/beta.ts", makeSignals("src/beta.ts", { imports: [] })],
        ["src/zeta.ts", makeSignals("src/zeta.ts", { imports: ["./util"] })],
        ["src/entry.ts", makeSignals("src/entry.ts", { imports: ["../docs/helper"] })],
        ["docs/guide.ts", makeSignals("docs/guide.ts", { imports: ["./helper"] })],
        ["docs/helper.ts", makeSignals("docs/helper.ts", { imports: [] })],
      ]);

      const { structuralSignals } = await collectStructuralSignals(files, [], fileSignalsByPath);

      expect(structuralSignals.graphPreviewEdges).toEqual([
        { fromPath: "src/app.ts", toPath: "src/util.ts", weight: 2 },
        { fromPath: "src/alpha.ts", toPath: "src/beta.ts", weight: 1 },
        { fromPath: "src/alpha.ts", toPath: "src/util.ts", weight: 1 },
        { fromPath: "src/zeta.ts", toPath: "src/util.ts", weight: 1 },
      ]);
    });

    it("sorts the config inventory and recognizes a barrel file as a library entrypoint", async () => {
      const files = [
        { content: "", path: "src/lib/index.ts" },
        { content: "", path: "Dockerfile" },
        { content: "", path: "tsconfig.json" },
      ];

      const fileSignalsByPath = new Map<string, FileSignals>([
        [
          "src/lib/index.ts",
          makeSignals("src/lib/index.ts", {
            entrypointHint: false,
            entrypointRefs: [],
            exports: 3,
            imports: [],
          }),
        ],
        [
          "Dockerfile",
          makeSignals("Dockerfile", {
            analysisMode: "heuristic",
            entrypointHint: false,
            entrypointRefs: [],
            imports: [],
          }),
        ],
        [
          "tsconfig.json",
          makeSignals("tsconfig.json", {
            analysisMode: "heuristic",
            entrypointHint: false,
            entrypointRefs: [],
            imports: [],
          }),
        ],
      ]);

      const { structuralSignals } = await collectStructuralSignals(files, [], fileSignalsByPath);

      expect(structuralSignals.configInventory).toEqual(["Dockerfile", "tsconfig.json"]);
      expect(structuralSignals.entrypoints).toContain("src/lib/index.ts");
      expect(structuralSignals.graphPreviewEdges).toEqual([]);
    });
  });

  describe("scoreStructuralModularity", () => {
    it("returns a near-perfect score for an acyclic, low-hotspot structure", () => {
      const score = scoreStructuralModularity({
        dependencyCycles: [],
        dependencyHotspots: [
          { exports: 1, inbound: 1, outbound: 1, path: "a.ts" },
          { exports: 1, inbound: 2, outbound: 1, path: "b.ts" },
        ],
        orphanModules: [],
      });

      expect(score).toBe(96);
    });

    it("penalizes cycles, orphans, and heavy hotspot concentration", () => {
      const score = scoreStructuralModularity({
        dependencyCycles: [
          ["a", "b", "a"],
          ["c", "d", "c"],
        ],
        dependencyHotspots: [
          { exports: 10, inbound: 20, outbound: 5, path: "hot.ts" },
          { exports: 8, inbound: 18, outbound: 3, path: "core.ts" },
        ],
        orphanModules: ["src/legacy/unused.ts", "src/old/unused.ts"],
      });

      expect(score).toBe(43);
    });

    it("clamps every penalty at its maximum", () => {
      const score = scoreStructuralModularity({
        dependencyCycles: Array.from({ length: 10 }, (_, index) => [`a${index}`, "b", `a${index}`]),
        dependencyHotspots: [{ exports: 1, inbound: 100, outbound: 1, path: "hot.ts" }],
        orphanModules: Array.from({ length: 20 }, (_, index) => `src/orphan-${index}.ts`),
      });

      expect(score).toBe(15);
    });

    it("treats an empty hotspot list as zero average inbound", () => {
      const score = scoreStructuralModularity({
        dependencyCycles: [],
        dependencyHotspots: [],
        orphanModules: [],
      });

      expect(score).toBe(100);
    });
  });
});
