import { hashKey } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { urlStateFromSearchParams } from "@/shared/lib/url-state";

import { dashboardParsers, dashboardRangeInput } from "./dashboard-parsers";

// The prefetch pattern rests on an invariant nothing in the type system enforces: the key the server
// builds must hash identically to the key the client builds. When it does not, the prefetch still
// runs and still succeeds — it just populates a cache entry nobody reads, with no error anywhere.
// These tests are the only guard on that.
describe("dashboard prefetch input", () => {
  const hash = (input: ReturnType<typeof dashboardRangeInput>) =>
    hashKey([["analytics", "getDashboardStats"], { input, type: "query" }]);

  it("matches the client input on a clean URL", () => {
    // What `useDashboardStats()` builds: nuqs applies the parser defaults and the component maps
    // null to undefined.
    const client = dashboardRangeInput({
      from: null,
      period: dashboardParsers.period.defaultValue,
      to: null,
    });

    // What the RSC builds from an absent searchParams.
    const server = dashboardRangeInput(urlStateFromSearchParams(dashboardParsers, {}));

    expect(hash(server)).toBe(hash(client));
  });

  it("matches the client input on a filtered URL", () => {
    const from = new Date("2026-01-02T00:00:00.000Z");
    const to = new Date("2026-02-03T00:00:00.000Z");
    const query = { from: from.toISOString(), period: "7d", to: to.toISOString() };

    // What `useQueryStates` hands the container for the same URL, built by the test rather than by
    // the builder under test.
    const client = { from, period: "7d" as const, to };
    const server = dashboardRangeInput(urlStateFromSearchParams(dashboardParsers, query));

    expect(server).toEqual(client);
    expect(hash(server)).toBe(hash(client));
  });

  it("does not treat null as undefined, because the two hash differently", () => {
    // Guards the normalisation every server-side builder depends on.
    expect(hashKey([{ a: null }])).not.toBe(hashKey([{ a: undefined }]));
    expect(dashboardRangeInput({ from: null }).from).toBeUndefined();
  });

  it("falls back to the default for a period the analytics schema would reject", () => {
    // `?period=1y` must not become a `BAD_REQUEST`: nuqs yields null and the builder defaults it.
    const unknown = urlStateFromSearchParams(dashboardParsers, { period: "1y" });
    expect(unknown.period).toBeNull();
    expect(dashboardRangeInput(unknown).period).toBe("30d");

    const custom = urlStateFromSearchParams(dashboardParsers, { period: "custom" });
    expect(dashboardRangeInput(custom).period).toBe("custom");
  });
});
