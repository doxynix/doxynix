import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  buildNodeExplainPayloadFromContext: vi.fn(),
  buildStructureContext: vi.fn(),
  buildStructureMapPayloadFromContext: vi.fn(),
  buildStructureNodePayloadFromContext: vi.fn(),
  toAnalysisRef: vi.fn(),
}));

vi.mock("../analysis.mapper", () => ({ analysisMapper: { toAnalysisRef: mocks.toAnalysisRef } }));
vi.mock("./graph-navigator", () => ({
  buildStructureMapPayloadFromContext: mocks.buildStructureMapPayloadFromContext,
  buildStructureNodePayloadFromContext: mocks.buildStructureNodePayloadFromContext,
}));
vi.mock("./node-explainer", () => ({
  buildNodeExplainPayloadFromContext: mocks.buildNodeExplainPayloadFromContext,
}));
vi.mock("./structure-context", () => ({ buildStructureContext: mocks.buildStructureContext }));

import type { AnalysisRef, RepoSnapshot } from "../analysis.repository";
import { createAnalyzeContextBuilder } from "./analyze-context-builder";

const ANALYSIS_REF: AnalysisRef = {
  analysisId: "analysis-1",
  commitSha: "sha-1",
  createdAt: new Date("2026-01-02T03:04:05.000Z"),
};

const RAW_ANALYSIS = { commitSha: "sha-1", id: "analysis-1" };

const REPO = {
  analyses: [RAW_ANALYSIS],
  defaultBranch: "main",
  id: "repo-1",
  name: "doxynix",
  owner: "acme",
  visibility: "PRIVATE",
} as unknown as RepoSnapshot;

const STRUCTURE_CONTEXT = { marker: "structure-context" };
const STRUCTURE_MAP = { marker: "structure-map" };
const STRUCTURE_NODE = { marker: "structure-node" };
const EXPLAIN = { marker: "explain" };

function makeBuilder() {
  return createAnalyzeContextBuilder(REPO);
}

