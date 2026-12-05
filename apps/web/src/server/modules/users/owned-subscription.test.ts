import { beforeEach, describe, expect, it, vi } from "vitest";

import { listMemberWorkspaceIds, syncSeatsAfterUserDeletion } from "./owned-subscription";

const dbMock = vi.hoisted(() => ({
  workspaceMember: { findMany: vi.fn() },
}));
const seatSyncMock = vi.hoisted(() => vi.fn());
const issueMock = vi.hoisted(() => vi.fn());
const logMock = vi.hoisted(() => ({ error: vi.fn() }));

vi.mock("@/server/core/db", () => ({ prisma: dbMock }));
vi.mock("@/server/core/billing/seat-sync", () => ({ syncWorkspaceSeats: seatSyncMock }));
vi.mock("@/server/core/billing/issue", () => ({ upsertBillingIssue: issueMock }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: logMock }));

beforeEach(() => {
  vi.resetAllMocks();
  issueMock.mockResolvedValue(undefined);
});

describe("seat sync around account deletion", () => {
  it("returns the workspaces the user belongs to", async () => {
    dbMock.workspaceMember.findMany.mockResolvedValue([
      { workspaceId: "ws_1" },
      { workspaceId: "ws_2" },
    ]);

    await expect(listMemberWorkspaceIds("user_1")).resolves.toEqual(["ws_1", "ws_2"]);
    expect(dbMock.workspaceMember.findMany).toHaveBeenCalledWith({
      select: { workspaceId: true },
      where: { userId: "user_1" },
    });
  });

  it("re-bills every workspace the deleted user belonged to", async () => {
    seatSyncMock.mockResolvedValue({ quantity: 1, synced: true });

    await syncSeatsAfterUserDeletion(["ws_1", "ws_2"], "user_1");

    expect(seatSyncMock).toHaveBeenCalledTimes(2);
    expect(seatSyncMock).toHaveBeenNthCalledWith(1, {
      requestId: "user-delete:user_1:ws_1",
      workspaceId: "ws_1",
    });
    expect(seatSyncMock).toHaveBeenNthCalledWith(2, {
      requestId: "user-delete:user_1:ws_2",
      workspaceId: "ws_2",
    });
    expect(issueMock).not.toHaveBeenCalled();
  });

  it("records a warning issue for the workspace whose sync failed", async () => {
    seatSyncMock.mockRejectedValue(new Error("stripe unavailable"));

    await expect(syncSeatsAfterUserDeletion(["ws_1"], "user_1")).resolves.toBeUndefined();

    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "users.seat_sync_after_delete_failed",
        userId: "user_1",
        workspaceId: "ws_1",
      }),
    );
    expect(issueMock).toHaveBeenCalledWith(dbMock, {
      dedupeKey: "seat_sync_failed:ws_1",
      details: { error: "stripe unavailable", source: "user_delete" },
      kind: "SEAT_SYNC_FAILED",
      severity: "WARNING",
      source: "users",
      workspaceId: "ws_1",
    });
  });

  it("keeps going when one workspace fails to sync", async () => {
    seatSyncMock
      .mockRejectedValueOnce(new Error("stripe unavailable"))
      .mockResolvedValueOnce({ quantity: 1, synced: true });

    await expect(syncSeatsAfterUserDeletion(["ws_1", "ws_2"], "user_1")).resolves.toBeUndefined();

    expect(seatSyncMock).toHaveBeenCalledTimes(2);
    expect(issueMock).toHaveBeenCalledTimes(1);
    expect(logMock.error).toHaveBeenCalledTimes(1);
  });

  it("labels a non-Error rejection as unknown instead of leaking the thrown value", async () => {
    seatSyncMock.mockRejectedValue("boom");

    await syncSeatsAfterUserDeletion(["ws_1"], "user_1");

    expect(issueMock).toHaveBeenCalledWith(
      dbMock,
      expect.objectContaining({ details: { error: "unknown", source: "user_delete" } }),
    );
  });

  it("does not let a failing issue write stop the remaining workspaces", async () => {
    seatSyncMock.mockRejectedValue(new Error("stripe unavailable"));
    issueMock.mockRejectedValueOnce(new Error("db down"));

    await expect(syncSeatsAfterUserDeletion(["ws_1", "ws_2"], "user_1")).resolves.toBeUndefined();

    expect(seatSyncMock).toHaveBeenCalledTimes(2);
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "users.seat_sync_issue_failed", workspaceId: "ws_1" }),
    );
  });
});
