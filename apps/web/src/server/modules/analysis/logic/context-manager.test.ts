import { describe, expect, it } from "vitest";

import { countTokens } from "@/server/modules/analysis/ai/tokenizer";

import type { AiContextStage } from "./context-manager";
import { buildStageContextPack } from "./context-manager";

const ARCHITECT_FILE_LIMIT = 4000;
const CDATA_OPEN = "<![CDATA[\n";
const CDATA_CLOSE = "\n]]>";
const EMERGENCY_MARKER = "\n/* ...emergency truncated... */";

const BUDGET_DROP_REASONS = new Set(["budget", "secondary-no-budget"]);

const STAGE_SCORES: Array<[AiContextStage, string, number, string]> = [
  ["architect", "package.json", 125, "root-manifest"],
  ["writer_api", "package.json", 125, "root-manifest"],
  ["writer_architecture", "package.json", 125, "root-manifest"],
  ["writer_contributing", "package.json", 125, "root-manifest"],
  ["writer_readme", "package.json", 140, "root-manifest"],
  ["architect", "vite.config.ts", 50, "config-support"],
  ["writer_architecture", "vite.config.ts", 50, "config-support"],
  ["writer_contributing", "vite.config.ts", 60, "config-support"],
  ["writer_readme", "vite.config.ts", 65, "config-evidence"],
  ["architect", "src/server/modules/orders/orders.schema.ts", 125, "primary-architecture"],
  ["writer_api", "src/server/modules/orders/orders.schema.ts", 185, "api-evidence"],
  [
    "writer_architecture",
    "src/server/modules/orders/orders.schema.ts",
    110,
    "primary-architecture",
  ],
  ["writer_readme", "src/server/modules/orders/orders.schema.ts", 110, "primary-architecture"],
  ["writer_api", "src/server/modules/orders/orders.router.ts", 145, "api-evidence"],
  ["writer_api", "src/server/modules/orders/orders.types.ts", 140, "primary-architecture"],
  ["writer_api", "src/server/modules/orders/orders.dto.ts", 185, "api-evidence"],
  ["writer_api", "prisma/orders.zmodel", 135, "config-support"],
  ["writer_api", "schema.prisma", 135, "config-support"],
  ["writer_api", "apps/web/prisma/schema.prisma", 135, "config-support"],
  ["writer_api", "docs/orders.schema.ts", 35, "api-evidence"],
  ["writer_contributing", "scripts/build.ts", 50, "tooling-evidence"],
  ["writer_contributing", "infra/main.tf", 30, "secondary-support"],
  ["writer_api", "README.md", -10, "root-manifest"],
];

function longConfig(marker: string) {
  return JSON.stringify({
    compilerOptions: {
      declaration: true,
      paths: { [marker]: ["src/index.ts"] },
      target: "es2022",
    },
    description: `configuration payload for ${marker} `.repeat(60),
    include: ["src/**/*.ts"],
  });
}

function longSourceFile(name: string, lineCount: number) {
  const lines = Array.from(
    { length: lineCount },
    (_, index) => `export const ${name}${index} = "value-${index}";`,
  );
  return lines.join("\n");
}

function packedBlocks(context: string) {
  return context.split("</file>").filter((block) => block.includes(CDATA_OPEN));
}

function packedContent(block: string) {
  return block.slice(block.indexOf(CDATA_OPEN) + CDATA_OPEN.length, block.lastIndexOf(CDATA_CLOSE));
}

// Fixture sizing only: the boundary is defined in tokens, so the input is grown until the
// tokenizer reports the stage limit. No assertion derives from these counts.
async function contentAtTokenCount(target: number) {
  const build = (lineCount: number, padding: string) =>
    `${longSourceFile("limit", lineCount)}\n// ${padding}`;
  const pad = (length: number) =>
    Array.from({ length }, (_, index) => String.fromCodePoint(97 + (index % 26))).join("");

  let lowLineCount = 1;
  let highLineCount = 2000;
  while (lowLineCount < highLineCount) {
    const middle = Math.ceil((lowLineCount + highLineCount) / 2);
    if ((await countTokens(build(middle, ""))) <= target) {
      lowLineCount = middle;
    } else {
      highLineCount = middle - 1;
    }
  }

  for (let lineCount = lowLineCount; lineCount >= lowLineCount - 2; lineCount -= 1) {
    for (let padding = 0; padding <= 120; padding += 1) {
      const candidate = build(lineCount, pad(padding));
      if ((await countTokens(candidate)) === target) {
        return candidate;
      }
    }
  }

  throw new Error(`could not build content with exactly ${target} tokens`);
}

