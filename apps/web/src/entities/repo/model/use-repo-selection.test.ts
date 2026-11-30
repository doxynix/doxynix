// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { FileNode, FileTuple } from "./repo-setup.types";
import { buildFileTree } from "./repo-setup-utils";
import { useRepoSelection } from "./use-repo-selection";

const FILES: FileTuple[] = [
  ["docs/guide.md", 1, "sha-guide", 0],
  ["src/index.ts", 1, "sha-index", 1],
  ["src/utils/format.ts", 1, "sha-format", 0],
  ["src/utils/parse.ts", 1, "sha-parse", 1],
];

const TREE = buildFileTree(FILES);

type Props = {
  branch: string;
  files: FileTuple[] | undefined;
  selectRecommendedOnLoad?: boolean;
  treeData: FileNode[];
};

function renderSelection(initialProps: Props) {
  return renderHook(
    (props: Props) =>
      useRepoSelection({
        branch: props.branch,
        files: props.files,
        selectRecommendedOnLoad: props.selectRecommendedOnLoad,
        treeData: props.treeData,
      }),
    { initialProps },
  );
}

function ids(result: { current: { selectedIds: Set<string> } }): string[] {
  return [...result.current.selectedIds].sort();
}

function node(id: string): FileNode {
  const found = walk(TREE).find((item) => item.id === id);

  if (!found) {
    throw new Error(`missing fixture node ${id}`);
  }

  return found;
}

function walk(nodes: FileNode[]): FileNode[] {
  return nodes.flatMap((item) => [item, ...walk(item.children ?? [])]);
}

const RECOMMENDED = ["src/index.ts", "src/utils/parse.ts"];
const SRC_IDS = ["src", "src/index.ts", "src/utils", "src/utils/format.ts", "src/utils/parse.ts"];
const ALL_IDS = [
  "docs",
  "docs/guide.md",
  "src",
  "src/index.ts",
  "src/utils",
  "src/utils/format.ts",
  "src/utils/parse.ts",
];

describe("initial selection", () => {
  it("starts empty when nothing asks for a recommendation", () => {
    const { result } = renderSelection({ branch: "main", files: FILES, treeData: TREE });

    expect(ids(result)).toEqual([]);
    expect(result.current.selectedFilesCount).toBe(0);
  });

  it("starts empty when files have not loaded yet", () => {
    const { result } = renderSelection({
      branch: "main",
      files: undefined,
      selectRecommendedOnLoad: true,
      treeData: TREE,
    });

    expect(ids(result)).toEqual([]);
  });
});

describe("selectRecommendedOnLoad", () => {
  it("seeds the recommended paths once files arrive", () => {
    const { result, rerender } = renderSelection({
      branch: "main",
      files: undefined,
      selectRecommendedOnLoad: true,
      treeData: TREE,
    });

    expect(ids(result)).toEqual([]);

    rerender({ branch: "main", files: FILES, selectRecommendedOnLoad: true, treeData: TREE });

    expect(ids(result)).toEqual(RECOMMENDED);
  });

  it("does not re-seed when the files array identity changes", () => {
    const { result, rerender } = renderSelection({
      branch: "main",
      files: FILES,
      selectRecommendedOnLoad: true,
      treeData: TREE,
    });

    act(() => {
      result.current.toggleSelection("src/index.ts", node("src/index.ts"));
    });
    expect(ids(result)).toEqual(["src/utils/parse.ts"]);

    rerender({ branch: "main", files: [...FILES], selectRecommendedOnLoad: true, treeData: TREE });

    expect(ids(result)).toEqual(["src/utils/parse.ts"]);
  });

  it("does not seed when the flag is off", () => {
    const { result } = renderSelection({
      branch: "main",
      files: FILES,
      selectRecommendedOnLoad: false,
      treeData: TREE,
    });

    expect(ids(result)).toEqual([]);
  });
});

