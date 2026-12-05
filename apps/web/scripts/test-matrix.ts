/**
 * Builds docs/testing/TEST-MATRIX.md from real artifacts only:
 *   - unit coverage: apps/web/coverage/coverage-summary.json (must be a FULL run)
 *   - mutation results: .test-audit/mutation-runs.md (one row per scoped campaign)
 * Anything without a source is printed as N/A. Nothing is estimated.
 *
 * Run from apps/web: `bun scripts/test-matrix.ts`
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const HERE = dirname(new URL(import.meta.url).pathname);
const WEB = join(HERE, "..");
const ROOT = join(WEB, "..", "..");
const OUT = join(ROOT, "docs/testing/TEST-MATRIX.md");
const COVERAGE = join(WEB, "coverage/coverage-summary.json");
const LEDGER = join(ROOT, ".test-audit/mutation-runs.md");

type Metric = { covered: number; total: number; pct: number };
type CovEntry = { branches: Metric; lines: Metric };

const allTests = [...new Bun.Glob("apps/web/src/**/*.test.ts").scanSync(ROOT)].sort((a, b) =>
  a.localeCompare(b),
);
const colocated = allTests.filter((file) => !file.includes("/src/tests/"));
const suites = allTests.filter((file) => file.includes("/src/tests/"));

const coverage: Record<string, CovEntry> = existsSync(COVERAGE)
  ? JSON.parse(readFileSync(COVERAGE, "utf8"))
  : {};
const coverageFiles = Object.keys(coverage).filter((key) => key !== "total").length;
const coverageIsFull = coverageFiles > 300;

type MutationRow = {
  killed: string;
  noCov: string;
  report: string;
  survived: string;
  testFile: string;
  total: string;
};

const norm = (path: string) => path.replace(/^src\//, "");
const mutations = new Map<string, MutationRow>();
if (existsSync(LEDGER)) {
  for (const line of readFileSync(LEDGER, "utf8").split("\n")) {
    if (!line.startsWith("| 2026-")) {
      continue;
    }
    const cells = line.split(" | ").map((cell) => cell.replaceAll(/^\||\|$/g, "").trim());
    if (cells.length < 9) {
      continue;
    }
    const [date, testFile, , total, killed, survived, noCov, , report] = cells;
    mutations.set(norm(testFile.replaceAll("`", "")), {
      killed,
      noCov,
      report,
      survived,
      testFile: date,
      total,
    });
  }
}

const pct = (metric: Metric | undefined) => (metric == null ? "N/A" : `${metric.pct.toFixed(1)}%`);

function itBlocks(file: string) {
  const source = readFileSync(join(ROOT, file), "utf8");
  return (source.match(/^\s*(?:it|test)(?:\.each)?\(/gm) ?? []).length;
}

function rowFor(testFile: string) {
  const subject = testFile.replace(/\.test\.ts$/, ".ts");
  const hasSubject = existsSync(join(ROOT, subject));
  const cov = hasSubject ? coverage[join(ROOT, subject)] : undefined;
  const relTest = relative(join(ROOT, "apps/web"), join(ROOT, testFile));
  const mutation = mutations.get(norm(relTest)) ?? mutations.get(norm(testFile));
  const mutationCell =
    mutation == null
      ? "N/A (not run)"
      : `${mutation.killed} / ${mutation.survived} / ${mutation.noCov}`;
  return [
    `| \`${testFile}\``,
    hasSubject ? `\`${subject}\`` : "—",
    String(itBlocks(testFile)),
    pct(cov?.lines),
    pct(cov?.branches),
    mutationCell,
    mutation == null ? "N/A" : `${mutation.total} total`,
  ].join(" | ");
}

const lines: string[] = [
  "# Test matrix",
  "",
  `Generated ${new Date().toISOString().slice(0, 10)} by \`bun run test:matrix\`. Do not hand-edit.`,
  "",
  "- MSI is Stryker's own score: `killed / total mutants`; no-coverage counts against it.",
  "- Coverage is per **source file** (Vitest reports per source, not per test). `N/A` means the",
  "  source is excluded from coverage or the matrix was built from a scoped run.",
  "- `it blocks` counts `it(`/`test(`/`.each` calls in the file; a parameterised test expands to more",
  "  cases at runtime, so this is a lower bound, not a test count.",
  coverageIsFull
    ? ""
    : `> WARNING: coverage-summary.json contains only ${coverageFiles} files — looks like a scoped run.`,
  coverageIsFull
    ? ""
    : "> Run `CI=true bun --filter @doxynix/web test:coverage` before regenerating.",
  "",
  "## Colocated tests",
  "",
  "| test file | subject | it blocks | lines | branches | mutants killed / survived / no-cov | total |",
  "|---|---|---|---|---|---|---|",
  ...colocated.map(rowFor),
  "",
  "## Integration / e2e / stripe",
  "",
  "Stryker excludes `src/tests/**`, so mutation is `N/A` by design; these suites cover behaviour that",
  "unit tests cannot prove, and their coverage is measured through the source files they exercise.",
  "",
  "| suite | it blocks |",
  "|---|---|",
  ...suites.map((file) => `| \`${file}\` | ${itBlocks(file)} |`),
];

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${lines.join("\n")}\n`);
console.log(
  `wrote ${relative(ROOT, OUT)} — ${colocated.length} colocated, ${suites.length} integration, ` +
    `coverage ${coverageIsFull ? "full" : "SCOPED(!)"}, mutation rows ${mutations.size}`,
);
