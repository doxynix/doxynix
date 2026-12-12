export const MAX_TOOL_CALLS = 5;

type StepToolCalls = { toolCalls: ReadonlyArray<unknown> };

export function countToolCalls(steps: ReadonlyArray<StepToolCalls>): number {
  return steps.reduce((total, step) => total + step.toolCalls.length, 0);
}

export function hasExceededToolBudget(toolCalls: number): boolean {
  return toolCalls >= MAX_TOOL_CALLS;
}
