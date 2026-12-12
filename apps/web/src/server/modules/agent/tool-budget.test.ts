import { describe, expect, it } from "vitest";

import { MAX_SEARCH_CALLS, MAX_TOOL_CALLS, TOOL_BUDGET_EXCEEDED, ToolBudget } from "./tool-budget";

const consumeMany = (budget: ToolBudget, name: string, times: number) =>
  Array.from({ length: times }, () => budget.tryConsume(name));

describe("ToolBudget", () => {
  // breaks when: the counter increments after an await, so parallel calls all see the same total.
  it("allows exactly five calls in total and denies the sixth", () => {
    const budget = new ToolBudget();

    expect(consumeMany(budget, "getStagedFiles", MAX_TOOL_CALLS).every((d) => d.allowed)).toBe(
      true,
    );
    expect(budget.tryConsume("getStagedFiles")).toEqual({
      allowed: false,
      reason: TOOL_BUDGET_EXCEEDED,
    });
    expect(budget.hasExhausted()).toBe(true);
  });

  it("caps searches at three even while calls remain in the total budget", () => {
    const budget = new ToolBudget();

    expect(consumeMany(budget, "searchWorkspace", MAX_SEARCH_CALLS).every((d) => d.allowed)).toBe(
      true,
    );
    expect(budget.tryConsume("searchWorkspace")).toEqual({
      allowed: false,
      reason: TOOL_BUDGET_EXCEEDED,
    });
    expect(budget.hasExhausted()).toBe(false);
    expect(budget.tryConsume("getStagedFiles").allowed).toBe(true);
  });

  it("applies the same search cap to the GitHub profile's searchCode", () => {
    const budget = new ToolBudget();

    consumeMany(budget, "searchCode", MAX_SEARCH_CALLS);
    expect(budget.tryConsume("searchCode").allowed).toBe(false);
  });

  // breaks when: the decision is deferred, so a 25-way fan-out reserves budget after it spends it.
  it("admits only three of twenty-five synchronous search calls", () => {
    const budget = new ToolBudget();

    const decisions = consumeMany(budget, "searchWorkspace", 25);

    expect(decisions.filter((decision) => decision.allowed)).toHaveLength(MAX_SEARCH_CALLS);
  });

  it("admits only five of twenty-five non-search calls", () => {
    const budget = new ToolBudget();

    const decisions = consumeMany(budget, "getFileContent", 25);

    expect(decisions.filter((decision) => decision.allowed)).toHaveLength(MAX_TOOL_CALLS);
    expect(budget.hasExhausted()).toBe(true);
  });

  it("has not exhausted a run that never called a tool", () => {
    expect(new ToolBudget().hasExhausted()).toBe(false);
  });
});
