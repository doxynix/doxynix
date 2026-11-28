// @vitest-environment jsdom
import { createElement } from "react";
import { Status, Visibility } from "@doxynix/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type * as Nuqs from "nuqs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { repoParsers } from "@/entities/repo/model/repo-parsers";

import { RepoFilters } from "./repo-filters";

const { setFilters, state } = vi.hoisted(() => ({
  setFilters: vi.fn(),
  state: { value: {} },
}));

vi.mock("nuqs", async (importOriginal) => {
  const actual = await importOriginal<typeof Nuqs>();

  return {
    ...actual,
    useQueryStates: () => [state.value, setFilters],
  };
});

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

const noFilters = {
  from: null,
  page: 1,
  search: "",
  sortBy: "updatedAt",
  status: null,
  to: null,
  visibility: null,
};

function lastPayload() {
  return setFilters.mock.calls.at(-1)?.[0] as Record<string, unknown>;
}

function openSelect(name: string) {
  fireEvent.pointerDown(screen.getByRole("combobox", { name }), {
    button: 0,
    ctrlKey: false,
    pointerId: 1,
    pointerType: "mouse",
  });
}

function choose(value: string) {
  const option = screen.getByRole("option", { name: value });
  act(() => option.focus());
  fireEvent.keyDown(option, { key: "Enter" });
}

describe("RepoFilters", () => {
  beforeAll(() => {
    HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
    HTMLElement.prototype.releasePointerCapture = vi.fn();
    HTMLElement.prototype.scrollIntoView = vi.fn();
    HTMLElement.prototype.setPointerCapture = vi.fn();
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    state.value = { ...noFilters };
    setFilters.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("clears every field the toolbar can activate, search included", () => {
    state.value = { ...noFilters, status: Status.DONE };
    render(createElement(RepoFilters));

    fireEvent.click(screen.getByRole("button", { name: "reset" }));

    expect(setFilters).toHaveBeenCalledTimes(1);
    const payload = lastPayload();

    // A key the reset forgets stays in the URL and keeps the button enabled with no visible cause.
    expect(Object.keys(payload).sort()).toEqual(Object.keys(repoParsers).sort());
    expect(Object.values(payload).every((value) => value === null)).toBe(true);
  });

  it("keeps reset disabled while only the default sort and an empty search are set", () => {
    render(createElement(RepoFilters));

    const reset = screen.getByRole<HTMLButtonElement>("button", { name: "reset" });
    fireEvent.click(reset);

    expect(reset.disabled).toBe(true);
    expect(setFilters).not.toHaveBeenCalled();
  });

  it("filters by the chosen status and drops the page", () => {
    render(createElement(RepoFilters));

    openSelect("status");
    choose("failed");

    expect(lastPayload()).toEqual({ page: null, status: Status.FAILED });
  });

  it("turns the all-statuses option back into an absent filter", () => {
    state.value = { ...noFilters, status: Status.DONE };
    render(createElement(RepoFilters));

    openSelect("status");
    choose("repo_status_all");

    expect(lastPayload()).toEqual({ page: null, status: null });
  });

  it("filters by visibility without touching the status filter", () => {
    render(createElement(RepoFilters));

    openSelect("visibility");
    choose("public");

    expect(lastPayload()).toEqual({ page: null, visibility: Visibility.PUBLIC });
  });

  it("re-sorts the list and drops the page", () => {
    render(createElement(RepoFilters));

    openSelect("repo_sort_by");
    choose("name");

    expect(lastPayload()).toEqual({ page: null, sortBy: "name" });
  });
});
