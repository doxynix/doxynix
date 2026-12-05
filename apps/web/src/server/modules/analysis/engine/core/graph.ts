import { analyzeGraph, type Edge } from "graph-cycles";
import { DirectedGraph } from "graphology";
import { hasCycle } from "graphology-dag";
import { basename, dirname, join, normalize } from "pathe";
import * as z from "zod";

import { getKnownLanguageExtensions } from "@/server/utils/language-metadata";

import { SCHEMA_LIMITS } from "./scoring-constants";

type AliasRule = {
  prefix: string;
  targets: string[];
};

export function isLikelyInternalImportSpecifier(spec: string): boolean {
  const t = spec.trim();
  return t.startsWith(".") || /^[@~]{1,2}\//u.test(t) || t.startsWith("#");
}

const RELATIVE_IMPORT_SUFFIXES = [
  "",
  ...getKnownLanguageExtensions(),
  "/index.ts",
  "/index.js",
  "/__init__.py",
];

export function resolveRelativeImport(
  fromPath: string,
  importPath: string,
  fileSet: Set<string>,
): null | string {
  // Checked before normalization: `pathe.normalize("./utils")` is `"utils"`, so normalizing first
  // makes every single-dot import look like a bare package name.
  const trimmedImport = importPath.trim();

  if (!trimmedImport.startsWith(".")) {
    return null;
  }

  const basePath = normalize(join(dirname(fromPath), trimmedImport));

  for (const suffix of RELATIVE_IMPORT_SUFFIXES) {
    const candidate = `${basePath}${suffix}`;
    if (fileSet.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

function resolveAliasImport(
  importPath: string,
  fileSet: Set<string>,
  aliasRules: AliasRule[],
): null | string {
  if (aliasRules.length === 0) {
    return null;
  }

  for (const rule of aliasRules) {
    if (!importPath.startsWith(rule.prefix)) {
      continue;
    }
    const suffix = importPath.slice(rule.prefix.length).replace(/^\/+/u, "");

    for (const target of rule.targets) {
      const candidateBase = normalize(join(target, suffix));
      for (const importSuffix of RELATIVE_IMPORT_SUFFIXES) {
        const candidate = `${candidateBase}${importSuffix}`;
        if (fileSet.has(candidate)) {
          return candidate;
        }
      }
    }
  }

  return null;
}

export function resolveModuleImport(
  importPath: string,
  fileSet: Set<string>,
  filesByBaseName: Map<string, string[]>,
  aliasRules: AliasRule[] = [],
): null | string {
  const aliasResolved = resolveAliasImport(importPath, fileSet, aliasRules);
  if (aliasResolved != null) {
    return aliasResolved;
  }

  const normalizedImport = normalize(importPath);

  const candidates = [
    normalizedImport,
    `${normalizedImport}.ts`,
    `${normalizedImport}.js`,
    `${normalizedImport}.py`,
    `${normalizedImport}.go`,
    `${normalizedImport}.java`,
    `${normalizedImport}.kt`,
    `${normalizedImport}.cs`,
    `${normalizedImport}.php`,
    `${normalizedImport}.rb`,
    `${normalizedImport}.rs`,
    `${normalizedImport}.bsl`,
    `${normalizedImport}/__init__.py`,
    `${normalizedImport}/index.ts`,
    `${normalizedImport}/index.js`,
  ].map((path) => normalize(path));

  for (const candidate of candidates) {
    if (fileSet.has(candidate)) {
      return candidate;
    }
  }

  const lastSegment = basename(normalizedImport);

  const fileNameCandidates = [
    lastSegment,
    `${lastSegment}.ts`,
    `${lastSegment}.js`,
    `${lastSegment}.py`,
    `${lastSegment}.go`,
    `${lastSegment}.java`,
    `${lastSegment}.kt`,
    `${lastSegment}.cs`,
    `${lastSegment}.php`,
    `${lastSegment}.rb`,
    `${lastSegment}.rs`,
    `${lastSegment}.bsl`,
  ];

  for (const fileName of fileNameCandidates) {
    const matches = filesByBaseName.get(fileName.toLowerCase());
    if (matches != null && matches.length > 0) {
      if (matches.length === 1) {
        return matches[0]!;
      }
      const tsMatch = matches.find((m) => m.endsWith(".ts"));
      if (tsMatch != null) {
        return tsMatch;
      }
      return matches[0]!;
    }
  }

  return null;
}

// Only the `tsconfig.json` parts this module reads; `looseObject` ignores every other
// compiler option instead of rejecting it.
const TsconfigPathsSchema = z.looseObject({
  compilerOptions: z.looseObject({
    baseUrl: z.string().optional(),
    paths: z.record(z.string(), z.array(z.string())).optional(),
  }),
});

function parseJsonWithComments(text: string): z.infer<typeof TsconfigPathsSchema> | null {
  try {
    const clean = text
      .replaceAll(/\/\*[\s\S]*?\*\//g, "")
      .replaceAll(/(^|[^\\:])\/\/.*$/gm, "$1")
      .replaceAll(/,\s*([\]}])/g, "$1");
    const parsed: unknown = JSON.parse(clean);
    const result = TsconfigPathsSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function collectAliasRules(files: Array<{ content: string; path: string }>): AliasRule[] {
  const rules: AliasRule[] = [];

  for (const file of files) {
    const normalizedPath = normalize(file.path);
    if (!/\/tsconfig(?:\.[^/]+)?\.json$/iu.test(normalizedPath)) {
      continue;
    }

    try {
      const parsed = parseJsonWithComments(file.content);
      if (parsed == null) {
        continue;
      }

      const { baseUrl = ".", paths } = parsed.compilerOptions;
      if (paths == null) {
        continue;
      }

      for (const [rawAlias, rawTargets] of Object.entries(paths)) {
        if (rawTargets.length === 0) {
          continue;
        }

        const starIndex = rawAlias.indexOf("*");
        const prefix = starIndex === -1 ? rawAlias : rawAlias.slice(0, starIndex);

        const targets = rawTargets.map((target) => {
          const targetStarIndex = target.indexOf("*");
          const cleanTarget = targetStarIndex === -1 ? target : target.slice(0, targetStarIndex);
          return normalize(join(dirname(normalizedPath), baseUrl, cleanTarget));
        });

        rules.push({ prefix, targets });
      }
    } catch {
      // Best-effort helper only.
    }
  }

  return rules;
}

export function findDependencyCycles(graphMap: Map<string, Set<string>>): string[][] {
  const graph = new DirectedGraph();

  for (const [node, edges] of graphMap.entries()) {
    if (!graph.hasNode(node)) {
      graph.addNode(node);
    }
    for (const edge of edges) {
      if (!graph.hasNode(edge)) {
        graph.addNode(edge);
      }
      if (!graph.hasEdge(node, edge)) {
        graph.addEdge(node, edge);
      }
    }
  }

  if (!hasCycle(graph)) {
    return [];
  }

  const mutableGraphData: Array<Edge> = [];
  const allNodes = new Set<string>();

  for (const [node, edges] of graphMap.entries()) {
    allNodes.add(node);
    for (const edge of edges) {
      allNodes.add(edge);
    }
  }

  for (const node of allNodes) {
    const edges = graphMap.get(node);
    mutableGraphData.push([node, edges ? Array.from(edges) : []]);
  }

  const analysis = analyzeGraph(mutableGraphData);
  const detectedCycles: string[][] = analysis.cycles;

  return detectedCycles
    .toSorted((left, right) => left.length - right.length)
    .slice(0, SCHEMA_LIMITS.maxCyclesDetected);
}
