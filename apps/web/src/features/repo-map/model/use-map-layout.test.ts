// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RepoMapDisplayData, RepoMapNodeData } from "./repo-map.types";
import {
  computeNodeDimensions,
  computeStrokeWidth,
  createLayoutEdges,
  createLayoutNodes,
  useMapLayout,
} from "./use-map-layout";

const elk = vi.hoisted(() => ({ instances: 0, layout: vi.fn() }));

vi.mock("elkjs/lib/elk.bundled.js", () => ({
  default: class MockElk {
    constructor() {
      elk.instances += 1;
    }

    layout = elk.layout;
  },
}));

type GraphNode = { id: string; score?: number };

type GraphEdge = {
  id: string;
  relation?: string;
  source: string;
  target: string;
  weight?: number;
};

function displayData(nodes: GraphNode[], edges: GraphEdge[] = []): RepoMapDisplayData {
  return { children: nodes, edges } as unknown as RepoMapDisplayData;
}

function positions(
  nodes: { id: string; position: { x: number; y: number } }[],
): [string, number, number][] {
  return nodes.map((node) => [node.id, node.position.x, node.position.y]);
}

describe("computeStrokeWidth", () => {
  it("defaults to 2 without a weight", () => {
    expect(computeStrokeWidth(undefined)).toBe(2);
  });

  it("treats a zero weight as unset", () => {
    expect(computeStrokeWidth(0)).toBe(2);
  });

  it("clamps low weights to 1.5", () => {
    expect(computeStrokeWidth(3)).toBe(1.5);
  });

  it("clamps high weights to 5", () => {
    expect(computeStrokeWidth(12)).toBe(5);
  });

  it("treats the upper clamp boundary as inclusive", () => {
    expect(computeStrokeWidth(10)).toBe(5);
    expect(computeStrokeWidth(20)).toBe(5);
  });

  it("scales mid weights linearly", () => {
    expect(computeStrokeWidth(8)).toBe(4);
  });
});

describe("computeNodeDimensions", () => {
  it("uses standalone bases for a zero score", () => {
    expect(computeNodeDimensions(0)).toEqual({ height: 120, width: 240 });
  });

  it("uses grouped bases for a zero score", () => {
    expect(computeNodeDimensions(0, true)).toEqual({ height: 180, width: 320 });
  });

  it("grows height by score/2 capped at 30 and width by score capped at 60", () => {
    expect(computeNodeDimensions(40)).toEqual({ height: 140, width: 280 });
  });

  it("clamps extreme scores to the caps", () => {
    expect(computeNodeDimensions(100)).toEqual({ height: 150, width: 300 });
    expect(computeNodeDimensions(100, true)).toEqual({ height: 210, width: 380 });
  });
});

describe("createLayoutEdges", () => {
  const edges = createLayoutEdges([
    { id: "1", relation: "cycle", source: "a", target: "b", weight: 12 },
    { id: "2", relation: "risk", source: "b", target: "c", weight: 3 },
    { id: "3", relation: "import", source: "c", target: "d" },
    { id: "4", relation: "import", source: "d", target: "e", weight: 0 },
  ]);

  it("marks cycle edges as animated and labeled", () => {
    const cycle = edges.find((e) => e.id === "1");
    expect(cycle?.animated).toBe(true);
    expect(cycle?.label).toBe("cycle");
    expect(cycle?.style?.stroke).toBe("var(--status-error)");
    expect(cycle?.style?.strokeWidth).toBe(5);
  });

  it("labels risk edges and clamps their stroke width", () => {
    const risk = edges.find((e) => e.id === "2");
    expect(risk?.animated).toBe(false);
    expect(risk?.label).toBe("risk");
    expect(risk?.style?.stroke).toBe("var(--status-error)");
    expect(risk?.style?.strokeWidth).toBe(1.5);
  });

  it("carries the relation onto the edge data", () => {
    expect(edges.find((e) => e.id === "1")?.data).toEqual({ relation: "cycle" });
  });

  it("tints the label for cycle and risk edges but not plain ones", () => {
    const fill = (id: string) => edges.find((e) => e.id === id)?.labelStyle?.fill;

    expect(fill("1")).toBe("var(--status-error)");
    expect(fill("2")).toBe("var(--status-error)");
    expect(fill("3")).toBe("var(--muted-foreground)");
  });

  it("leaves regular edges unlabeled with neutral styling", () => {
    const plain = edges.find((e) => e.id === "3");
    expect(plain?.animated).toBe(false);
    expect(plain?.label).toBeUndefined();
    expect(plain?.style?.stroke).toBe("var(--border-strong)");
    expect(plain?.style?.strokeWidth).toBe(2);
    expect(plain?.style?.transition).toBe("opacity 120ms cubic-bezier(0.23, 1, 0.32, 1)");
  });

  it("falls back to the default stroke width for a zero weight", () => {
    expect(edges.find((e) => e.id === "4")?.style?.strokeWidth).toBe(2);
  });
});

