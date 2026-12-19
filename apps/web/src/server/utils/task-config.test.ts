import { describe, expect, it } from "vitest";

import { TASK_CONFIGS, writersQueue } from "./task-config";

describe("TASK_CONFIGS", () => {
  it("declares config for exactly the known task ids", () => {
    expect(Object.keys(TASK_CONFIGS).sort()).toEqual([
      "agentGithubReply",
      "analyzePr",
      "analyzeRepo",
      "analyzeSingleFile",
      "dailyDatabaseMaintenance",
      "documentSingleFile",
      "generateFix",
      "historyRetention",
      "processStripeEvent",
      "reconcileStripe",
      "sweepStripeEvents",
      "writers",
    ]);
  });

  it("configures agentGithubReply as a short single-attempt small task", () => {
    expect(TASK_CONFIGS.agentGithubReply.machine.preset).toBe("small-2x");
    expect(TASK_CONFIGS.agentGithubReply.maxDuration).toBe(600);
    expect(TASK_CONFIGS.agentGithubReply.retry.maxAttempts).toBe(1);
  });

  it("configures analyzePr with two attempts and a medium out-of-memory fallback", () => {
    expect(TASK_CONFIGS.analyzePr.machine.preset).toBe("small-2x");
    expect(TASK_CONFIGS.analyzePr.maxDuration).toBe(300);
    expect(TASK_CONFIGS.analyzePr.retry.maxAttempts).toBe(2);
    expect(TASK_CONFIGS.analyzePr.retry.factor).toBe(2);
    expect(TASK_CONFIGS.analyzePr.retry.minTimeoutInMs).toBe(2000);
    expect(TASK_CONFIGS.analyzePr.retry.maxTimeoutInMs).toBe(15_000);
    expect(TASK_CONFIGS.analyzePr.retry.outOfMemory.machine).toBe("medium-1x");
    expect(TASK_CONFIGS.analyzePr.concurrency.perKey).toBe(1);
  });

  it("configures analyzeRepo as a long two-attempt task with randomized backoff", () => {
    expect(TASK_CONFIGS.analyzeRepo.machine.preset).toBe("medium-1x");
    expect(TASK_CONFIGS.analyzeRepo.maxDuration).toBe(3600);
    expect(TASK_CONFIGS.analyzeRepo.retry.maxAttempts).toBe(2);
    expect(TASK_CONFIGS.analyzeRepo.retry.factor).toBe(2);
    expect(TASK_CONFIGS.analyzeRepo.retry.minTimeoutInMs).toBe(5000);
    expect(TASK_CONFIGS.analyzeRepo.retry.maxTimeoutInMs).toBe(60_000);
    expect(TASK_CONFIGS.analyzeRepo.retry.randomize).toBe(true);
    expect(TASK_CONFIGS.analyzeRepo.retry.outOfMemory.machine).toBe("large-1x");
  });

  it("configures analyzeSingleFile as a short single-attempt small task", () => {
    expect(TASK_CONFIGS.analyzeSingleFile.machine.preset).toBe("small-2x");
    expect(TASK_CONFIGS.analyzeSingleFile.maxDuration).toBe(300);
    expect(TASK_CONFIGS.analyzeSingleFile.retry.maxAttempts).toBe(1);
  });

  it("configures dailyDatabaseMaintenance on micro with three attempts and a small fallback", () => {
    expect(TASK_CONFIGS.dailyDatabaseMaintenance.machine.preset).toBe("micro");
    expect(TASK_CONFIGS.dailyDatabaseMaintenance.maxDuration).toBe(300);
    expect(TASK_CONFIGS.dailyDatabaseMaintenance.retry.maxAttempts).toBe(3);
    expect(TASK_CONFIGS.dailyDatabaseMaintenance.retry.factor).toBe(2);
    expect(TASK_CONFIGS.dailyDatabaseMaintenance.retry.minTimeoutInMs).toBe(10_000);
    expect(TASK_CONFIGS.dailyDatabaseMaintenance.retry.outOfMemory.machine).toBe("small-1x");
  });

  it("configures documentSingleFile as a short single-attempt small task", () => {
    expect(TASK_CONFIGS.documentSingleFile.machine.preset).toBe("small-2x");
    expect(TASK_CONFIGS.documentSingleFile.maxDuration).toBe(300);
    expect(TASK_CONFIGS.documentSingleFile.retry.maxAttempts).toBe(1);
  });

  it("configures generateFix with a fifteen minute single-attempt budget", () => {
    expect(TASK_CONFIGS.generateFix.machine.preset).toBe("small-2x");
    expect(TASK_CONFIGS.generateFix.maxDuration).toBe(900);
    expect(TASK_CONFIGS.generateFix.retry.maxAttempts).toBe(1);
  });

  it("configures historyRetention on micro with three attempts and a long initial backoff", () => {
    expect(TASK_CONFIGS.historyRetention.machine.preset).toBe("micro");
    expect(TASK_CONFIGS.historyRetention.maxDuration).toBe(900);
    expect(TASK_CONFIGS.historyRetention.retry.maxAttempts).toBe(3);
    expect(TASK_CONFIGS.historyRetention.retry.factor).toBe(2);
    expect(TASK_CONFIGS.historyRetention.retry.minTimeoutInMs).toBe(30_000);
  });

  it("serializes processStripeEvent per owner and retries it eight times", () => {
    expect(TASK_CONFIGS.processStripeEvent.machine.preset).toBe("micro");
    expect(TASK_CONFIGS.processStripeEvent.maxDuration).toBe(300);
    expect(TASK_CONFIGS.processStripeEvent.retry.maxAttempts).toBe(8);
    expect(TASK_CONFIGS.processStripeEvent.retry.factor).toBe(2);
    expect(TASK_CONFIGS.processStripeEvent.retry.minTimeoutInMs).toBe(1000);
    expect(TASK_CONFIGS.processStripeEvent.retry.maxTimeoutInMs).toBe(60_000);
    expect(TASK_CONFIGS.processStripeEvent.retry.randomize).toBe(true);
    expect(TASK_CONFIGS.processStripeEvent.concurrency.perKey).toBe(1);
    expect(TASK_CONFIGS.processStripeEvent.concurrency.total).toBe(10);
  });

  it("configures reconcileStripe as a fifteen minute two-attempt task", () => {
    expect(TASK_CONFIGS.reconcileStripe.machine.preset).toBe("small-1x");
    expect(TASK_CONFIGS.reconcileStripe.maxDuration).toBe(900);
    expect(TASK_CONFIGS.reconcileStripe.retry.maxAttempts).toBe(2);
    expect(TASK_CONFIGS.reconcileStripe.retry.factor).toBe(2);
    expect(TASK_CONFIGS.reconcileStripe.retry.minTimeoutInMs).toBe(5000);
    expect(TASK_CONFIGS.reconcileStripe.retry.maxTimeoutInMs).toBe(60_000);
  });

  it("configures sweepStripeEvents on micro with two attempts", () => {
    expect(TASK_CONFIGS.sweepStripeEvents.machine.preset).toBe("micro");
    expect(TASK_CONFIGS.sweepStripeEvents.maxDuration).toBe(300);
    expect(TASK_CONFIGS.sweepStripeEvents.retry.maxAttempts).toBe(2);
  });

  it("routes writers through the shared documentation queue with two slots", () => {
    expect(TASK_CONFIGS.writers.machine.preset).toBe("small-2x");
    expect(TASK_CONFIGS.writers.maxDuration).toBe(900);
    expect(TASK_CONFIGS.writers.retry.maxAttempts).toBe(1);
    expect(TASK_CONFIGS.writers.concurrency.total).toBe(2);
    expect(TASK_CONFIGS.writers.queue).toBe(writersQueue);
    expect(writersQueue.name).toBe("ai-documentation-writers");
  });
});
