import { describe, expect, it } from "vitest";

import type {
  FeedData,
  NotificationGetAll,
  UiNotification,
} from "@/entities/notification/model/notifications.types";

import {
  patchDeleteFeed,
  patchDeleteList,
  patchDeleteStats,
  patchMarkAllFeed,
  patchMarkAllList,
  patchMarkAllStats,
  patchMarkAsFeed,
  patchMarkAsList,
  patchMarkAsStats,
} from "./notification-cache";

const note = (id: string, isRead: boolean) => ({ id, isRead }) as never;

const stats = { read: 3, total: 10, unread: 7 };

function feedOf(...pages: { id: string; isRead: boolean }[][]): FeedData {
  return {
    pageParams: [],
    pages: pages.map((items) => ({ items: items.map((item) => note(item.id, item.isRead)) })),
  } as unknown as FeedData;
}

function listOf(...items: { id: string; isRead: boolean }[]): NotificationGetAll {
  return {
    items: items.map((item) => note(item.id, item.isRead)),
  } as unknown as NotificationGetAll;
}

const flags = (page: { items: { id: string; isRead: boolean }[] }) =>
  page.items.map((item) => [item.id, item.isRead]);

describe("patchMarkAllStats", () => {
  it("moves every notification into read and zeroes unread", () => {
    expect(patchMarkAllStats(stats)).toEqual({ read: 10, total: 10, unread: 0 });
  });

  it("passes through missing stats", () => {
    expect(patchMarkAllStats(undefined)).toBeUndefined();
  });
});

describe("patchMarkAllList", () => {
  it("marks every item as read", () => {
    const page = listOf({ id: "a", isRead: false }, { id: "b", isRead: true });

    expect(patchMarkAllList(page)?.items.every((item) => item.isRead)).toBe(true);
  });

  it("passes through a missing page", () => {
    expect(patchMarkAllList(undefined)).toBeUndefined();
  });
});

describe("patchMarkAllFeed", () => {
  it("marks every item in every page as read", () => {
    const feed = feedOf([{ id: "a", isRead: false }], [{ id: "b", isRead: false }]);

    expect(
      patchMarkAllFeed(feed)?.pages.every((page) => page.items.every((item) => item.isRead)),
    ).toBe(true);
  });

  it("passes through a missing feed", () => {
    expect(patchMarkAllFeed(undefined)).toBeUndefined();
  });
});

describe("patchMarkAsFeed", () => {
  it("flips only the matching notification on its page", () => {
    const feed = feedOf(
      [
        { id: "a", isRead: false },
        { id: "b", isRead: false },
      ],
      [{ id: "c", isRead: false }],
    );

    const patched = patchMarkAsFeed(feed, "b", true);

    expect(flags(patched!.pages[0]!)).toEqual([
      ["a", false],
      ["b", true],
    ]);
    expect(flags(patched!.pages[1]!)).toEqual([["c", false]]);
    expect(flags(feed.pages[0]!)).toEqual([
      ["a", false],
      ["b", false],
    ]);
  });

  it("can mark an item unread", () => {
    const feed = feedOf([{ id: "a", isRead: true }]);

    expect(flags(patchMarkAsFeed(feed, "a", false)!.pages[0]!)).toEqual([["a", false]]);
  });

  it("passes through a missing feed", () => {
    expect(patchMarkAsFeed(undefined, "a", true)).toBeUndefined();
  });
});

describe("patchDeleteFeed", () => {
  it("removes the notification from every page and keeps the rest", () => {
    const feed = feedOf(
      [
        { id: "a", isRead: false },
        { id: "b", isRead: true },
      ],
      [{ id: "b", isRead: true }],
    );

    const patched = patchDeleteFeed(feed, "b");

    expect(flags(patched!.pages[0]!)).toEqual([["a", false]]);
    expect(flags(patched!.pages[1]!)).toEqual([]);
    expect(flags(feed.pages[0]!)).toHaveLength(2);
  });

  it("passes through a missing feed", () => {
    expect(patchDeleteFeed(undefined, "a")).toBeUndefined();
  });
});

describe("patchMarkAsList", () => {
  it("flips only the matching notification", () => {
    const page = listOf({ id: "a", isRead: false }, { id: "b", isRead: false });

    expect(flags(patchMarkAsList(page, "a", true)!)).toEqual([
      ["a", true],
      ["b", false],
    ]);
    expect(flags(page)).toEqual([
      ["a", false],
      ["b", false],
    ]);
  });

  it("passes through a missing page", () => {
    expect(patchMarkAsList(undefined, "a", true)).toBeUndefined();
  });

  it("leaves the list untouched when the id is absent", () => {
    const page = listOf({ id: "a", isRead: false });

    expect(flags(patchMarkAsList(page, "missing", true)!)).toEqual([["a", false]]);
  });
});

describe("patchDeleteList", () => {
  it("removes only the matching notification", () => {
    const page = listOf({ id: "a", isRead: false }, { id: "b", isRead: true });

    expect(flags(patchDeleteList(page, "a")!)).toEqual([["b", true]]);
    expect(flags(page)).toHaveLength(2);
  });

  it("passes through a missing page", () => {
    expect(patchDeleteList(undefined, "a")).toBeUndefined();
  });
});

describe("patchMarkAsStats", () => {
  it("moves one notification from unread to read", () => {
    expect(patchMarkAsStats(stats, false, true)).toEqual({ read: 4, total: 10, unread: 6 });
  });

  it("moves one notification from read back to unread", () => {
    expect(patchMarkAsStats(stats, true, false)).toEqual({ read: 2, total: 10, unread: 8 });
  });

  it("does nothing when the read state did not change", () => {
    expect(patchMarkAsStats(stats, true, true)).toBe(stats);
    expect(patchMarkAsStats(stats, false, false)).toBe(stats);
  });

  it("clamps unread at zero", () => {
    expect(patchMarkAsStats({ read: 3, total: 3, unread: 0 }, false, true)).toEqual({
      read: 3,
      total: 3,
      unread: 0,
    });
  });

  it("clamps unread at total", () => {
    expect(patchMarkAsStats({ read: 0, total: 3, unread: 3 }, true, false)).toEqual({
      read: 0,
      total: 3,
      unread: 3,
    });
  });

  it("passes through missing stats", () => {
    expect(patchMarkAsStats(undefined, false, true)).toBeUndefined();
  });
});

describe("patchDeleteStats", () => {
  it("decrements total and unread for an unread item", () => {
    expect(patchDeleteStats(stats, { isRead: false } as UiNotification)).toEqual({
      read: 3,
      total: 9,
      unread: 6,
    });
  });

  it("decrements total and read for a read item", () => {
    expect(patchDeleteStats(stats, { isRead: true } as UiNotification)).toEqual({
      read: 2,
      total: 9,
      unread: 7,
    });
  });

  it("clamps every counter at zero", () => {
    expect(
      patchDeleteStats({ read: 0, total: 0, unread: 0 }, { isRead: false } as UiNotification),
    ).toEqual({ read: 0, total: 0, unread: 0 });
  });

  it("passes through missing stats or a missing item", () => {
    expect(patchDeleteStats(undefined, { isRead: false } as UiNotification)).toBeUndefined();
    expect(patchDeleteStats(stats, undefined)).toBe(stats);
  });
});
