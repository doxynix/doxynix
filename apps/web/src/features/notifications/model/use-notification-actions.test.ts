// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  FeedData,
  NotificationGetAll,
  Stats,
  UiNotification,
} from "@/entities/notification/model/notifications.types";

import { useNotificationActions } from "./use-notification-actions";

const mocks = vi.hoisted(() => {
  type Fn = ReturnType<typeof vi.fn>;

  const deleteOneFn = vi.fn();
  const deleteReadFn = vi.fn();
  const markAllFn = vi.fn();
  const markAsFn = vi.fn();

  const builtOptions = new Map<string, Record<string, unknown>>();

  const mutation = (path: string[], fn: Fn) => ({
    mutationKey: () => [[...path]],
    mutationOptions: (options: Record<string, unknown> = {}) => {
      const built = { ...options, mutationFn: fn, mutationKey: [[...path]] };
      builtOptions.set(path.join("."), built);

      return built;
    },
  });

  const listKey = [["notification", "getAll"], { type: "query" }];
  const feedKey = [["notification", "getFeed"], { type: "infinite" }];
  const statsKey = [["notification", "getStats"], { type: "query" }];

  const query = (path: string[]) => ({ pathFilter: () => ({ queryKey: [path] }) });

  return {
    builtOptions,
    deleteOneFn,
    deleteReadFn,
    keys: { feed: feedKey, list: listKey, stats: statsKey },
    markAllFn,
    markAsFn,
    trpc: {
      notification: {
        deleteOne: mutation(["notification", "deleteOne"], deleteOneFn),
        deleteRead: mutation(["notification", "deleteRead"], deleteReadFn),
        getAll: { ...query(["notification", "getAll"]), queryKey: () => listKey },
        getFeed: {
          ...query(["notification", "getFeed"]),
          infiniteQueryKey: () => feedKey,
        },
        getStats: { ...query(["notification", "getStats"]), queryKey: () => statsKey },
        markAllAsRead: mutation(["notification", "markAllAsRead"], markAllFn),
        markAs: mutation(["notification", "markAs"], markAsFn),
      },
    },
  };
});

vi.mock("@/shared/api/trpc", () => ({ useTRPC: () => mocks.trpc }));

const note = (id: string, isRead: boolean) => ({ id, isRead }) as unknown as UiNotification;

const listOf = (...items: UiNotification[]) =>
  ({ items, meta: { hasNextPage: false } }) as unknown as NotificationGetAll;

const feedOf = (...pages: UiNotification[][]) =>
  ({ pageParams: [undefined], pages: pages.map((items) => ({ items })) }) as unknown as FeedData;

const flagsOf = (items: UiNotification[] | undefined) =>
  items?.map((item) => [item.id, item.isRead]);

// TanStack appends the mutation context as a second argument, so only the variables are under test.
const sentPayload = (fn: typeof mocks.markAsFn) => fn.mock.calls[0]?.[0];

const filters = {
  from: new Date("2026-01-01T00:00:00Z"),
  isRead: true,
  limit: 20,
  owner: "acme",
  page: 1,
  repo: "widgets",
  search: "timeout",
  to: new Date("2026-01-31T00:00:00Z"),
  type: "ERROR" as const,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, reject, resolve };
}

function renderActions(seed?: { feed?: FeedData; list?: NotificationGetAll; stats?: Stats }) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });

  if (seed?.feed != null) {
    client.setQueryData(mocks.keys.feed, seed.feed);
  }

  if (seed?.list != null) {
    client.setQueryData(mocks.keys.list, seed.list);
  }

  if (seed?.stats != null) {
    client.setQueryData(mocks.keys.stats, seed.stats);
  }

  const invalidate = vi.spyOn(client, "invalidateQueries");
  const view = renderHook(() => useNotificationActions(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });

  return { client, invalidate, ...view };
}

