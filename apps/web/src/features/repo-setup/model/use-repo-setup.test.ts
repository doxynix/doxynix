// @vitest-environment jsdom

import { DocType } from "@doxynix/shared";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UiRepoDetailed } from "@/entities/repo/model/repo.types";
import type { FileNode } from "@/entities/repo/model/repo-setup.types";

import { useRepoSetup } from "./use-repo-setup";

const mocks = vi.hoisted(() => ({
  useRepoAnalysisLaunch: vi.fn(),
  useRepoBranch: vi.fn(),
  useRepoBranches: vi.fn(),
  useRepoSelection: vi.fn(),
  useRepoTreeData: vi.fn(),
}));

vi.mock("@/entities/repo/model/use-repo-branch", () => ({
  useRepoBranch: mocks.useRepoBranch,
  useRepoBranches: mocks.useRepoBranches,
}));

vi.mock("@/entities/repo/model/use-repo-selection", () => ({
  useRepoSelection: mocks.useRepoSelection,
}));

vi.mock("@/entities/repo/model/use-repo-tree-data", () => ({
  useRepoTreeData: mocks.useRepoTreeData,
}));

vi.mock("./use-repo-analysis-launch", () => ({
  useRepoAnalysisLaunch: mocks.useRepoAnalysisLaunch,
}));

const REPO = {
  defaultBranch: "main",
  id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d",
  name: "doxynix",
  owner: "acme",
} as unknown as UiRepoDetailed;

const FILES = [["src/index.ts", "blob"]] as never;
const TREE = [{ id: "src", name: "src" }] as unknown as FileNode[];
const TREE_API = { focus: vi.fn() };

function branchFixture(branch = "main") {
  return { branch, setBranch: vi.fn() };
}

function treeFixture() {
  return {
    files: FILES,
    hasSearchMatches: true,
    isLoading: false,
    searchTerm: "index",
    setSearchTerm: vi.fn(),
    treeData: TREE,
  };
}

function selectionFixture(selectedIds: Set<string>) {
  return {
    clearAll: vi.fn(),
    selectAll: vi.fn(),
    selectedFilesCount: selectedIds.size,
    selectedIds,
    selectRecommended: vi.fn(),
    toggleSelection: vi.fn(),
  };
}

function launchFixture() {
  return {
    analysisLocale: "English",
    error: null,
    instructions: "",
    isPending: false,
    resetAnalysisError: vi.fn(),
    selectedDocs: [DocType.README],
    setAnalysisLocale: vi.fn(),
    setInstructions: vi.fn(),
    start: vi.fn(),
    toggleDocType: vi.fn(),
  };
}

const SELECTED_IDS = new Set(["src/index.ts"]);
let selection: ReturnType<typeof selectionFixture>;
let launch: ReturnType<typeof launchFixture>;
let tree: ReturnType<typeof treeFixture>;

function seedHooks() {
  selection = selectionFixture(SELECTED_IDS);
  launch = launchFixture();
  tree = treeFixture();

  mocks.useRepoBranch.mockReturnValue(branchFixture());
  mocks.useRepoBranches.mockReturnValue({ branches: ["main", "dev"], isBranchesLoading: false });
  mocks.useRepoTreeData.mockReturnValue(tree);
  mocks.useRepoSelection.mockReturnValue(selection);
  mocks.useRepoAnalysisLaunch.mockReturnValue(launch);
}

describe("useRepoSetup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seedHooks();
  });

  it("threads the selected branch into the tree query and the selection", () => {
    renderHook(() => useRepoSetup(REPO));

    expect(mocks.useRepoTreeData).toHaveBeenCalledWith(REPO, "main");
    expect(mocks.useRepoSelection).toHaveBeenCalledWith({
      branch: "main",
      files: FILES,
      selectRecommendedOnLoad: undefined,
      treeData: TREE,
    });
  });

  it("forwards the setup options into the selection and the launch", () => {
    renderHook(() =>
      useRepoSetup(REPO, {
        initialDocTypes: [DocType.README],
        selectRecommendedOnLoad: true,
      }),
    );

    expect(mocks.useRepoSelection).toHaveBeenCalledWith({
      branch: "main",
      files: FILES,
      selectRecommendedOnLoad: true,
      treeData: TREE,
    });
    expect(mocks.useRepoAnalysisLaunch).toHaveBeenCalledWith({
      branch: "main",
      files: FILES,
      initialDocTypes: [DocType.README],
      repo: REPO,
      selectedIds: SELECTED_IDS,
    });
  });

  it("passes the live selection set, not a snapshot, into the launch", () => {
    const empty = new Set<string>();
    mocks.useRepoSelection.mockReturnValue(selectionFixture(empty));

    renderHook(() => useRepoSetup(REPO));

    expect(mocks.useRepoAnalysisLaunch).toHaveBeenCalledWith(
      expect.objectContaining({ selectedIds: empty }),
    );
  });

  it("re-exposes the sub-hook state under state", () => {
    const { result } = renderHook(() => useRepoSetup(REPO));

    expect(result.current.state).toEqual({
      analysisLocale: "English",
      branches: ["main", "dev"],
      error: null,
      hasSearchMatches: true,
      instructions: "",
      isBranchesLoading: false,
      isLoading: false,
      isPending: false,
      searchTerm: "index",
      selectedBranch: "main",
      selectedDocs: [DocType.README],
      selectedFilesCount: 1,
      selectedIds: SELECTED_IDS,
      treeData: TREE,
    });
  });

  it("wires every action to the sub-hook callback it belongs to", () => {
    const { result } = renderHook(() => useRepoSetup(REPO));

    expect(result.current.actions.handleClearAll).toBe(selection.clearAll);
    expect(result.current.actions.handleSelectAll).toBe(selection.selectAll);
    expect(result.current.actions.handleSelectRecommended).toBe(selection.selectRecommended);
    expect(result.current.actions.handleToggleSelection).toBe(selection.toggleSelection);
    expect(result.current.actions.handleStartAnalysis).toBe(launch.start);
    expect(result.current.actions.resetAnalysisError).toBe(launch.resetAnalysisError);
    expect(result.current.actions.setAnalysisLocale).toBe(launch.setAnalysisLocale);
    expect(result.current.actions.setInstructions).toBe(launch.setInstructions);
    expect(result.current.actions.toggleDocType).toBe(launch.toggleDocType);
    expect(result.current.actions.setSearchTerm).toBe(tree.setSearchTerm);
  });

  it("stores the arborist handle only when the tree hands it over", () => {
    const { result } = renderHook(() => useRepoSetup(REPO));

    expect(result.current.refs.treeApi).toBeNull();

    act(() => {
      result.current.actions.setTreeApi(TREE_API as never);
    });

    expect(result.current.refs.treeApi).toBe(TREE_API);
  });
});
