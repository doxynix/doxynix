import { describe, expect, it } from "vitest";

import { countToolCalls, hasExceededToolBudget, MAX_TOOL_CALLS } from "./tool-budget";

describe("hasExceededToolBudget", () => {
  // breaks when: the comparison drops the equality and only stops past the budget.
  it("allows calls up to the budget and stops above it", () => {
    expect(hasExceededToolBudget(MAX_TOOL_CALLS - 1)).toBe(false);
    expect(hasExceededToolBudget(MAX_TOOL_CALLS)).toBe(true);
    expect(hasExceededToolBudget(MAX_TOOL_CALLS + 1)).toBe(true);
  });

  it("treats a run with no tool calls as inside the budget", () => {
    expect(hasExceededToolBudget(0)).toBe(false);
  });
});

describe("countToolCalls", () => {
  it("returns zero for a run that has executed no steps", () => {
    expect(countToolCalls([])).toBe(0);
  });

  // breaks when: the reducer counts steps instead of calls, or reads only the last step.
  it("sums every step, including parallel calls within one step", () => {
    expect(countToolCalls([{ toolCalls: [{}, {}] }, { toolCalls: [] }, { toolCalls: [{}] }])).toBe(
      3,
    );
  });
});