describe("createAnalyzeContextBuilder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.toAnalysisRef.mockReturnValue(ANALYSIS_REF);
    mocks.buildStructureContext.mockReturnValue(STRUCTURE_CONTEXT);
    mocks.buildStructureMapPayloadFromContext.mockReturnValue(STRUCTURE_MAP);
    mocks.buildStructureNodePayloadFromContext.mockReturnValue(STRUCTURE_NODE);
    mocks.buildNodeExplainPayloadFromContext.mockReturnValue(EXPLAIN);
  });

  it("maps the newest analysis to an analysis ref at construction", () => {
    const builder = makeBuilder();

    expect(mocks.toAnalysisRef).toHaveBeenCalledTimes(1);
    expect(mocks.toAnalysisRef).toHaveBeenCalledWith(RAW_ANALYSIS);
    expect(builder.getAnalysisRef()).toBe(ANALYSIS_REF);
  });

  it("exposes the scoped repo, analysis ref and structure context as the entity context", () => {
    const builder = makeBuilder();

    expect(builder.getEntityContext()).toEqual({
      analysisRef: ANALYSIS_REF,
      repo: REPO,
      structureContext: STRUCTURE_CONTEXT,
    });
  });

  it("builds the structure context lazily, once, and reuses it", () => {
    const builder = makeBuilder();

    expect(mocks.buildStructureContext).not.toHaveBeenCalled();
    expect(builder.getStructureContext()).toBe(STRUCTURE_CONTEXT);
    expect(builder.getStructureContext()).toBe(STRUCTURE_CONTEXT);
    expect(mocks.buildStructureContext).toHaveBeenCalledTimes(1);
    expect(mocks.buildStructureContext).toHaveBeenCalledWith(REPO);
  });

  it("caches a null structure context instead of retrying the builder", () => {
    mocks.buildStructureContext.mockReturnValue(null);
    const builder = makeBuilder();

    expect(builder.getStructureContext()).toBeNull();
    expect(builder.getStructureContext()).toBeNull();
    expect(mocks.buildStructureContext).toHaveBeenCalledTimes(1);
  });

  it("returns a null structure map without invoking the payload builder when there is no context", () => {
    mocks.buildStructureContext.mockReturnValue(null);
    const builder = makeBuilder();

    expect(builder.getStructureMap()).toBeNull();
    expect(mocks.buildStructureMapPayloadFromContext).not.toHaveBeenCalled();
  });

  it("builds the structure map once from the context and analysis ref", () => {
    const builder = makeBuilder();

    expect(builder.getStructureMap()).toBe(STRUCTURE_MAP);
    expect(builder.getStructureMap()).toBe(STRUCTURE_MAP);
    expect(mocks.buildStructureMapPayloadFromContext).toHaveBeenCalledTimes(1);
    expect(mocks.buildStructureMapPayloadFromContext).toHaveBeenCalledWith(
      STRUCTURE_CONTEXT,
      ANALYSIS_REF,
    );
  });

  it("returns a null node without invoking the node builder when there is no context", () => {
    mocks.buildStructureContext.mockReturnValue(null);
    const builder = makeBuilder();

    expect(builder.getStructureNode("file:src/app.ts")).toBeNull();
    expect(mocks.buildStructureNodePayloadFromContext).not.toHaveBeenCalled();
  });

  it("builds each structure node once and caches the result per node id", () => {
    const builder = makeBuilder();

    expect(builder.getStructureNode("file:src/app.ts")).toBe(STRUCTURE_NODE);
    expect(builder.getStructureNode("file:src/app.ts")).toBe(STRUCTURE_NODE);
    expect(builder.getStructureNode("group:src")).toBe(STRUCTURE_NODE);

    expect(mocks.buildStructureNodePayloadFromContext).toHaveBeenCalledTimes(2);
    expect(mocks.buildStructureNodePayloadFromContext).toHaveBeenCalledWith(
      STRUCTURE_CONTEXT,
      ANALYSIS_REF,
      "file:src/app.ts",
    );
    expect(mocks.buildStructureNodePayloadFromContext).toHaveBeenCalledWith(
      STRUCTURE_CONTEXT,
      ANALYSIS_REF,
      "group:src",
    );
  });

  it("caches an unresolvable node as null", () => {
    mocks.buildStructureNodePayloadFromContext.mockReturnValue(null);
    const builder = makeBuilder();

    expect(builder.getStructureNode("file:missing.ts")).toBeNull();
    expect(builder.getStructureNode("file:missing.ts")).toBeNull();
    expect(mocks.buildStructureNodePayloadFromContext).toHaveBeenCalledTimes(1);
  });

  it("returns a null explanation without building one when the node is unresolvable", () => {
    mocks.buildStructureNodePayloadFromContext.mockReturnValue(null);
    const builder = makeBuilder();

    expect(builder.getNodeExplain("file:missing.ts")).toBeNull();
    expect(mocks.buildNodeExplainPayloadFromContext).not.toHaveBeenCalled();
  });

  it("returns a null explanation without building one when there is no structure context", () => {
    mocks.buildStructureContext.mockReturnValue(null);
    const builder = makeBuilder();

    expect(builder.getNodeExplain("file:src/app.ts")).toBeNull();
    expect(mocks.buildNodeExplainPayloadFromContext).not.toHaveBeenCalled();
  });

  it("explains a node once, from the same drilldown payload the node lookup produced", () => {
    const builder = makeBuilder();

    expect(builder.getNodeExplain("file:src/app.ts")).toBe(EXPLAIN);
    expect(builder.getNodeExplain("file:src/app.ts")).toBe(EXPLAIN);

    expect(mocks.buildStructureNodePayloadFromContext).toHaveBeenCalledTimes(1);
    expect(mocks.buildNodeExplainPayloadFromContext).toHaveBeenCalledTimes(1);
    expect(mocks.buildNodeExplainPayloadFromContext).toHaveBeenCalledWith(
      STRUCTURE_CONTEXT,
      ANALYSIS_REF,
      "file:src/app.ts",
      STRUCTURE_NODE,
    );
  });

  it("caches a null explanation for a node the explainer declines", () => {
    mocks.buildNodeExplainPayloadFromContext.mockReturnValue(null);
    const builder = makeBuilder();

    expect(builder.getNodeExplain("group:src")).toBeNull();
    expect(builder.getNodeExplain("group:src")).toBeNull();
    expect(mocks.buildNodeExplainPayloadFromContext).toHaveBeenCalledTimes(1);
  });
});
