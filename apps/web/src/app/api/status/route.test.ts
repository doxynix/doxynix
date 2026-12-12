import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type MonitorStatus = "down" | "maintenance" | "paused" | "pending" | "up";

const UPSTREAM_URL = "https://uptime.betterstack.com/api/v2/monitors";
const TOKEN = "betterstack-test-token";

const mocks = vi.hoisted(() => ({
  appLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/shared/config/env.server", async (importOriginal) => ({
  ...(await importOriginal()),
  BETTERSTACK_TOKEN: "betterstack-test-token",
}));

import { GET } from "./route";

const fetchMock = vi.fn();

function monitorsOf(statuses: MonitorStatus[]) {
  return statuses.map((status, index) => ({
    attributes: { paused: status === "paused", status },
    id: `monitor-${index + 1}`,
  }));
}

function upstream(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return {
    json: vi.fn().mockResolvedValue(body),
    ok: init.ok ?? true,
    status: init.status ?? 200,
  };
}

function statusRequest() {
  return GET(new Request("http://localhost/api/status"));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /api/status", () => {
  it("requests every BetterStack monitor with the API token and a 60-second revalidation", async () => {
    fetchMock.mockResolvedValueOnce(upstream({ data: monitorsOf(["up"]) }));

    await statusRequest();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(UPSTREAM_URL, {
      headers: { Authorization: `Bearer ${TOKEN}` },
      next: { revalidate: 60 },
    });
  });

  it.each<{ expected: string; label: string; statuses: MonitorStatus[] }>([
    { expected: "up", label: "every monitor is up", statuses: ["up"] },
    {
      expected: "up",
      label: "the only other monitors are paused or pending",
      statuses: ["up", "paused", "pending"],
    },
    { expected: "up", label: "the account has no monitors", statuses: [] },
    {
      expected: "maintenance",
      label: "a monitor is under maintenance",
      statuses: ["up", "maintenance"],
    },
    {
      expected: "down",
      label: "a maintenance window overlaps a down monitor",
      statuses: ["maintenance", "down"],
    },
    { expected: "down", label: "several monitors are down", statuses: ["down", "down"] },
  ])("reports $expected when $label", async ({ expected, statuses }) => {
    fetchMock.mockResolvedValueOnce(upstream({ data: monitorsOf(statuses) }));

    const res = await statusRequest();

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: expected });
  });

  it("answers 200 unknown when the upstream answers with an error status", async () => {
    const response = upstream({ data: monitorsOf(["down"]) }, { ok: false, status: 503 });

    fetchMock.mockResolvedValueOnce(response);

    const res = await statusRequest();

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: "unknown" });
    expect(response.json).not.toHaveBeenCalled();
  });

  it("answers 200 unknown when the upstream request rejects", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    const res = await statusRequest();

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: "unknown" });
  });

  it("answers 200 unknown when a 200 body is not JSON", async () => {
    fetchMock.mockResolvedValueOnce({
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token")),
      ok: true,
      status: 200,
    });

    const res = await statusRequest();

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: "unknown" });
  });
});
