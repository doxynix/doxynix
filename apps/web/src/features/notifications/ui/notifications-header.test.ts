// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type * as Nuqs from "nuqs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { notificationsParsers } from "@/entities/notification/model/notifications-parsers";

import { NotificationsHeader } from "./notifications-header";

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

vi.mock("./notifications-bulk-actions", () => ({ NotificationsBulkActions: () => null }));
vi.mock("./notifications-repo-filter", () => ({ NotificationsRepoFilter: () => null }));

const noFilters = {
  from: null,
  isRead: null,
  limit: 20,
  owner: null,
  page: 1,
  repo: null,
  search: "",
  to: null,
  type: null,
};

function lastPayload() {
  return setFilters.mock.calls.at(-1)?.[0] as Record<string, unknown>;
}

function clickTab(name: string) {
  fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0, ctrlKey: false });
}

describe("NotificationsHeader filters", () => {
  beforeEach(() => {
    state.value = { ...noFilters };
    setFilters.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("clears every field the header can activate, search and the paging keys included", () => {
    state.value = { ...noFilters, isRead: true };
    render(createElement(NotificationsHeader, {}));

    fireEvent.click(screen.getByRole("button", { name: "reset" }));

    expect(setFilters).toHaveBeenCalledTimes(1);
    const payload = lastPayload();

    // `limit` is the one parser the reset may leave alone: it is a page size, not a filter.
    for (const key of Object.keys(notificationsParsers)) {
      if (key === "limit") {
        continue;
      }
      expect(payload[key]).toBeNull();
    }
  });

  it("keeps reset disabled while only paging and empty search are in the URL", () => {
    render(createElement(NotificationsHeader, {}));

    const reset = screen.getByRole<HTMLButtonElement>("button", { name: "reset" });
    fireEvent.click(reset);

    expect(reset.disabled).toBe(true);
    expect(setFilters).not.toHaveBeenCalled();
  });

  it("shows the total, read and unread counts on the status tabs", () => {
    render(createElement(NotificationsHeader, { stats: { read: 7, total: 12, unread: 5 } }));

    expect(screen.getByRole("tab", { name: "tab_all (12)" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "tab_read (7)" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "tab_unread (5)" })).toBeTruthy();
  });

  it("does not let an empty status bucket be selected", () => {
    render(createElement(NotificationsHeader, { stats: { read: 12, total: 12, unread: 0 } }));
    const unread = screen.getByRole<HTMLButtonElement>("tab", { name: "tab_unread (0)" });

    fireEvent.mouseDown(unread, { button: 0, ctrlKey: false });

    expect(unread.disabled).toBe(true);
    expect(setFilters).not.toHaveBeenCalled();
  });

  it("switches to unread by setting isRead false and dropping the page", () => {
    render(createElement(NotificationsHeader, { stats: { read: 7, total: 12, unread: 5 } }));

    clickTab("tab_unread (5)");

    expect(lastPayload()).toEqual({ isRead: false, page: null });
  });

  it("returns to every status without a boolean filter", () => {
    state.value = { ...noFilters, isRead: false };
    render(createElement(NotificationsHeader, { stats: { read: 7, total: 12, unread: 5 } }));

    clickTab("tab_all (12)");

    expect(lastPayload()).toEqual({ isRead: null, page: null });
  });
});