describe("buildStageContextPack", () => {
  // breaks when: the ProjectPolicy.isSensitive() guard in the candidate map is removed
  it("drops a sensitive path with reason 'sensitive' and keeps it out of the context", async () => {
    const pack = await buildStageContextPack({
      files: [
        { content: "DATABASE_URL=postgres://user:pass@db.internal/app", path: ".env.production" },
        { content: 'export const health = "ok";', path: "src/server/core/health.ts" },
      ],
      stage: "architect",
    });

    expect(pack.debug.dropped).toEqual([
      { path: ".env.production", reason: "sensitive", score: 0 },
    ]);
    expect(pack.debug.selectedEvidencePaths).toEqual(["src/server/core/health.ts"]);
    expect(pack.context).not.toContain("DATABASE_URL");
    expect(pack.context).not.toContain(".env.production");
  });

  // breaks when: stageAllowsFile() stops rejecting docs-like paths for the stage
  it("drops a path the stage disallows with reason 'stage-filter'", async () => {
    for (const stage of ["architect", "writer_architecture", "writer_contributing"] as const) {
      const pack = await buildStageContextPack({
        files: [
          { content: "policy: strict", path: "docs/config.yml" },
          { content: '{"name":"fixture"}', path: "package.json" },
        ],
        stage,
      });

      expect(pack.debug.dropped).toEqual([
        { path: "docs/config.yml", reason: "stage-filter", score: 0 },
      ]);
      expect(pack.debug.selectedEvidencePaths).toEqual(["package.json"]);
      expect(pack.context).not.toContain("policy: strict");
    }
  });

  // breaks when: a stage's allow-list admits a path it excludes
  it.each([
    ["architect", "scripts/build.ts"],
    ["writer_api", "scripts/build.ts"],
    ["writer_contributing", "src/server/core/registry.ts"],
    ["writer_readme", "scripts/build.ts"],
  ] as const)("drops %s %s as stage-filter", async (stage, path) => {
    const pack = await buildStageContextPack({
      files: [{ content: 'export const value = "x";', path }],
      stage,
    });

    expect(pack.debug.selected).toEqual([]);
    expect(pack.debug.dropped).toEqual([{ path, reason: "stage-filter", score: 0 }]);
  });

  // breaks when: the `currentTotalTokens + totalWithXmlTokens > budgetTokens` guard stops dropping
  it("keeps the selection inside maxTokens and accounts for every other file as a budget drop", async () => {
    const files = [
      { content: '{"extends":"./tsconfig.base.json"}', path: "apps/web/tsconfig.base.json" },
      { content: longConfig("web"), path: "apps/web/tsconfig.json" },
      { content: longConfig("build"), path: "apps/web/tsconfig.build.json" },
    ];

    const pack = await buildStageContextPack({ files, maxTokens: 300, stage: "architect" });

    expect(pack.debug.selectedEvidencePaths).toEqual(["apps/web/tsconfig.base.json"]);
    expect(pack.debug.selectedTokens).toBeLessThanOrEqual(300);
    expect(pack.debug.dropped).toHaveLength(2);
    for (const drop of pack.debug.dropped) {
      expect(BUDGET_DROP_REASONS.has(drop.reason)).toBe(true);
    }
    const accountedPaths = [
      ...pack.debug.selectedEvidencePaths,
      ...pack.debug.dropped.map((drop) => drop.path),
    ];
    expect(accountedPaths.sort()).toEqual(files.map((file) => file.path).sort());
    expect(pack.context).not.toContain("apps/web/tsconfig.build.json");
    expect(pack.debug.overflowPrevented).toBe(false);
  });

  // breaks when: the `if (!content)` check stops dropping content the optimizer cleaned to nothing
  it("drops content the optimizer cleans to nothing with reason 'empty-after-clean'", async () => {
    const pack = await buildStageContextPack({
      files: [
        {
          content: "/* Copyright 2026 Acme. Licensed under the MIT license. */\n\n",
          path: "apps/web/tsconfig.legacy.json",
        },
        { content: '{"extends":"./tsconfig.json"}', path: "apps/web/tsconfig.json" },
        { path: "apps/web/tsconfig.empty.json" },
      ],
      stage: "architect",
    });

    expect(pack.debug.dropped).toEqual([
      expect.objectContaining({
        path: "apps/web/tsconfig.legacy.json",
        reason: "empty-after-clean",
      }),
      expect.objectContaining({
        path: "apps/web/tsconfig.empty.json",
        reason: "empty-after-clean",
      }),
    ]);
    expect(pack.debug.selectedEvidencePaths).toEqual(["apps/web/tsconfig.json"]);
    expect(pack.context).not.toContain("Licensed under the MIT license");
  });

  // breaks when: the per-file `fileTokens > perFileTokenLimit` skeletonization is removed
  it("skeletonizes a file above the stage limit and selects it with truncated: true", async () => {
    const source = `export const catalog = {\n${Array.from(
      { length: 900 },
      (_, index) => `  entry${index}: "value-${index}",`,
    ).join("\n")}\n};`;

    const pack = await buildStageContextPack({
      files: [{ content: source, path: "src/server/domain/catalog.ts" }],
      stage: "architect",
    });

    expect(pack.debug.selected).toHaveLength(1);
    expect(pack.debug.selected[0]).toMatchObject({
      path: "src/server/domain/catalog.ts",
      truncated: true,
    });
    expect(pack.context).toContain("/* ... implementation hidden ... */");
    expect(pack.context).not.toContain("entry899");
    expect(pack.debug.selectedTokens).toBeLessThanOrEqual(210_000);
  });

  // breaks when: the per-file limit comparison becomes inclusive (`>=`)
  it("keeps a file that sits exactly on the stage per-file limit", async () => {
    const content = await contentAtTokenCount(ARCHITECT_FILE_LIMIT);

    const pack = await buildStageContextPack({
      files: [{ content, path: "src/server/domain/limit.ts" }],
      stage: "architect",
    });

    expect(pack.debug.selected).toEqual([
      expect.objectContaining({
        path: "src/server/domain/limit.ts",
        tokens: 4015,
        truncated: false,
      }),
    ]);
    expect(pack.debug.selectedTokens).toBe(4015);
  });

  // breaks when: the emergency slice stops accounting for already-selected tokens, its 2×/–20
  // sizing changes, or the recorded token count uses a different XML envelope than the pack output
  it("emergency-truncates a preferred file to exactly the remaining character budget", async () => {
    const pack = await buildStageContextPack({
      files: [
        { content: longSourceFile("order", 300), path: "src/server/domain/orders.ts" },
        { content: '{"name":"fixture"}', path: "package.json" },
      ],
      maxTokens: 800,
      preferredPaths: ["package.json", "src/server/domain/orders.ts"],
      stage: "architect",
    });

    expect(pack.debug.selected.map((entry) => entry.path)).toEqual([
      "package.json",
      "src/server/domain/orders.ts",
    ]);
    expect(pack.debug.selected[1]).toMatchObject({ reason: "preferred-evidence", truncated: true });
    expect(pack.debug.dropped).toEqual([]);

    const blocks = packedBlocks(pack.context);
    const [firstSelected] = pack.debug.selected;
    expect(blocks).toHaveLength(2);
    expect(firstSelected?.path).toBe("package.json");

    const emergencyContent = packedContent(blocks.at(1) ?? "");
    expect(emergencyContent.endsWith(EMERGENCY_MARKER)).toBe(true);
    expect(emergencyContent.slice(0, -EMERGENCY_MARKER.length).length).toBe(
      2 * (pack.debug.budgetTokens - (firstSelected?.tokens ?? 0) - 20),
    );

    const accounted = await Promise.all(
      blocks.map(async (block) => (await countTokens(packedContent(block))) + 15),
    );
    expect(pack.debug.selectedTokens).toBe(accounted.reduce((total, tokens) => total + tokens, 0));
    expect(pack.debug.selectedTokens).toBeLessThanOrEqual(800);
  });

  // breaks when: the emergency truncation floor admits a slice that cannot hold anything useful
  it("drops a preferred file when the remaining budget cannot fit an emergency slice", async () => {
    const pack = await buildStageContextPack({
      files: [{ content: longSourceFile("order", 300), path: "src/server/domain/orders.ts" }],
      maxTokens: 220,
      preferredPaths: ["src/server/domain/orders.ts"],
      stage: "architect",
    });

    expect(pack.debug.selected).toEqual([]);
    expect(pack.debug.dropped).toEqual([
      { path: "src/server/domain/orders.ts", reason: "secondary-no-budget", score: 180 },
    ]);
    expect(pack.debug.overflowPrevented).toBe(false);
    expect(pack.context).toBe("");
  });

  // breaks when: candidates stop being sorted by score, or buildSelectionReason() picks another label
  it("orders selected files by score and labels each reason for the stage", async () => {
    const pack = await buildStageContextPack({
      files: [
        { content: '{"extends":"./tsconfig.base.json"}', path: "apps/web/tsconfig.json" },
        { content: longSourceFile("order", 1), path: "src/server/domain/orders.ts" },
        { content: '{"name":"fixture"}', path: "package.json" },
      ],
      stage: "architect",
    });

    expect(pack.debug.selected.map((entry) => entry.path)).toEqual([
      "package.json",
      "src/server/domain/orders.ts",
      "apps/web/tsconfig.json",
    ]);
    expect(pack.debug.selected.map((entry) => entry.reason)).toEqual([
      "root-manifest",
      "primary-architecture",
      "config-support",
    ]);
    expect(pack.debug.selected.map((entry) => entry.truncated)).toEqual([false, false, false]);
    expect(pack.debug.budgetTokens).toBe(210_000);
    expect(pack.context).toContain('</file>\n\n<file path="src/server/domain/orders.ts">');
    const positions = pack.debug.selectedEvidencePaths.map((path) =>
      pack.context.indexOf(`path="${path}"`),
    );
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
  });

  // breaks when: a stage bonus/penalty in scoreFile() or a label in buildSelectionReason() changes
  it.each(STAGE_SCORES)(
    "scores %s %s at %d with reason '%s'",
    async (stage, path, score, reason) => {
      const pack = await buildStageContextPack({
        files: [{ content: `/* ${path} */\nbody`, path }],
        stage,
      });

      expect(pack.debug.selected).toEqual([
        expect.objectContaining({ path, reason, score, truncated: false }),
      ]);
    },
  );

  // breaks when: buildSelectionReason() stops gating the "tooling-evidence" label on the
  // writer_contributing stage, so a tooling directory masks the path's api role
  it("labels an api router in a tooling directory by its api role in the writer_api stage", async () => {
    const pack = await buildStageContextPack({
      files: [{ content: "export const routes = {};", path: "scripts/orders.router.ts" }],
      stage: "writer_api",
    });

    expect(pack.debug.selected).toEqual([
      expect.objectContaining({
        path: "scripts/orders.router.ts",
        reason: "api-evidence",
        score: 75,
      }),
    ]);
  });

  // breaks when: isRootManifest() stops separating the repository root from a nested same-name file
  it("does not give a nested package.json the root-manifest bonus", async () => {
    const pack = await buildStageContextPack({
      files: [{ content: '{"name":"web"}', path: "apps/web/package.json" }],
      stage: "architect",
    });

    expect(pack.debug.selected).toEqual([
      expect.objectContaining({
        path: "apps/web/package.json",
        reason: "config-support",
        score: 95,
      }),
    ]);
  });

  // breaks when: the test-file penalty is skipped for a non-preferred test file, or applied to a preferred one
  it("applies the test-file penalty only when the test file is not preferred", async () => {
    const path = "src/server/orders.test.types.ts";
    const files = [{ content: 'export type Order = "x";', path }];
    const [nonPreferred, preferred] = await Promise.all([
      buildStageContextPack({ files, stage: "writer_api" }),
      buildStageContextPack({ files, preferredPaths: [path], stage: "writer_api" }),
    ]);

    expect(nonPreferred.debug.selected).toEqual([
      expect.objectContaining({ path, reason: "secondary-support", score: 0 }),
    ]);
    expect(preferred.debug.selected).toEqual([
      expect.objectContaining({ path, reason: "preferred-evidence", score: 140 }),
    ]);
  });

  // breaks when: path classification starts depending on the case of the input path
  it("classifies a mixed-case path exactly like its lowercase form", async () => {
    const [upper, lower] = await Promise.all([
      buildStageContextPack({
        files: [{ content: "export const a = 1;", path: "SRC/Server/Core/Health.ts" }],
        stage: "architect",
      }),
      buildStageContextPack({
        files: [{ content: "export const a = 1;", path: "src/server/core/health.ts" }],
        stage: "architect",
      }),
    ]);

    const shapeOf = (pack: Awaited<ReturnType<typeof buildStageContextPack>>) =>
      pack.debug.selected.map(({ reason, score, tokens, truncated }) => ({
        reason,
        score,
        tokens,
        truncated,
      }));

    expect(upper.debug.selected[0]?.path).toBe("SRC/Server/Core/Health.ts");
    expect(shapeOf(upper)).toEqual(shapeOf(lower));
    expect(shapeOf(lower)).toEqual([
      expect.objectContaining({ reason: "primary-architecture", score: 100 }),
    ]);
  });

  // breaks when: packed content keeps the whitespace that surrounds the source file
  it("packs file content trimmed of its surrounding whitespace", async () => {
    const pack = await buildStageContextPack({
      files: [{ content: "\n\n   const value = 1;   \n\n", path: "src/server/core/packed.ts" }],
      stage: "architect",
    });

    expect(pack.context).toContain(`${CDATA_OPEN}const value = 1;${CDATA_CLOSE}`);
    expect(pack.debug.selected[0]?.tokens).toBe((await countTokens("const value = 1;")) + 15);
  });

  // breaks when: a stage drops the `preferred` early-return, or admits a preferred asset anyway
  it("admits a preferred docs path its stage filters but never a preferred asset", async () => {
    const pack = await buildStageContextPack({
      files: [
        { content: "<svg></svg>", path: "public/logo.svg" },
        { content: "# Architecture guide\n\nHow the pieces fit.", path: "docs/guide.md" },
        { content: 'export const registry = "ok";', path: "src/server/core/registry.ts" },
      ],
      preferredPaths: ["public/logo.svg", "docs/guide.md"],
      stage: "architect",
    });

    expect(pack.debug.dropped).toEqual([
      { path: "public/logo.svg", reason: "stage-filter", score: 0 },
    ]);
    expect(pack.debug.selected).toEqual([
      expect.objectContaining({
        path: "src/server/core/registry.ts",
        reason: "primary-architecture",
      }),
      expect.objectContaining({ path: "docs/guide.md", reason: "preferred-evidence", score: 90 }),
    ]);
  });

  // breaks when: the budget comparison becomes inclusive (`>=`), dropping a file that exactly fills it
  it("keeps a file that exactly fills the token budget", async () => {
    const content = '{"name":"fixture","version":"1.0.0"}';
    const maxTokens = (await countTokens(content)) + 15;

    const pack = await buildStageContextPack({
      files: [{ content, path: "package.json" }],
      maxTokens,
      stage: "architect",
    });

    expect(pack.debug.dropped).toEqual([]);
    expect(pack.debug.selectedEvidencePaths).toEqual(["package.json"]);
    expect(pack.debug.selectedTokens).toBe(maxTokens);
    expect(pack.debug.budgetTokens).toBe(maxTokens);
  });

  // breaks when: the `currentTotalTokens >= budgetTokens` guard stops short-circuiting the loop
  it("selects nothing and reports overflow only for budget drops", async () => {
    const pack = await buildStageContextPack({
      files: [
        { content: "SECRET=1", path: ".env.production" },
        { content: '{"name":"fixture"}', path: "package.json" },
      ],
      maxTokens: 0,
      stage: "architect",
    });

    expect(pack.debug.selected).toEqual([]);
    expect(pack.debug.dropped).toEqual([
      { path: ".env.production", reason: "sensitive", score: 0 },
      { path: "package.json", reason: "budget", score: 125 },
    ]);
    expect(pack.debug.overflowPrevented).toBe(true);
    expect(pack.debug.selectedTokens).toBe(0);
    expect(pack.context).toBe("");
  });

  // breaks when: buildXml() stops splitting a CDATA terminator inside file content
  it("escapes a CDATA terminator in file content so the XML stays parseable", async () => {
    const pack = await buildStageContextPack({
      files: [{ content: 'export const closer = "]]>";', path: "src/server/core/xml.ts" }],
      stage: "architect",
    });

    expect(pack.context).toContain("]]]]><![CDATA[>");
    expect(pack.context).toContain("export const closer");
  });
});