describe("useNotificationActions", () => {
  beforeEach(() => {
    mocks.deleteOneFn.mockReset();
    mocks.deleteReadFn.mockReset();
    mocks.markAllFn.mockReset();
    mocks.markAsFn.mockReset();
  });

  it("starts with every action idle and no pending ids", () => {
    const { result } = renderActions();

    expect(result.current.deleteOne.isPending).toBe(false);
    expect(result.current.deleteRead.isPending).toBe(false);
    expect(result.current.markAllAsRead.isPending).toBe(false);
    expect(result.current.markAs.isPending).toBe(false);
    expect(result.current.deleteOne.pendingIds).toEqual([]);
    expect(result.current.markAs.pendingIds).toEqual([]);
  });

  it("marks the notification read in the list, the feed and the stats before the request settles", async () => {
    const request = deferred<{ success: boolean }>();
    mocks.markAsFn.mockReturnValue(request.promise);

    const { client, result } = renderActions({
      feed: feedOf([note("a", false), note("b", false)]),
      list: listOf(note("a", false), note("b", true)),
      stats: { read: 1, total: 2, unread: 1 },
    });

    act(() => {
      result.current.markAs.mutate("a", true);
    });

    await waitFor(() =>
      expect(client.getQueryData(mocks.keys.stats)).toEqual({ read: 2, total: 2, unread: 0 }),
    );
    expect(flagsOf(client.getQueryData<NotificationGetAll>(mocks.keys.list)?.items)).toEqual([
      ["a", true],
      ["b", true],
    ]);
    expect(flagsOf(client.getQueryData<FeedData>(mocks.keys.feed)?.pages[0]?.items)).toEqual([
      ["a", true],
      ["b", false],
    ]);

    await act(async () => {
      request.resolve({ success: true });
    });
    await waitFor(() => expect(result.current.markAs.isPending).toBe(false));
  });

  it("sends the id and the read flag, then invalidates stats, list and feed", async () => {
    mocks.markAsFn.mockResolvedValue({ success: true });
    const { invalidate, result } = renderActions({ list: listOf(note("a", false)) });

    await act(async () => {
      result.current.markAs.mutate("a", true);
    });

    expect(sentPayload(mocks.markAsFn)).toEqual({ id: "a", isRead: true });

    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(3));
    const keys = invalidate.mock.calls.map(([filter]) => filter?.queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        [["notification", "getStats"]],
        [["notification", "getAll"]],
        [["notification", "getFeed"]],
      ]),
    );
  });

  it("restores list, feed and stats when markAs fails", async () => {
    const request = deferred<{ success: boolean }>();
    mocks.markAsFn.mockReturnValue(request.promise);
    const stats = { read: 0, total: 1, unread: 1 };
    const { client, invalidate, result } = renderActions({
      feed: feedOf([note("a", false)]),
      list: listOf(note("a", false)),
      stats,
    });

    act(() => {
      result.current.markAs.mutate("a", true);
    });
    await waitFor(() =>
      expect(client.getQueryData(mocks.keys.stats)).toEqual({ read: 1, total: 1, unread: 0 }),
    );

    await act(async () => {
      request.reject(new Error("notification service unavailable"));
    });

    await waitFor(() => expect(result.current.markAs.isPending).toBe(false));
    expect(client.getQueryData(mocks.keys.stats)).toEqual(stats);
    expect(flagsOf(client.getQueryData<NotificationGetAll>(mocks.keys.list)?.items)).toEqual([
      ["a", false],
    ]);
    expect(flagsOf(client.getQueryData<FeedData>(mocks.keys.feed)?.pages[0]?.items)).toEqual([
      ["a", false],
    ]);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("leaves the unread counter alone when the cached item already has the requested state", async () => {
    mocks.markAsFn.mockResolvedValue({ success: true });
    // Deliberately inconsistent: the guard keys off the cached item, not off the counters.
    const stats = { read: 0, total: 2, unread: 2 };
    const { client, result } = renderActions({ list: listOf(note("a", true)), stats });

    await act(async () => {
      result.current.markAs.mutate("a", true);
    });

    expect(client.getQueryData(mocks.keys.stats)).toEqual(stats);
  });

  it("does not decrement unread when the list snapshot does not contain the notification", async () => {
    mocks.markAsFn.mockResolvedValue({ success: true });
    const stats = { read: 0, total: 2, unread: 1 };
    const { client, result } = renderActions({ list: listOf(note("b", true)), stats });

    await act(async () => {
      result.current.markAs.mutate("ghost", true);
    });

    expect(client.getQueryData(mocks.keys.stats)).toEqual(stats);
    expect(flagsOf(client.getQueryData<NotificationGetAll>(mocks.keys.list)?.items)).toEqual([
      ["b", true],
    ]);
  });

  it("does not increment unread when marking an item outside the list snapshot unread", async () => {
    mocks.markAsFn.mockResolvedValue({ success: true });
    const stats = { read: 0, total: 2, unread: 1 };
    const { client, result } = renderActions({ list: listOf(note("b", true)), stats });

    await act(async () => {
      result.current.markAs.mutate("ghost", false);
    });

    expect(client.getQueryData(mocks.keys.stats)).toEqual(stats);
  });

  it("decrements stats for a notification that only exists in the feed", async () => {
    mocks.deleteOneFn.mockResolvedValue({ success: true });
    const stats = { read: 0, total: 3, unread: 2 };
    const { client, result } = renderActions({
      feed: feedOf([note("ghost", false), note("b", true)]),
      list: listOf(note("b", true)),
      stats,
    });

    await act(async () => {
      result.current.deleteOne.mutate("ghost");
    });

    expect(client.getQueryData(mocks.keys.stats)).toEqual({ read: 0, total: 2, unread: 1 });
  });

  it("tracks pending markAs and deleteOne ids while their requests are in flight", async () => {
    const markRequest = deferred<{ success: boolean }>();
    const deleteRequest = deferred<{ success: boolean }>();
    mocks.markAsFn.mockReturnValue(markRequest.promise);
    mocks.deleteOneFn.mockReturnValue(deleteRequest.promise);
    const { result } = renderActions({ list: listOf(note("a", false), note("d", true)) });

    act(() => {
      result.current.markAs.mutate("a", true);
      result.current.deleteOne.mutate("d");
    });

    await waitFor(() => expect(result.current.markAs.pendingIds).toEqual(["a"]));
    expect(result.current.deleteOne.pendingIds).toEqual(["d"]);
    expect(result.current.markAs.isPending).toBe(true);
    expect(result.current.deleteOne.isPending).toBe(true);

    await act(async () => {
      markRequest.resolve({ success: true });
      deleteRequest.resolve({ success: true });
    });

    await waitFor(() => expect(result.current.markAs.pendingIds).toEqual([]));
    expect(result.current.deleteOne.pendingIds).toEqual([]);
  });

  it("removes an unread notification from list and feed and decrements total and unread", async () => {
    const request = deferred<{ success: boolean }>();
    mocks.deleteOneFn.mockReturnValue(request.promise);
    const { client, result } = renderActions({
      feed: feedOf([note("a", false), note("c", true)]),
      list: listOf(note("a", false), note("b", true)),
      stats: { read: 2, total: 3, unread: 2 },
    });

    act(() => {
      result.current.deleteOne.mutate("a");
    });

    await waitFor(() =>
      expect(client.getQueryData(mocks.keys.stats)).toEqual({ read: 2, total: 2, unread: 1 }),
    );
    expect(flagsOf(client.getQueryData<NotificationGetAll>(mocks.keys.list)?.items)).toEqual([
      ["b", true],
    ]);
    expect(flagsOf(client.getQueryData<FeedData>(mocks.keys.feed)?.pages[0]?.items)).toEqual([
      ["c", true],
    ]);

    await act(async () => {
      request.resolve({ success: true });
    });
  });

  it("decrements read instead of unread when deleting a read notification", async () => {
    mocks.deleteOneFn.mockResolvedValue({ success: true });
    const { client, result } = renderActions({
      list: listOf(note("a", false), note("b", true)),
      stats: { read: 2, total: 3, unread: 1 },
    });

    await act(async () => {
      result.current.deleteOne.mutate("b");
    });

    expect(client.getQueryData(mocks.keys.stats)).toEqual({ read: 1, total: 2, unread: 1 });
  });

  it("sends only the id to deleteOne", async () => {
    mocks.deleteOneFn.mockResolvedValue({ success: true });
    const { result } = renderActions({ list: listOf(note("a", false)) });

    await act(async () => {
      result.current.deleteOne.mutate("a");
    });

    expect(sentPayload(mocks.deleteOneFn)).toEqual({ id: "a" });
  });

  it("leaves the cache untouched when deleting an id the list snapshot does not contain", async () => {
    mocks.deleteOneFn.mockResolvedValue({ success: true });
    const stats = { read: 0, total: 2, unread: 1 };
    const { client, result } = renderActions({
      list: listOf(note("a", false)),
      stats,
    });

    await act(async () => {
      result.current.deleteOne.mutate("ghost");
    });

    expect(client.getQueryData(mocks.keys.stats)).toEqual(stats);
    expect(flagsOf(client.getQueryData<NotificationGetAll>(mocks.keys.list)?.items)).toEqual([
      ["a", false],
    ]);
  });

  it("restores list, feed and stats when deleteOne fails", async () => {
    const request = deferred<{ success: boolean }>();
    mocks.deleteOneFn.mockReturnValue(request.promise);
    const stats = { read: 0, total: 1, unread: 1 };
    const { client, invalidate, result } = renderActions({
      feed: feedOf([note("a", false)]),
      list: listOf(note("a", false)),
      stats,
    });

    act(() => {
      result.current.deleteOne.mutate("a");
    });
    await waitFor(() =>
      expect(client.getQueryData(mocks.keys.stats)).toEqual({ read: 0, total: 0, unread: 0 }),
    );

    await act(async () => {
      request.reject(new Error("delete failed"));
    });

    await waitFor(() => expect(client.getQueryData(mocks.keys.stats)).toEqual(stats));
    expect(flagsOf(client.getQueryData<NotificationGetAll>(mocks.keys.list)?.items)).toEqual([
      ["a", false],
    ]);
    expect(flagsOf(client.getQueryData<FeedData>(mocks.keys.feed)?.pages[0]?.items)).toEqual([
      ["a", false],
    ]);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("maps the cached filters onto the deleteRead payload and drops paging and read flags", async () => {
    mocks.deleteReadFn.mockResolvedValue({ deletedCount: 2, success: true });
    const { result } = renderActions();

    await act(async () => {
      result.current.deleteRead.mutate(filters);
    });

    const payload = sentPayload(mocks.deleteReadFn);
    expect(payload).toEqual({
      from: filters.from,
      repoName: "widgets",
      repoOwner: "acme",
      search: "timeout",
      to: filters.to,
      type: "ERROR",
    });
  });

  it("sends an empty payload when deleteRead is called without filters", async () => {
    mocks.deleteReadFn.mockResolvedValue({ deletedCount: 0, success: true });
    const { result } = renderActions();

    await act(async () => {
      result.current.deleteRead.mutate();
    });

    expect(sentPayload(mocks.deleteReadFn)).toEqual({});
  });

  it("does not patch the cache optimistically when clearing read notifications", async () => {
    const request = deferred<{ deletedCount: number; success: boolean }>();
    mocks.deleteReadFn.mockReturnValue(request.promise);
    const stats = { read: 2, total: 2, unread: 0 };
    const { client, result } = renderActions({
      list: listOf(note("a", true), note("b", true)),
      stats,
    });

    act(() => {
      result.current.deleteRead.mutate();
    });

    await waitFor(() => expect(result.current.deleteRead.isPending).toBe(true));
    expect(flagsOf(client.getQueryData<NotificationGetAll>(mocks.keys.list)?.items)).toEqual([
      ["a", true],
      ["b", true],
    ]);
    expect(client.getQueryData(mocks.keys.stats)).toEqual(stats);

    await act(async () => {
      request.resolve({ deletedCount: 2, success: true });
    });
  });

  it("marks every notification read and zeroes unread for markAllAsRead", async () => {
    mocks.markAllFn.mockResolvedValue({ success: true, updatedCount: 2 });
    const { client, result } = renderActions({
      feed: feedOf([note("a", false)], [note("b", false)]),
      list: listOf(note("a", false), note("b", false)),
      stats: { read: 1, total: 2, unread: 1 },
    });

    await act(async () => {
      result.current.markAllAsRead.mutate();
    });

    expect(sentPayload(mocks.markAllFn)).toEqual({});
    expect(client.getQueryData(mocks.keys.stats)).toEqual({ read: 2, total: 2, unread: 0 });
    expect(flagsOf(client.getQueryData<NotificationGetAll>(mocks.keys.list)?.items)).toEqual([
      ["a", true],
      ["b", true],
    ]);
    expect(flagsOf(client.getQueryData<FeedData>(mocks.keys.feed)?.pages[1]?.items)).toEqual([
      ["b", true],
    ]);
  });

  it("maps the cached filters onto the markAllAsRead payload", async () => {
    mocks.markAllFn.mockResolvedValue({ success: true, updatedCount: 1 });
    const { result } = renderActions({ list: listOf(note("a", false)) });

    await act(async () => {
      result.current.markAllAsRead.mutate(filters);
    });

    expect(sentPayload(mocks.markAllFn)).toEqual({
      from: filters.from,
      repoName: "widgets",
      repoOwner: "acme",
      search: "timeout",
      to: filters.to,
      type: "ERROR",
    });
  });

  it("keeps cached notifications untouched while a filtered markAllAsRead is pending", async () => {
    const request = deferred<{ success: boolean; updatedCount: number }>();
    mocks.markAllFn.mockReturnValue(request.promise);
    const stats = { read: 1, total: 2, unread: 1 };
    const { client, result } = renderActions({
      feed: feedOf([note("a", false), note("b", false)]),
      list: listOf(note("a", false), note("b", false)),
      stats,
    });

    act(() => {
      result.current.markAllAsRead.mutate({ ...filters, type: "ERROR" });
    });

    await waitFor(() => expect(result.current.markAllAsRead.isPending).toBe(true));
    expect(client.getQueryData(mocks.keys.stats)).toEqual(stats);
    expect(flagsOf(client.getQueryData<NotificationGetAll>(mocks.keys.list)?.items)).toEqual([
      ["a", false],
      ["b", false],
    ]);
    expect(flagsOf(client.getQueryData<FeedData>(mocks.keys.feed)?.pages[0]?.items)).toEqual([
      ["a", false],
      ["b", false],
    ]);

    await act(async () => {
      request.resolve({ success: true, updatedCount: 1 });
    });

    await waitFor(() => expect(result.current.markAllAsRead.isPending).toBe(false));
  });

  it("restores the cache when markAllAsRead fails and returns to idle", async () => {
    const request = deferred<{ success: boolean; updatedCount: number }>();
    mocks.markAllFn.mockReturnValue(request.promise);
    const stats = { read: 1, total: 2, unread: 1 };
    const { client, result } = renderActions({
      list: listOf(note("a", false), note("b", true)),
      stats,
    });

    act(() => {
      result.current.markAllAsRead.mutate();
    });
    await waitFor(() => expect(result.current.markAllAsRead.isPending).toBe(true));
    await waitFor(() =>
      expect(client.getQueryData(mocks.keys.stats)).toEqual({
        read: stats.total,
        total: stats.total,
        unread: 0,
      }),
    );

    await act(async () => {
      request.reject(new Error("bulk update failed"));
    });

    await waitFor(() => expect(result.current.markAllAsRead.isPending).toBe(false));
    expect(client.getQueryData(mocks.keys.stats)).toEqual(stats);
    expect(flagsOf(client.getQueryData<NotificationGetAll>(mocks.keys.list)?.items)).toEqual([
      ["a", false],
      ["b", true],
    ]);
  });

  it("invalidates the stats, list and feed queries through invalidateAll", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.invalidateAll();
    });

    const keys = invalidate.mock.calls.map(([filter]) => filter?.queryKey);
    expect(keys).toHaveLength(3);
    expect(keys).toEqual(
      expect.arrayContaining([
        [["notification", "getStats"]],
        [["notification", "getAll"]],
        [["notification", "getFeed"]],
      ]),
    );
  });

  it("aborts the mutation when the snapshot cannot be captured", async () => {
    mocks.deleteOneFn.mockResolvedValue({ success: true });
    const stats = { read: 0, total: 1, unread: 1 };
    const { client, invalidate, result } = renderActions({
      list: listOf(note("a", false)),
      stats,
    });
    const cancel = vi.spyOn(client, "cancelQueries").mockRejectedValue(new Error("cancel failed"));

    await act(async () => {
      result.current.deleteOne.mutate("a");
    });

    await waitFor(() => expect(result.current.deleteOne.isPending).toBe(false));
    expect(cancel).toHaveBeenCalled();
    expect(mocks.deleteOneFn).not.toHaveBeenCalled();
    expect(client.getQueryData(mocks.keys.stats)).toEqual(stats);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it.each(["deleteOne", "markAs", "markAllAsRead"] as const)(
    "does not roll back %s when onError receives no snapshot",
    (name) => {
      const stats = { read: 0, total: 1, unread: 1 };
      const { client } = renderActions({ stats });
      const options = mocks.builtOptions.get(`notification.${name}`);
      if (options == null) {
        throw new Error(`mutation options for ${name} were not built`);
      }
      const onError = options.onError as (
        error: Error,
        variables: undefined,
        snapshot: undefined,
      ) => void;

      expect(() => onError(new Error("cancel failed"), undefined, undefined)).not.toThrow();
      expect(client.getQueryData(mocks.keys.stats)).toEqual(stats);
    },
  );

  it("treats a feed query that has not loaded yet as empty when resolving the target", async () => {
    mocks.markAsFn.mockResolvedValue({ success: true });
    const stats = { read: 0, total: 2, unread: 1 };
    const { client, result } = renderActions({
      list: listOf(note("b", true)),
      stats,
    });
    client.getQueryCache().build(client, { queryKey: mocks.keys.feed });

    await act(async () => {
      result.current.markAs.mutate("ghost", true);
    });

    expect(sentPayload(mocks.markAsFn)).toEqual({ id: "ghost", isRead: true });
    expect(client.getQueryData(mocks.keys.stats)).toEqual(stats);
  });
});
