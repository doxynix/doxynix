import { beforeEach, describe, expect, it, vi } from "vitest";

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import type { RealtimeDeps } from "../deps";
import { notificationHandlers } from "./notifications";

const pushMock = vi.hoisted(() => vi.fn());

const mocks = vi.hoisted(() => ({
  info: vi.fn(),
  invalidateAll: vi.fn(),
  invalidateQueries: vi.fn(),
  success: vi.fn(),
  t: vi.fn((key: string) => `copy:${key}`),
}));

vi.mock("sonner", () => ({ toast: { info: mocks.info, success: mocks.success } }));

const events = REALTIME_CONFIG.events;

function buildHandlers() {
  return notificationHandlers({
    invalidateAll: mocks.invalidateAll,
    queryClient: { invalidateQueries: mocks.invalidateQueries },
    router: { push: pushMock, refresh: vi.fn() },
    t: mocks.t,
    trpc: {
      analysis: { getComments: { pathFilter: () => ["analysis.getComments"] } },
    },
  } as unknown as RealtimeDeps);
}

function handler(event: string) {
  const registered = buildHandlers()[event];

  if (registered == null) {
    throw new Error(`No handler registered for ${event}`);
  }

  return registered;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("notification realtime handlers", () => {
  it("toasts the completion notification and refreshes the feed", () => {
    handler(events.user.notification)({
      data: { body: "Health Score: 91/100", id: "n1", title: "Analysis ready" },
    });

    expect(mocks.success).toHaveBeenCalledWith("Analysis ready", {
      description: "Health Score: 91/100",
    });
    expect(mocks.invalidateAll).toHaveBeenCalledTimes(1);
  });

  it("drops a notification without a body", () => {
    handler(events.user.notification)({ data: { id: "n1", title: "Analysis ready" } });

    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.invalidateAll).not.toHaveBeenCalled();
  });

  it("refreshes the feed on notification-updated", () => {
    handler(events.user.notificationUpdated)({ data: {} });

    expect(mocks.invalidateAll).toHaveBeenCalledTimes(1);
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it("invalidates PR comments when a comment arrives", () => {
    handler(events.user.prCommentReceived)({
      data: {
        author: "ivan",
        authorAvatarUrl: "https://avatars.ivan",
        commentId: "c1",
        prNumber: 7,
        prTitle: "Bound the payload",
        repoName: "doxynix",
        repoOwner: "ivan",
      },
    });

    expect(mocks.invalidateQueries).toHaveBeenCalledWith(["analysis.getComments"]);
    expect(mocks.info).toHaveBeenCalledTimes(1);
  });

  it("drops a malformed PR comment payload", () => {
    handler(events.user.prCommentReceived)({ data: { prNumber: 7 } });

    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
    expect(mocks.info).not.toHaveBeenCalled();
  });

  it("opens the PR when the notification action is clicked", () => {
    handler(events.user.prCommentReceived)({
      data: {
        author: "ivan",
        authorAvatarUrl: "https://avatars.ivan",
        commentId: "c1",
        prNumber: 7,
        prTitle: "Bound the payload",
        repoName: "doxynix",
        repoOwner: "ivan",
      },
    });

    const options = mocks.info.mock.calls[0]?.[1] as {
      action: { onClick: () => void };
    };

    options.action.onClick();

    expect(pushMock).toHaveBeenCalledWith("/dashboard/repo/ivan/doxynix/pull/7");
  });
});
