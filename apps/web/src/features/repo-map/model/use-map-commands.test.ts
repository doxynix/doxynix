// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import type { Node } from "@xyflow/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useMapCommands } from "./use-map-commands";

const mocks = vi.hoisted(() => ({
  fitView: vi.fn(),
  getNodes: vi.fn(),
  search: "",
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
}));

vi.mock("@xyflow/react", () => ({
  useReactFlow: () => ({
    fitView: mocks.fitView,
    getNodes: mocks.getNodes,
    zoomIn: mocks.zoomIn,
    zoomOut: mocks.zoomOut,
  }),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(mocks.search),
}));

const SELECTED: Node[] = [
  { id: "alpha", selected: true },
  { id: "beta", selected: false },
] as unknown as Node[];

const NONE_SELECTED: Node[] = [
  { id: "alpha", selected: false },
  { id: "beta", selected: false },
] as unknown as Node[];

const NO_MAP: Node[] = [];

function renderCommands() {
  return renderHook(() => useMapCommands());
}

describe("useMapCommands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.search = "";
    mocks.getNodes.mockReturnValue(SELECTED);
  });

  it("fits the whole map with the default padding", () => {
    const { result } = renderCommands();

    act(() => {
      result.current.fitView();
    });

    expect(mocks.fitView).toHaveBeenCalledWith({ duration: 400, padding: 0.1 });
  });

  it("zooms in and out over the map animation duration", () => {
    const { result } = renderCommands();

    act(() => {
      result.current.zoomIn();
      result.current.zoomOut();
    });

    expect(mocks.zoomIn).toHaveBeenCalledWith({ duration: 400 });
    expect(mocks.zoomOut).toHaveBeenCalledWith({ duration: 400 });
  });

  it("focuses the node selected in the map", () => {
    const { result } = renderCommands();

    act(() => {
      result.current.focusSelected();
    });

    expect(mocks.fitView).toHaveBeenCalledWith({
      duration: 400,
      nodes: [{ id: "alpha" }],
      padding: 1,
    });
  });

  it("falls back to the node id in the query string", () => {
    mocks.getNodes.mockReturnValue(NONE_SELECTED);
    mocks.search = "?node=beta";
    const { result } = renderCommands();

    act(() => {
      result.current.focusSelected();
    });

    expect(mocks.fitView).toHaveBeenCalledWith({
      duration: 400,
      nodes: [{ id: "beta" }],
      padding: 1,
    });
  });

  it("prefers the selected node over the query string", () => {
    mocks.search = "?node=beta";
    const { result } = renderCommands();

    act(() => {
      result.current.focusSelected();
    });

    expect(mocks.fitView).toHaveBeenCalledWith({
      duration: 400,
      nodes: [{ id: "alpha" }],
      padding: 1,
    });
  });

  it("fits the whole map when no node is mounted", () => {
    mocks.getNodes.mockReturnValue(NO_MAP);
    const { result } = renderCommands();

    act(() => {
      result.current.focusSelected();
    });

    expect(mocks.fitView).toHaveBeenCalledWith({ duration: 400, padding: 0.1 });
  });

  it("fits the whole map when the query node is not in the map", () => {
    mocks.getNodes.mockReturnValue(NONE_SELECTED);
    mocks.search = "?node=deleted";
    const { result } = renderCommands();

    act(() => {
      result.current.focusSelected();
    });

    expect(mocks.fitView).toHaveBeenCalledWith({ duration: 400, padding: 0.1 });
  });
});