describe("createLayoutNodes", () => {
  it("places nodes at the origin with the repoNode type", () => {
    const input = [
      { id: "a", score: 0 } as RepoMapNodeData,
      { id: "b", score: 5 } as RepoMapNodeData,
    ];

    expect(createLayoutNodes(input)).toEqual([
      { data: input[0], id: "a", position: { x: 0, y: 0 }, type: "repoNode" },
      { data: input[1], id: "b", position: { x: 0, y: 0 }, type: "repoNode" },
    ]);
  });
});

describe("createLayoutEdges shape", () => {
  it("keeps the edge wired to its endpoints and interactive", () => {
    const [edge] = createLayoutEdges([{ id: "e1", source: "a", target: "b" }]);

    expect(edge?.source).toBe("a");
    expect(edge?.target).toBe("b");
    expect(edge?.type).toBe("smoothstep");
    expect(edge?.focusable).toBe(true);
    expect(edge?.selectable).toBe(true);
    expect(edge?.data).toEqual({ relation: undefined });
  });
});

describe("useMapLayout", () => {
  beforeEach(() => {
    elk.instances = 0;
    elk.layout.mockReset();
  });

  it("settles an empty graph without asking ELK", async () => {
    const data = displayData([]);
    const { result } = renderHook(() => useMapLayout(data));

    await waitFor(() => expect(result.current.layoutReady).toBe(true));

    expect(result.current.nodes).toEqual([]);
    expect(result.current.edges).toEqual([]);
    expect(elk.layout).not.toHaveBeenCalled();
  });

  it("keeps the canvas empty until the first layout resolves", async () => {
    elk.layout.mockResolvedValueOnce({ children: [{ id: "a", x: 1, y: 1 }] });

    const data = displayData([{ id: "a" }]);
    const { result } = renderHook(() => useMapLayout(data));

    expect(result.current.nodes).toEqual([]);
    expect(result.current.edges).toEqual([]);
    expect(result.current.layoutReady).toBe(false);

    await waitFor(() => expect(result.current.layoutReady).toBe(true));
  });

  it("lays out the graph variant of the display payload", async () => {
    elk.layout.mockResolvedValueOnce({ children: [{ id: "g1", x: 3, y: 4 }] });

    const data = {
      graph: { edges: [], nodes: [{ id: "g1", score: 0 }] },
    } as unknown as RepoMapDisplayData;

    const { result } = renderHook(() => useMapLayout(data));

    await waitFor(() => expect(result.current.layoutReady).toBe(true));

    expect(positions(result.current.nodes)).toEqual([["g1", 3, 4]]);
    expect(elk.layout).toHaveBeenCalledTimes(1);
  });

  it("applies the positions ELK returns and keeps only valid edges", async () => {
    elk.layout.mockResolvedValueOnce({
      children: [
        { id: "a", x: 10, y: 20 },
        { id: "b", x: 30, y: 40 },
      ],
    });

    const data = displayData(
      [{ id: "a" }, { id: "b", score: 4 }],
      [{ id: "e1", relation: "import", source: "a", target: "b" }],
    );

    const { result } = renderHook(() => useMapLayout(data));

    await waitFor(() => expect(result.current.layoutReady).toBe(true));

    expect(positions(result.current.nodes)).toEqual([
      ["a", 10, 20],
      ["b", 30, 40],
    ]);
    expect(result.current.nodes.map((node) => node.type)).toEqual(["repoNode", "repoNode"]);
    expect(result.current.edges.map((edge) => edge.id)).toEqual(["e1"]);
    expect(result.current.layoutTick).toBe(1);

    const graph = elk.layout.mock.calls[0]?.[0] as {
      children: { id: string }[];
      edges: { id: string; sources: string[]; targets: string[] }[];
    };

    expect(graph.children.map((child) => child.id)).toEqual(["a", "b"]);
    expect(graph.edges).toEqual([{ id: "e1", sources: ["a"], targets: ["b"] }]);
  });

  it("offsets nested group children by their parent position", async () => {
    elk.layout.mockResolvedValueOnce({
      children: [
        {
          children: [
            { id: "group:src:index.ts", x: 5, y: 7 },
            { id: "group:src:utils.ts", x: 9, y: 11 },
          ],
          id: "parent-",
          x: 100,
          y: 50,
        },
        { id: "root.ts", x: 1, y: 2 },
      ],
    });

    const data = displayData([
      { id: "group:src:index.ts" },
      { id: "group:src:utils.ts" },
      { id: "root.ts" },
    ]);

    const { result } = renderHook(() => useMapLayout(data));

    await waitFor(() => expect(result.current.layoutReady).toBe(true));

    expect(positions(result.current.nodes)).toEqual([
      ["group:src:index.ts", 105, 57],
      ["group:src:utils.ts", 109, 61],
      ["root.ts", 1, 2],
    ]);
  });

  it("keeps nodes at the origin when ELK returns no children", async () => {
    elk.layout.mockResolvedValueOnce({});

    const data = displayData([{ id: "a" }]);
    const { result } = renderHook(() => useMapLayout(data));

    await waitFor(() => expect(result.current.layoutReady).toBe(true));

    expect(positions(result.current.nodes)).toEqual([["a", 0, 0]]);
    expect(result.current.layoutTick).toBe(1);
  });

  it("defaults missing ELK coordinates to zero", async () => {
    elk.layout.mockResolvedValueOnce({ children: [{ id: "a" }] });

    const data = displayData([{ id: "a" }]);
    const { result } = renderHook(() => useMapLayout(data));

    await waitFor(() => expect(result.current.layoutReady).toBe(true));

    expect(positions(result.current.nodes)).toEqual([["a", 0, 0]]);
  });

  it("drops edges with an endpoint outside the node set", async () => {
    elk.layout.mockResolvedValueOnce({ children: [{ id: "a", x: 0, y: 0 }] });

    const data = displayData(
      [{ id: "a" }],
      [
        { id: "kept", source: "a", target: "a" },
        { id: "dangling", source: "ghost", target: "a" },
      ],
    );

    const { result } = renderHook(() => useMapLayout(data));

    await waitFor(() => expect(result.current.layoutReady).toBe(true));

    const graph = elk.layout.mock.calls[0]?.[0] as { edges: { id: string }[] };

    expect(graph.edges.map((edge) => edge.id)).toEqual(["kept"]);
    expect(result.current.edges.map((edge) => edge.id)).toEqual(["kept"]);
  });

  it("falls back to origin positions when ELK rejects", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    elk.layout.mockRejectedValueOnce(new Error("layout exploded"));

    const data = displayData(
      [{ id: "a" }, { id: "b" }],
      [
        { id: "kept", source: "a", target: "b" },
        { id: "dangling", source: "a", target: "ghost" },
      ],
    );

    const { result } = renderHook(() => useMapLayout(data));

    await waitFor(() => expect(result.current.layoutReady).toBe(true));

    expect(consoleError).toHaveBeenCalledWith("ELK Layout Error:", expect.any(Error));
    expect(positions(result.current.nodes)).toEqual([
      ["a", 0, 0],
      ["b", 0, 0],
    ]);
    expect(result.current.edges.map((edge) => edge.id)).toEqual(["kept"]);
  });

  it("re-runs the layout when the data identity changes", async () => {
    elk.layout.mockResolvedValueOnce({ children: [{ id: "a", x: 1, y: 1 }] });
    elk.layout.mockResolvedValueOnce({ children: [{ id: "b", x: 2, y: 2 }] });

    const { result, rerender } = renderHook(({ data }) => useMapLayout(data), {
      initialProps: { data: displayData([{ id: "a" }]) },
    });

    await waitFor(() => expect(result.current.nodes.map((node) => node.id)).toEqual(["a"]));

    rerender({ data: displayData([{ id: "b" }]) });

    await waitFor(() => expect(result.current.nodes.map((node) => node.id)).toEqual(["b"]));

    expect(elk.layout).toHaveBeenCalledTimes(2);
    expect(positions(result.current.nodes)).toEqual([["b", 2, 2]]);
    expect(result.current.layoutTick).toBe(2);
  });

  it("ignores a layout result that arrives after the data changed", async () => {
    let resolveFirst: (value: { children: { id: string; x: number; y: number }[] }) => void = () =>
      undefined;
    const firstLayout = new Promise<{ children: { id: string; x: number; y: number }[] }>(
      (resolve) => {
        resolveFirst = resolve;
      },
    );

    elk.layout.mockImplementation((graph: { children: { id: string }[] }) => {
      const firstId = graph.children[0]?.id;

      return firstId === "a"
        ? firstLayout
        : Promise.resolve({ children: [{ id: "b", x: 7, y: 8 }] });
    });

    const { result, rerender } = renderHook(({ data }) => useMapLayout(data), {
      initialProps: { data: displayData([{ id: "a" }]) },
    });

    rerender({ data: displayData([{ id: "b" }]) });

    await waitFor(() => expect(result.current.nodes.map((node) => node.id)).toEqual(["b"]));

    await act(async () => {
      resolveFirst({ children: [{ id: "a", x: 99, y: 99 }] });
      await Promise.resolve();
    });

    expect(positions(result.current.nodes)).toEqual([["b", 7, 8]]);
    expect(result.current.layoutTick).toBe(1);
  });

  it("partitions grouped and standalone nodes into the ELK graph with their own sizes", async () => {
    elk.layout.mockResolvedValueOnce({ children: [] });

    const data = displayData([
      { id: "group:src/index.ts", score: 40 },
      { id: "group:src/utils.ts", score: 0 },
      { id: "root.ts", score: 40 },
    ]);

    const { result } = renderHook(() => useMapLayout(data));

    await waitFor(() => expect(result.current.layoutReady).toBe(true));

    const graph = elk.layout.mock.calls[0]?.[0] as {
      children: (
        | {
            children?: { height: number; id: string; width: number }[];
            id?: string;
          }
        | undefined
      )[];
      id: string;
    };

    expect(graph.id).toBe("root");
    expect(graph.children.map((child) => child?.id)).toEqual(["parent-src", "root.ts"]);
    expect(graph.children[0]?.children).toEqual([
      { height: 200, id: "group:src/index.ts", width: 360 },
      { height: 180, id: "group:src/utils.ts", width: 320 },
    ]);
    expect(graph.children[1]).toMatchObject({ height: 140, id: "root.ts", width: 280 });
  });

  it("builds the ELK engine once and reuses it for later layouts", async () => {
    elk.layout.mockResolvedValueOnce({ children: [{ id: "a", x: 1, y: 1 }] });
    elk.layout.mockResolvedValueOnce({ children: [{ id: "b", x: 2, y: 2 }] });

    const { result, rerender } = renderHook(({ data }) => useMapLayout(data), {
      initialProps: { data: displayData([{ id: "a" }]) },
    });

    await waitFor(() => expect(result.current.nodes.map((node) => node.id)).toEqual(["a"]));

    rerender({ data: displayData([{ id: "b" }]) });

    await waitFor(() => expect(result.current.nodes.map((node) => node.id)).toEqual(["b"]));

    expect(elk.instances).toBe(1);
  });

  it("marks the layout as pending again while a re-layout is in flight", async () => {
    elk.layout.mockResolvedValueOnce({ children: [{ id: "a", x: 1, y: 1 }] });

    let resolveSecond: (value: { children: { id: string; x: number; y: number }[] }) => void = () =>
      undefined;
    const secondLayout = new Promise<{ children: { id: string; x: number; y: number }[] }>(
      (resolve) => {
        resolveSecond = resolve;
      },
    );
    elk.layout.mockReturnValueOnce(secondLayout);

    const { result, rerender } = renderHook(({ data }) => useMapLayout(data), {
      initialProps: { data: displayData([{ id: "a" }]) },
    });

    await waitFor(() => expect(result.current.layoutReady).toBe(true));

    rerender({ data: displayData([{ id: "b" }]) });

    expect(result.current.layoutReady).toBe(false);

    await act(async () => {
      resolveSecond({ children: [{ id: "b", x: 2, y: 2 }] });
      await Promise.resolve();
    });

    await waitFor(() => expect(result.current.layoutReady).toBe(true));
    expect(positions(result.current.nodes)).toEqual([["b", 2, 2]]);
  });

  it("does not apply a failure from a superseded layout", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    let rejectFirst: (error: Error) => void = () => undefined;
    const firstLayout = new Promise<never>((_resolve, reject) => {
      rejectFirst = reject;
    });
    // A mutant that never reaches ELK leaves this promise unconsumed; keep it from crashing the run.
    void firstLayout.catch(() => undefined);

    elk.layout.mockImplementation((graph: { children: { id: string }[] }) => {
      const firstId = graph.children[0]?.id;

      return firstId === "a"
        ? firstLayout
        : Promise.resolve({ children: [{ id: "b", x: 7, y: 8 }] });
    });

    const { result, rerender } = renderHook(({ data }) => useMapLayout(data), {
      initialProps: { data: displayData([{ id: "a" }]) },
    });

    rerender({ data: displayData([{ id: "b" }]) });

    await waitFor(() => expect(result.current.nodes.map((node) => node.id)).toEqual(["b"]));

    await act(async () => {
      rejectFirst(new Error("superseded layout failed"));
      await Promise.resolve();
    });

    expect(consoleError).not.toHaveBeenCalled();
    expect(positions(result.current.nodes)).toEqual([["b", 7, 8]]);
    expect(result.current.layoutTick).toBe(1);
  });
});
