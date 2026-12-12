import { beforeEach, describe, expect, it, vi } from "vitest";

import { syncWorkspaceSeats } from "./seat-sync";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const REQUEST_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";

const dbMock = vi.hoisted(() => ({
  billingSubscription: { findFirst: vi.fn() },
  workspaceMember: { count: vi.fn() },
}));

const stripeMock = vi.hoisted(() => ({
  subscriptions: { retrieve: vi.fn(), update: vi.fn() },
}));

const redisMock = vi.hoisted(() => {
  const client = { del: vi.fn(), set: vi.fn() };
  const state: { importError: Error | null } = { importError: null };

  return { client, state };
});

vi.mock("@/server/core/db", () => ({ prisma: dbMock }));
vi.mock("@/server/core/redis", () => ({
  get redisClient() {
    if (redisMock.state.importError != null) {
      throw redisMock.state.importError;
    }

    return redisMock.client;
  },
}));
vi.mock("./stripe-client", () => ({
  getStripeClient: () => stripeMock,
  providerEnvironment: () => "test",
}));

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    externalStatus: "active",
    externalSubscriptionId: "sub_1",
    externalSubscriptionItemId: "si_1",
    quantity: 2,
    ...overrides,
  };
}

function arrange(input: {
  members: number;
  remoteQuantity?: number;
  subscription: null | Record<string, unknown>;
}) {
  dbMock.workspaceMember.count.mockResolvedValue(input.members);
  dbMock.billingSubscription.findFirst.mockResolvedValue(input.subscription);
  stripeMock.subscriptions.retrieve.mockResolvedValue({
    items: { data: [{ quantity: input.remoteQuantity ?? 1 }] },
  });
}

describe("syncWorkspaceSeats", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    redisMock.state.importError = null;
    redisMock.client.set.mockReset().mockResolvedValue("OK");
    redisMock.client.del.mockReset().mockResolvedValue(1);
  });

  it("bills the extra seat immediately when the workspace grows", async () => {
    arrange({ members: 3, remoteQuantity: 2, subscription: subscription() });

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 3, synced: true });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith(
      "sub_1",
      {
        items: [{ id: "si_1", quantity: 3 }],
        proration_behavior: "always_invoice",
      },
      { idempotencyKey: `doxynix:test:seats:${WORKSPACE_ID}:${REQUEST_ID}` },
    );
  });

  it("prorates instead of invoicing when the workspace shrinks", async () => {
    arrange({ members: 1, remoteQuantity: 4, subscription: subscription({ quantity: 4 }) });

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 1, synced: true });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith(
      "sub_1",
      {
        items: [{ id: "si_1", quantity: 1 }],
        proration_behavior: "create_prorations",
      },
      expect.objectContaining({ idempotencyKey: expect.stringContaining(":seats:") }),
    );
  });

  it("trusts Stripe, not the local mirror, when the webhook has not arrived yet", async () => {
    arrange({ members: 2, remoteQuantity: 1, subscription: subscription({ quantity: 1 }) });

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 2, synced: true });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith(
      "sub_1",
      expect.objectContaining({ items: [{ id: "si_1", quantity: 2 }] }),
      expect.anything(),
    );
  });

  it("never bills zero seats", async () => {
    arrange({ members: 0, remoteQuantity: 2, subscription: subscription({ quantity: 2 }) });

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 1, synced: true });
  });

  it("skips Stripe entirely for a workspace without a subscription", async () => {
    arrange({ members: 3, subscription: null });

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 3, synced: false });
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it("does nothing when the paid quantity already matches the members", async () => {
    arrange({ members: 2, remoteQuantity: 2, subscription: subscription({ quantity: 2 }) });

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 2, synced: false });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it("leaves a past_due subscription to dunning", async () => {
    arrange({
      members: 4,
      subscription: subscription({ externalStatus: "past_due" }),
    });

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 4, synced: false });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it("counts members of the requested workspace only", async () => {
    arrange({ members: 1, remoteQuantity: 1, subscription: subscription({ quantity: 1 }) });

    await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(dbMock.workspaceMember.count).toHaveBeenCalledWith({
      where: { workspaceId: WORKSPACE_ID },
    });
    expect(dbMock.billingSubscription.findFirst).toHaveBeenCalledWith({
      select: expect.objectContaining({ externalSubscriptionItemId: true }),
      where: { isCurrent: true, workspaceId: WORKSPACE_ID },
    });
  });

  it("syncs without the lock when the redis module cannot be imported", async () => {
    arrange({ members: 3, remoteQuantity: 2, subscription: subscription() });
    redisMock.state.importError = new Error("redis down");

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 3, synced: true });
    expect(redisMock.client.set).not.toHaveBeenCalled();
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
  });

  it("syncs without the lock when Redis rejects the acquire", async () => {
    arrange({ members: 3, remoteQuantity: 2, subscription: subscription() });
    redisMock.client.set.mockRejectedValueOnce(new Error("redis down"));

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 3, synced: true });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
    expect(redisMock.client.del).not.toHaveBeenCalled();
  });

  it("treats a subscription without a line item as a single seat", async () => {
    arrange({ members: 1, subscription: subscription() });
    stripeMock.subscriptions.retrieve.mockResolvedValue({ items: { data: [] } });

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 1, synced: false });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it("still syncs once when another worker holds the lock through every retry", async () => {
    arrange({ members: 3, remoteQuantity: 2, subscription: subscription() });
    redisMock.client.set.mockResolvedValue(null);

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 3, synced: true });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
    expect(redisMock.client.set).toHaveBeenCalledTimes(5);
    expect(redisMock.client.set).toHaveBeenCalledWith(`seat-sync:${WORKSPACE_ID}`, "1", {
      nx: true,
      px: 15_000,
    });
    expect(redisMock.client.del).not.toHaveBeenCalled();
  });

  it("releases the lock when the sync itself throws", async () => {
    arrange({ members: 3, remoteQuantity: 2, subscription: subscription() });
    dbMock.workspaceMember.count.mockRejectedValueOnce(new Error("db down"));

    await expect(
      syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID }),
    ).rejects.toThrow("db down");

    expect(redisMock.client.del).toHaveBeenCalledWith(`seat-sync:${WORKSPACE_ID}`);
  });

  it("does not let a failed lock release break the sync", async () => {
    arrange({ members: 3, remoteQuantity: 2, subscription: subscription() });
    redisMock.client.del.mockRejectedValueOnce(new Error("redis down"));

    const result = await syncWorkspaceSeats({ requestId: REQUEST_ID, workspaceId: WORKSPACE_ID });

    expect(result).toEqual({ quantity: 3, synced: true });
  });
});
