import { describe, expect, it, vi } from "vitest";

import {
  BillingCatalogError,
  type BillingCatalogErrorCode,
  PRO_PLAN_CODE,
  planEntitlements,
  proPlan,
  resolvePlanForPrice,
} from "./billing.catalog";

function rejectionCode(run: () => unknown): BillingCatalogErrorCode | "NO_ERROR" {
  try {
    run();
  } catch (error) {
    return error instanceof BillingCatalogError ? error.code : "NO_ERROR";
  }

  return "NO_ERROR";
}

function rejectionError(run: () => unknown): BillingCatalogError {
  try {
    run();
  } catch (error) {
    if (error instanceof BillingCatalogError) {
      return error;
    }

    throw error;
  }

  throw new Error("expected the catalog to reject the price");
}

function captureError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }

  throw new Error("expected the call to throw");
}

// The price id is read once at import, so each configuration gets its own module instance; the
// env module is the boundary that carries it.
async function loadCatalog(configuredPriceId: string) {
  vi.resetModules();
  vi.doMock("@/shared/config/env.server", () => ({
    STRIPE_PRICE_PRO_MONTHLY_USD: configuredPriceId,
  }));

  const catalog = await import("./billing.catalog");
  vi.doUnmock("@/shared/config/env.server");

  return catalog;
}

describe("billing catalog", () => {
  it("exposes one PRO plan in USD billed monthly at the configured price", () => {
    const plan = proPlan();

    expect(plan.code).toBe(PRO_PLAN_CODE);
    expect(plan.currency).toBe("usd");
    expect(plan.interval).toBe("month");
    expect(plan.priceId).toMatch(/^price_/);
  });

  it("accepts the Price that matches the configured plan", () => {
    const plan = proPlan();

    const resolved = resolvePlanForPrice({
      currency: plan.currency,
      id: plan.priceId,
      interval: plan.interval,
    });

    expect(resolved).toEqual(plan);
  });

  it("rejects an unknown Price instead of falling back to a default", () => {
    const plan = proPlan();

    const code = rejectionCode(() =>
      resolvePlanForPrice({
        currency: plan.currency,
        id: "price_unknown",
        interval: plan.interval,
      }),
    );

    expect(code).toBe("UNKNOWN_PRICE");
  });

  it("rejects a non-monthly interval", () => {
    const plan = proPlan();

    const code = rejectionCode(() =>
      resolvePlanForPrice({ currency: plan.currency, id: plan.priceId, interval: "year" }),
    );

    expect(code).toBe("UNSUPPORTED_INTERVAL");
  });

  it("rejects a non-USD currency", () => {
    const plan = proPlan();

    const code = rejectionCode(() =>
      resolvePlanForPrice({ currency: "eur", id: plan.priceId, interval: plan.interval }),
    );

    expect(code).toBe("UNSUPPORTED_CURRENCY");
  });

  it("rejects a Price without a recurring interval", () => {
    const plan = proPlan();

    const code = rejectionCode(() =>
      resolvePlanForPrice({ currency: plan.currency, id: plan.priceId, interval: null }),
    );

    expect(code).toBe("UNSUPPORTED_INTERVAL");
  });

  it("throws a named error that carries the price id it did not recognize", () => {
    const error = rejectionError(() =>
      resolvePlanForPrice({
        currency: "usd",
        id: "price_from_another_account",
        interval: "month",
      }),
    );

    expect(error.name).toBe("BillingCatalogError");
    expect(error.message).toContain("price_from_another_account");
  });

  it("names the rejected currency in the error", () => {
    const plan = proPlan();

    const error = rejectionError(() =>
      resolvePlanForPrice({ currency: "eur", id: plan.priceId, interval: plan.interval }),
    );

    expect(error.code).toBe("UNSUPPORTED_CURRENCY");
    expect(error.message).toContain("eur");
  });

  it("names the rejected interval in the error", () => {
    const plan = proPlan();

    const error = rejectionError(() =>
      resolvePlanForPrice({ currency: plan.currency, id: plan.priceId, interval: "year" }),
    );

    expect(error.code).toBe("UNSUPPORTED_INTERVAL");
    expect(error.message).toContain("year");
  });

  it("rejects a Price without a currency instead of crashing on it", () => {
    const plan = proPlan();

    const error = rejectionError(() =>
      resolvePlanForPrice({
        currency: null as unknown as string,
        id: plan.priceId,
        interval: plan.interval,
      }),
    );

    expect(error.code).toBe("UNSUPPORTED_CURRENCY");
    expect(error.message).toBe("Malformed price: no currency");
  });
});

describe("planEntitlements", () => {
  it("keeps HOBBY on the free allowances", () => {
    expect(planEntitlements("HOBBY")).toEqual({
      aiTokensPerMonth: 1_000_000,
      analysesPerMonth: 20,
      autoResync: false,
      historyDays: 7,
      privateReposAllowed: false,
      prReviews: false,
      reposLimit: null,
    });
  });

  it("gives PRO the paid allowances", () => {
    expect(planEntitlements("PRO")).toEqual({
      aiTokensPerMonth: 20_000_000,
      analysesPerMonth: 500,
      autoResync: true,
      historyDays: 90,
      privateReposAllowed: true,
      prReviews: true,
      reposLimit: null,
    });
  });

  it("gives TEAM the same flags as PRO without per-seat allowances", () => {
    expect(planEntitlements("TEAM")).toEqual({
      aiTokensPerMonth: null,
      analysesPerMonth: null,
      autoResync: true,
      historyDays: null,
      privateReposAllowed: true,
      prReviews: true,
      reposLimit: null,
    });
  });
});

describe("configured price id", () => {
  it("trims the configured price before it becomes the plan price", async () => {
    const { proPlan: loadProPlan } = await loadCatalog("  price_live_pro_monthly\n");

    expect(loadProPlan().priceId).toBe("price_live_pro_monthly");
  });

  it("refuses to build a plan when the price is not configured", async () => {
    const { BillingCatalogError: CatalogError, proPlan: loadProPlan } = await loadCatalog("");

    const thrown = captureError(() => loadProPlan());

    expect(thrown).toBeInstanceOf(CatalogError);
    expect(thrown).toMatchObject({
      code: "UNKNOWN_PRICE",
      message: "STRIPE_PRICE_PRO_MONTHLY_USD is not configured",
      name: "BillingCatalogError",
    });
  });

  it("treats a whitespace-only price as not configured", async () => {
    const { BillingCatalogError: CatalogError, proPlan: loadProPlan } = await loadCatalog(" \n ");

    const thrown = captureError(() => loadProPlan());

    expect(thrown).toBeInstanceOf(CatalogError);
    expect(thrown).toMatchObject({ code: "UNKNOWN_PRICE" });
  });
});
