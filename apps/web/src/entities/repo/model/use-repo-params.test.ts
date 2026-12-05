// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { renderHook } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useRepoParams } from "./use-repo-params";

const mocks = vi.hoisted(() => ({
  params: {} as Record<string, string | string[]>,
}));

vi.mock("next/navigation", () => ({
  useParams: () => mocks.params,
}));

type WrapperProps = { children: ReactNode };

function wrapperFor(searchParams = "") {
  return function Wrapper({ children }: WrapperProps) {
    return createElement(NuqsTestingAdapter, { hasMemory: true, searchParams } as never, children);
  };
}

function renderParams(searchParams = "") {
  return renderHook(() => useRepoParams(), { wrapper: wrapperFor(searchParams) });
}

describe("useRepoParams", () => {
  beforeEach(() => {
    mocks.params = {};
  });

  it("reads the owner and repository name from the dynamic route", () => {
    mocks.params = { name: "web", owner: "acme" };

    const { result } = renderParams();

    expect(result.current.owner).toBe("acme");
    expect(result.current.name).toBe("web");
  });

  it("reads the analysis id from the query string", () => {
    mocks.params = { name: "web", owner: "acme" };

    const { result } = renderParams("?aid=analysis-7");

    expect(result.current.aid).toBe("analysis-7");
  });

  it("returns a null analysis id when the query string has none", () => {
    mocks.params = { name: "web", owner: "acme" };

    const { result } = renderParams();

    expect(result.current.aid).toBeNull();
  });

  it("takes the first value from a repeated route segment", () => {
    mocks.params = { name: ["web", "extra"], owner: ["acme", "other"] };

    const { result } = renderParams();

    expect(result.current.owner).toBe("acme");
    expect(result.current.name).toBe("web");
  });

  it("returns empty strings when the route has no repository name", () => {
    mocks.params = { owner: "acme" };

    const { result } = renderParams();

    expect(result.current.owner).toBe("");
    expect(result.current.name).toBe("");
  });

  it("returns empty strings when the route has no repository owner", () => {
    mocks.params = { name: "web" };

    const { result } = renderParams();

    expect(result.current.owner).toBe("");
    expect(result.current.name).toBe("");
  });

  it("returns empty strings outside a repository route", () => {
    const { result } = renderParams();

    expect(result.current.owner).toBe("");
    expect(result.current.name).toBe("");
  });
});
