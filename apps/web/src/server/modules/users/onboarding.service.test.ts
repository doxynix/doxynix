import { Status } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

import { onboardingService } from "./onboarding.service";

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a71";
const ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a72";

const { publish, trackServerEvent } = vi.hoisted(() => ({
  publish: vi.fn(),
  trackServerEvent: vi.fn(),
}));

vi.mock("@/server/core/realtime", () => ({
  realtimeService: {
    user: () => ({ publish }),
  },
}));

vi.mock("@/server/core/posthog-events", () => ({
  trackServerEvent,
}));

function makeDb(overrides: { user?: Record<string, unknown> }): DbClient {
  return {
    user: {
      findUnique: vi.fn().mockResolvedValue({
        onboardingCompletedAt: null,
        onboardingIntent: "ARCHITECTURE",
      }),
      update: vi.fn().mockResolvedValue({}),
      ...overrides.user,
    },
  } as unknown as DbClient;
}

describe("onboardingService.completeOnboarding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("writes onboardingCompletedAt on first completion and tracks the event", async () => {
    const db = makeDb({});

    await expect(onboardingService.completeOnboarding(db, USER_ID, false)).resolves.toStrictEqual({
      success: true,
    });

    expect(db.user.findUnique).toHaveBeenCalledWith({
      select: { onboardingCompletedAt: true, onboardingIntent: true },
      where: { id: USER_ID },
    });
    expect(db.user.update).toHaveBeenCalledWith({
      data: { onboardingCompletedAt: expect.any(Date) },
      where: { id: USER_ID },
    });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(trackServerEvent).toHaveBeenCalledWith(
      "onboarding_completed",
      { intent: "ARCHITECTURE" },
      USER_ID,
    );
  });

  it("tracks skipped instead of completed", async () => {
    const db = makeDb({});

    await onboardingService.completeOnboarding(db, USER_ID, true);

    expect(trackServerEvent).toHaveBeenCalledWith(
      "onboarding_skipped",
      { intent: "ARCHITECTURE" },
      USER_ID,
    );
  });

  it("is idempotent once completedAt is set", async () => {
    const db = makeDb({
      user: {
        findUnique: vi.fn().mockResolvedValue({
          onboardingCompletedAt: new Date("2026-10-25T10:00:00Z"),
          onboardingIntent: "ARCHITECTURE",
        }),
      },
    });

    await expect(onboardingService.completeOnboarding(db, USER_ID, false)).resolves.toStrictEqual({
      success: true,
    });
    expect(db.user.update).not.toHaveBeenCalled();
    expect(trackServerEvent).not.toHaveBeenCalled();
  });

  it("answers NOT_FOUND when the user row is gone", async () => {
    const db = makeDb({ user: { findUnique: vi.fn().mockResolvedValue(null) } });

    await expect(onboardingService.completeOnboarding(db, USER_ID, false)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "User not found",
    });
    expect(db.user.update).not.toHaveBeenCalled();
  });
});

describe("onboardingService.getOnboardingState", () => {
  function queryDb(rows: unknown[]) {
    return {
      db: { $queryRawTyped: vi.fn().mockResolvedValue(rows) } as unknown as DbClient,
    };
  }

  function row(overrides: Record<string, unknown> = {}) {
    return {
      activatedAt: new Date("2026-01-01T00:00:00Z"),
      checklistDismissedAt: null,
      completedAt: null,
      firstRepo: { id: REPO_ID, name: "repo", owner: "acme" },
      hasCompletedAnalysis: true,
      hasGithubAccount: true,
      hasGithubInstallation: true,
      intent: "RISKS",
      latestAnalysis: { id: ANALYSIS_ID, progress: 50, status: Status.DONE },
      repoCount: 3,
      ...overrides,
    };
  }

  it("maps the row, coerces the flags and derives the repo step", async () => {
    const { db } = queryDb([row()]);

    await expect(onboardingService.getOnboardingState(db, USER_ID)).resolves.toStrictEqual({
      activatedAt: new Date("2026-01-01T00:00:00Z"),
      checklistDismissedAt: null,
      completedAt: null,
      firstRepo: { id: REPO_ID, name: "repo", owner: "acme" },
      hasCompletedAnalysis: true,
      hasGithubAccount: true,
      hasGithubInstallation: true,
      intent: "RISKS",
      latestAnalysis: { id: ANALYSIS_ID, progress: 50, status: Status.DONE },
      repoCount: 3,
      step: "repo",
    });
  });

  it("answers NOT_FOUND when the user disappeared between requests", async () => {
    const { db } = queryDb([]);

    await expect(onboardingService.getOnboardingState(db, USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "User not found",
    });
  });

  it("treats non-boolean flags as false and a null repo count as zero", async () => {
    const { db } = queryDb([
      row({
        hasCompletedAnalysis: 1,
        hasGithubAccount: 0,
        hasGithubInstallation: 1,
        repoCount: null,
      }),
    ]);

    const state = await onboardingService.getOnboardingState(db, USER_ID);

    expect(state).toMatchObject({
      hasCompletedAnalysis: false,
      hasGithubAccount: false,
      hasGithubInstallation: false,
      repoCount: 0,
      step: "github",
    });
  });

  it("asks for a GitHub account first when no intent was chosen", async () => {
    const { db } = queryDb([row({ hasGithubInstallation: false, intent: null })]);

    const state = await onboardingService.getOnboardingState(db, USER_ID);

    expect(state.step).toBe("welcome");
  });

  it("asks for a GitHub installation when the intent is set but the app is missing", async () => {
    const { db } = queryDb([row({ hasGithubInstallation: false })]);

    const state = await onboardingService.getOnboardingState(db, USER_ID);

    expect(state.step).toBe("github");
  });
});

describe("onboardingService.saveOnboardingIdentity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("writes name and intent and publishes a user update", async () => {
    const db = makeDb({});

    await expect(
      onboardingService.saveOnboardingIdentity(db, USER_ID, {
        intent: "RISKS",
        name: "Karen",
      }),
    ).resolves.toStrictEqual({ success: true });

    expect(db.user.update).toHaveBeenCalledWith({
      data: { name: "Karen", onboardingIntent: "RISKS" },
      where: { id: USER_ID },
    });
    expect(publish).toHaveBeenCalledTimes(1);
  });
});

describe("onboardingService.setOnboardingChecklistCollapsed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sets a timestamp when collapsing", async () => {
    const db = makeDb({});

    await expect(
      onboardingService.setOnboardingChecklistCollapsed(db, USER_ID, true),
    ).resolves.toStrictEqual({ success: true });

    expect(db.user.update).toHaveBeenCalledWith({
      data: { onboardingChecklistDismissedAt: expect.any(Date) },
      where: { id: USER_ID },
    });
  });

  it("clears the timestamp when expanding", async () => {
    const db = makeDb({});

    await expect(
      onboardingService.setOnboardingChecklistCollapsed(db, USER_ID, false),
    ).resolves.toStrictEqual({ success: true });

    expect(db.user.update).toHaveBeenCalledWith({
      data: { onboardingChecklistDismissedAt: null },
      where: { id: USER_ID },
    });
  });
});
