import { describe, expect, it } from "vitest";

import { analysisRouter } from "./analysis.router";
import { analysisCoreRouter } from "./analysis-core.router";
import { analysisDocsRouter } from "./analysis-docs.router";
import { analysisPrFixesRouter } from "./analysis-pr-fixes.router";
import { analysisRepoRouter } from "./analysis-repo.router";

// Members tRPC attaches to a composed router; not procedures.
const TRPC_MEMBERS = new Set(["_def", "createCaller"]);

const SUB_ROUTERS = [
  analysisCoreRouter,
  analysisDocsRouter,
  analysisPrFixesRouter,
  analysisRepoRouter,
];

const procedureKeys = (router: object): string[] =>
  Object.keys(router).filter((key) => !TRPC_MEMBERS.has(key));

describe("analysisRouter composition", () => {
  it("keeps every sub-router procedure in the flat map", () => {
    for (const subRouter of SUB_ROUTERS) {
      for (const key of procedureKeys(subRouter)) {
        expect(analysisRouter).toHaveProperty(key);
      }
    }
  });

  it("never lets two sub-routers define the same procedure, which would shadow one silently", () => {
    const keys = SUB_ROUTERS.flatMap(procedureKeys);

    expect(new Set(keys).size).toBe(keys.length);
  });

  it("stays flat: no sub-router is mounted as a nested namespace", () => {
    const nested = procedureKeys(analysisRouter).filter((key) => {
      const value = (analysisRouter as unknown as Record<string, unknown>)[key];

      return typeof value === "object" && value !== null && "_def" in value;
    });

    expect(nested).toEqual([]);
  });

  // Imports the whole app router graph, which is the slowest single import in the suite.
  it("mounts the composed router under the flat `analysis` key in the app router", async () => {
    const { appRouter } = await import("@/server/modules");

    expect(procedureKeys(appRouter.analysis)).toEqual(procedureKeys(analysisRouter));
  }, 30_000);
});
