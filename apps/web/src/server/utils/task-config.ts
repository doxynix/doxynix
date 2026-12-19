import { queue, type task } from "@trigger.dev/sdk";

type TriggerTaskOptions = Parameters<typeof task>[0];

export type TaskInfraConfig = Omit<TriggerTaskOptions, "id" | "run">;

export const writersQueue = queue({
  name: "ai-documentation-writers",
});

export const TASK_CONFIGS = {
  agentGithubReply: {
    machine: { preset: "small-2x" },
    maxDuration: 60 * 10, // TIME: 10 minutes
    retry: {
      maxAttempts: 1,
    },
  },

  analyzePr: {
    // Same-analysis runs must not post concurrent reviews.
    concurrency: { perKey: 1 },
    machine: { preset: "small-2x" },
    maxDuration: 60 * 5, // TIME: 5 minutes
    retry: {
      factor: 2,
      maxAttempts: 2,
      maxTimeoutInMs: 15_000,
      minTimeoutInMs: 2000,
      outOfMemory: {
        machine: "medium-1x",
      },
    },
  },

  analyzeRepo: {
    machine: { preset: "medium-1x" },
    maxDuration: 60 * 60, // TIME: 60 minutes
    retry: {
      factor: 2,
      maxAttempts: 2,
      maxTimeoutInMs: 60_000,
      minTimeoutInMs: 5000,
      outOfMemory: {
        machine: "large-1x",
      },
      randomize: true,
    },
  },

  analyzeSingleFile: {
    machine: { preset: "small-2x" },
    maxDuration: 60 * 5, // TIME: 5 minutes
    retry: {
      maxAttempts: 1,
    },
  },

  dailyDatabaseMaintenance: {
    machine: { preset: "micro" },
    maxDuration: 60 * 5, // TIME: 5 minutes
    retry: {
      factor: 2,
      maxAttempts: 3,
      minTimeoutInMs: 10_000,
      outOfMemory: {
        machine: "small-1x",
      },
    },
  },

  documentSingleFile: {
    machine: { preset: "small-2x" },
    maxDuration: 60 * 5, // TIME: 5 minutes
    retry: {
      maxAttempts: 1,
    },
  },

  generateFix: {
    machine: { preset: "small-2x" },
    maxDuration: 60 * 15, // TIME: 15 minutes
    retry: {
      maxAttempts: 1,
    },
  },

  historyRetention: {
    machine: { preset: "micro" },
    maxDuration: 60 * 15, // TIME: 15 minutes
    retry: {
      factor: 2,
      maxAttempts: 3,
      minTimeoutInMs: 30_000,
    },
  },

  processStripeEvent: {
    // Billing events mutate the same subscription and entitlement rows; a single worker per
    // project keeps two events of one owner from projecting in parallel and losing a transition.
    concurrency: { perKey: 1, total: 10 },
    machine: { preset: "micro" },
    maxDuration: 60 * 5, // TIME: 5 minutes
    retry: {
      factor: 2,
      maxAttempts: 8,
      maxTimeoutInMs: 60_000,
      minTimeoutInMs: 1000,
      randomize: true,
    },
  },

  reconcileStripe: {
    machine: { preset: "small-1x" },
    maxDuration: 60 * 15, // TIME: 15 minutes
    retry: {
      factor: 2,
      maxAttempts: 2,
      maxTimeoutInMs: 60_000,
      minTimeoutInMs: 5000,
    },
  },

  sweepStripeEvents: {
    machine: { preset: "micro" },
    maxDuration: 60 * 5, // TIME: 5 minutes
    retry: {
      maxAttempts: 2,
    },
  },

  writers: {
    concurrency: { total: 2 },
    machine: { preset: "small-2x" },
    maxDuration: 60 * 15, // TIME: 15 minutes
    queue: writersQueue,
    retry: {
      maxAttempts: 1,
    },
  },
} satisfies Record<string, TaskInfraConfig>;