describe("branch changes", () => {
  it("re-seeds the selection from the recommended paths", () => {
    const { result, rerender } = renderSelection({ branch: "main", files: FILES, treeData: TREE });

    act(() => {
      result.current.selectAll();
    });
    expect(ids(result)).toEqual(ALL_IDS);

    rerender({ branch: "feature", files: FILES, treeData: TREE });

    expect(ids(result)).toEqual(RECOMMENDED);
  });

  it("does not re-seed while files are undefined", () => {
    const { result, rerender } = renderSelection({
      branch: "main",
      files: undefined,
      treeData: TREE,
    });

    act(() => {
      result.current.selectAll();
    });
    expect(ids(result)).toEqual(ALL_IDS);

    rerender({ branch: "feature", files: undefined, treeData: TREE });

    expect(ids(result)).toEqual(ALL_IDS);
  });

  it("keeps the selection when the branch is unchanged", () => {
    const { result, rerender } = renderSelection({ branch: "main", files: FILES, treeData: TREE });

    act(() => {
      result.current.selectAll();
    });

    rerender({ branch: "main", files: FILES, treeData: TREE });

    expect(ids(result)).toEqual(ALL_IDS);
  });
});

describe("toggleSelection on a folder", () => {
  it("selects every descendant when the folder is unselected", () => {
    const { result } = renderSelection({ branch: "main", files: FILES, treeData: TREE });

    act(() => {
      result.current.toggleSelection("src", node("src"));
    });

    expect(ids(result)).toEqual(SRC_IDS);
  });

  it("deselects every descendant when the folder is fully selected", () => {
    const { result } = renderSelection({ branch: "main", files: FILES, treeData: TREE });

    act(() => {
      result.current.selectAll();
    });
    act(() => {
      result.current.toggleSelection("src", node("src"));
    });

    expect(ids(result)).toEqual(["docs", "docs/guide.md"]);
  });

  it("deselects every descendant when the folder is indeterminate", () => {
    const { result } = renderSelection({ branch: "main", files: FILES, treeData: TREE });

    act(() => {
      result.current.toggleSelection("src/index.ts", node("src/index.ts"));
    });
    expect(ids(result)).toEqual(["src/index.ts"]);

    act(() => {
      result.current.toggleSelection("src", node("src"));
    });

    expect(ids(result)).toEqual([]);
  });

  it("selects a nested folder independently of its siblings", () => {
    const { result } = renderSelection({ branch: "main", files: FILES, treeData: TREE });

    act(() => {
      result.current.toggleSelection("src/utils", node("src/utils"));
    });

    expect(ids(result)).toEqual(["src/utils", "src/utils/format.ts", "src/utils/parse.ts"]);
  });
});

describe("selectRecommended", () => {
  it("restores the recommended paths after a manual clear", () => {
    const { result } = renderSelection({ branch: "main", files: FILES, treeData: TREE });

    act(() => {
      result.current.selectAll();
    });
    act(() => {
      result.current.clearAll();
    });
    act(() => {
      result.current.selectRecommended();
    });

    expect(ids(result)).toEqual(RECOMMENDED);
  });
});

describe("selection counts", () => {
  it("counts every blob in the tree after selectAll", () => {
    const { result } = renderSelection({ branch: "main", files: FILES, treeData: TREE });

    act(() => {
      result.current.selectAll();
    });

    expect(result.current.selectedFilesCount).toBe(4);
  });

  it("empties the selection on clearAll", () => {
    const { result } = renderSelection({ branch: "main", files: FILES, treeData: TREE });

    act(() => {
      result.current.selectAll();
    });
    act(() => {
      result.current.clearAll();
    });

    expect(ids(result)).toEqual([]);
    expect(result.current.selectedFilesCount).toBe(0);
  });

  it("ignores selected ids that are no longer in files", () => {
    const { result, rerender } = renderSelection({ branch: "main", files: FILES, treeData: TREE });

    act(() => {
      result.current.selectAll();
    });
    expect(result.current.selectedFilesCount).toBe(4);

    rerender({
      branch: "main",
      files: [["src/index.ts", 1, "sha-index", 1]],
      treeData: TREE,
    });

    expect(result.current.selectedFilesCount).toBe(1);
  });
});
