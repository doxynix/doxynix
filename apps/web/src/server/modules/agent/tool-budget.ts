export const MAX_TOOL_CALLS = 5;

export const MAX_SEARCH_CALLS = 3;

export const TOOL_BUDGET_EXCEEDED =
  "Tool budget exceeded; stop and answer with the evidence you already have";

const SEARCH_TOOL_NAMES: ReadonlySet<string> = new Set(["searchCode", "searchWorkspace"]);

export type ToolBudgetDecision = { allowed: true } | { allowed: false; reason: string };

// One instance per chat request. `tryConsume` increments before any await, so parallel tool calls
// in the same assistant message cannot all read the same counter and pass.
export class ToolBudget {
  private total = 0;

  private searches = 0;

  tryConsume(name: string): ToolBudgetDecision {
    if (this.total >= MAX_TOOL_CALLS) {
      return { allowed: false, reason: TOOL_BUDGET_EXCEEDED };
    }

    if (SEARCH_TOOL_NAMES.has(name) && this.searches >= MAX_SEARCH_CALLS) {
      return { allowed: false, reason: TOOL_BUDGET_EXCEEDED };
    }

    this.total += 1;

    if (SEARCH_TOOL_NAMES.has(name)) {
      this.searches += 1;
    }

    return { allowed: true };
  }

  hasExhausted(): boolean {
    return this.total >= MAX_TOOL_CALLS;
  }
}
