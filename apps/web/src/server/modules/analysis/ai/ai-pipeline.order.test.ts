import { beforeEach, describe, expect, it, vi } from "vitest";

const order: string[] = [];
let builtDocs: unknown;
let mapperSawDocs: unknown;

const SUPPLIED_DOCS = { supplied: true };

vi.mock("@/server/modules/analysis/ai/llm-limiter", () => ({
  llmLimiter: {
    schedule: (_options: unknown, task: () => Promise<unknown>) => task(),
  },
}));

vi.mock("@/server/utils/task-logger", () => ({
  taskLogger: { info: vi.fn(), log: vi.fn(), success: vi.fn() },
}));

vi.mock("../engine/pipeline/documentation-input", () => ({
  buildDocumentationInputModel: vi.fn(() => {
    order.push("docs");

    return builtDocs;
  }),
}));

vi.mock("../logic/architect-digest", () => ({ buildArchitectDigest: vi.fn(() => ({})) }));

vi.mock("./sentinel-stage", () => ({ executeSentinelPhase: vi.fn(async () => "SAFE") }));

vi.mock("./mapper-stage", () => ({
  executeMapperPhase: vi.fn(async (_files: unknown, metrics: { documentationInput?: unknown }) => {
    order.push("mapper");
    mapperSawDocs = metrics.documentationInput;

    return { modules: [], overview: "" };
  }),
}));

vi.mock("./architect-stage", () => ({ executeArchitectPhase: vi.fn(async () => ({})) }));

vi.mock("./writer-orchestrator", () => ({ orchestrateWriterTasks: vi.fn() }));

import { buildDocumentationInputModel } from "../engine/pipeline/documentation-input";
import { runAiPipeline } from "./ai-pipeline";

const DOCS = { architecture: { modules: [] } };

async function run(metrics: Record<string, unknown>) {
  return runAiPipeline(
    [],
    [],
    [],
    {} as never,
    metrics as never,
    "do the thing",
    "analysis-1",
    "English",
    "user-1",
    "workspace-1",
    "repo-1",
    "main",
  );
}

describe("runAiPipeline documentation input ordering", () => {
  beforeEach(() => {
    order.length = 0;
    builtDocs = DOCS;
    mapperSawDocs = undefined;
    vi.clearAllMocks();
  });

  it("builds the documentation input before the mapper can fall back to it", async () => {
    await run({});

    expect(order).toEqual(["docs", "mapper"]);
    expect(mapperSawDocs).toBe(DOCS);
  });

  it("passes a supplied documentation input to the mapper without rebuilding it", async () => {
    await run({ documentationInput: SUPPLIED_DOCS });

    expect(buildDocumentationInputModel).not.toHaveBeenCalled();
    expect(order).toEqual(["mapper"]);
    expect(mapperSawDocs).toBe(SUPPLIED_DOCS);
  });
});
