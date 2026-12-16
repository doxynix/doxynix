export const LLM_TEMPERATURE_STRATEGY = {
  classification: { description: "Strict extraction", reasoning: "low" as const },
  creative: { description: "Professional technical writing", reasoning: "medium" as const },
  default: { description: "Balanced standard", reasoning: "medium" as const },
  reasoning: { description: "Complex synthesis", reasoning: "high" as const },
} as const;

export const AI_POLICY_CONSTANTS = {
  CHARS_PER_TOKEN_RATIO: 3.5,

  // Per-file cap so a single file cannot consume the whole budget.
  FILE_TOKEN_LIMITS: {
    architect: 4000,
    writer_api: 6000,
    writer_architecture: 5000,
    writer_readme: 3500,
  },

  PR_ANALYSIS: {
    COMPLEXITY_RATIO_THRESHOLD: 2.0,
    DENSE_CHANGE_THRESHOLD: 300, // Lines
    MAX_CHANGES_PER_FILE: 1000,
    SEVERITY_THRESHOLDS: {
      CRITICAL: 9,
      HIGH: 7,
      MEDIUM: 4,
    },
  },

  TOKEN_BUDGETS: {
    architect: 210_000,
    pr_differential: 40_000,
    writer_api: 180_000,
    writer_architecture: 180_000,
    writer_readme: 150_000,
  },
} as const;

export type LLMTaskType = keyof typeof LLM_TEMPERATURE_STRATEGY;
