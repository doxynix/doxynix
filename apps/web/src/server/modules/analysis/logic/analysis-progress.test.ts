import { Status } from "@doxynix/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const publish = vi.fn().mockResolvedValue(true);

  return {
    currentTaskMetadata: vi.fn(),
    publish,
    realtimeUser: vi.fn(),
    taskLogger: {
      info: vi.fn(),
      log: vi.fn(),
      setProgress: vi.fn(),
      setStatusMessage: vi.fn(),
    },
    trackServerEvent: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  };
});

vi.mock("@/server/core/db", () => ({
  prisma: { analysis: { update: mocks.update }, user: { updateMany: mocks.updateMany } },
}));
vi.mock("@/server/core/posthog-events", () => ({ trackServerEvent: mocks.trackServerEvent }));
vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: mocks.realtimeUser },
}));
vi.mock("@/server/utils/task-logger", () => ({
  currentTaskMetadata: mocks.currentTaskMetadata,
  taskLogger: mocks.taskLogger,
}));

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import { analysisProgress } from "./analysis-progress";

const ANALYSIS_ID = "analysis-1";
const OWNER_USER_ID = "user-owner";
const NOW = new Date("2026-03-04T05:06:07.000Z");

describe("analysisProgress.finalize", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.realtimeUser.mockImplementation(() => ({ publish: mocks.publish }));
    mocks.update.mockResolvedValue({ repo: { createdByUserId: OWNER_USER_ID } });
    mocks.updateMany.mockResolvedValue({ count: 0 });
    mocks.currentTaskMetadata.mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("persists a terminal DONE record with the collected task logs", async () => {
    mocks.currentTaskMetadata.mockReturnValue({
      task_logs: ["success:::10:00:00:::Sentinel done", "info:::10:00:01:::Mapper done"],
    });

    await analysisProgress.finalize(ANALYSIS_ID);

    expect(mocks.update).toHaveBeenCalledWith({
      data: {
        logs: "success:::10:00:00:::Sentinel done\ninfo:::10:00:01:::Mapper done",
        message: "Completed successfully",
        progress: 100,
        status: Status.DONE,
      },
      select: { repo: { select: { createdByUserId: true } } },
      where: { id: ANALYSIS_ID },
    });
    expect(mocks.taskLogger.log).toHaveBeenCalledWith(
      `Analysis finalized with status: ${Status.DONE}`,
      "success",
    );
  });

  it("writes empty logs when trigger metadata carries no task log array", async () => {
    mocks.currentTaskMetadata.mockReturnValue({ task_logs: "not-an-array" });

    await analysisProgress.finalize(ANALYSIS_ID);

    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ logs: "" }) }),
    );
  });

  it("defaults a FAILED finalize to the failure message and skips activation", async () => {
    await analysisProgress.finalize(ANALYSIS_ID, Status.FAILED);

    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          message: "Analysis failed",
          progress: 100,
          status: Status.FAILED,
        }),
      }),
    );
    expect(mocks.taskLogger.log).toHaveBeenCalledWith(
      `Analysis finalized with status: ${Status.FAILED}`,
      "error",
    );
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.trackServerEvent).not.toHaveBeenCalled();
    expect(mocks.publish).toHaveBeenCalledTimes(1);
  });

  it("keeps an explicit failure message", async () => {
    await analysisProgress.finalize(ANALYSIS_ID, Status.FAILED, "Sentinel rejected the input");

    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ message: "Sentinel rejected the input" }),
      }),
    );
  });

  it("activates a first-time owner and announces it in the workspace channel", async () => {
    vi.useFakeTimers({ now: NOW });
    mocks.updateMany.mockResolvedValue({ count: 1 });

    await analysisProgress.finalize(ANALYSIS_ID);

    expect(mocks.updateMany).toHaveBeenCalledWith({
      data: { activatedAt: NOW },
      where: { activatedAt: null, id: OWNER_USER_ID },
    });
    expect(mocks.realtimeUser).toHaveBeenCalledWith(OWNER_USER_ID);
    expect(mocks.publish).toHaveBeenCalledWith(REALTIME_CONFIG.events.user.userUpdated, {});
    expect(mocks.trackServerEvent).toHaveBeenCalledWith(
      "onboarding_activated",
      { analysis_id: ANALYSIS_ID },
      OWNER_USER_ID,
    );
  });

  it("does not re-announce activation when the owner was already activated", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });

    await analysisProgress.finalize(ANALYSIS_ID);

    expect(mocks.publish).not.toHaveBeenCalledWith(REALTIME_CONFIG.events.user.userUpdated, {});
    expect(mocks.trackServerEvent).not.toHaveBeenCalled();
  });

  it("always publishes the terminal progress to the owning user", async () => {
    await analysisProgress.finalize(ANALYSIS_ID, Status.DONE, "All stages complete");

    expect(mocks.realtimeUser).toHaveBeenCalledWith(OWNER_USER_ID);
    expect(mocks.publish).toHaveBeenCalledWith(REALTIME_CONFIG.events.user.analysisProgress, {
      analysisId: ANALYSIS_ID,
      message: "All stages complete",
      progress: 100,
      status: Status.DONE,
    });
  });
});

describe("analysisProgress.milestone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.realtimeUser.mockImplementation(() => ({ publish: mocks.publish }));
  });

  it("publishes an in-flight PENDING milestone with its percent", async () => {
    await analysisProgress.milestone({
      analysisId: ANALYSIS_ID,
      msg: "Mapping repository",
      percent: 42,
      userId: OWNER_USER_ID,
    });

    expect(mocks.taskLogger.info).toHaveBeenCalledWith("STAGE: Mapping repository (42%)");
    expect(mocks.taskLogger.setStatusMessage).toHaveBeenCalledWith("Mapping repository");
    expect(mocks.taskLogger.setProgress).toHaveBeenCalledWith(42);
    expect(mocks.publish).toHaveBeenCalledWith(REALTIME_CONFIG.events.user.analysisProgress, {
      analysisId: ANALYSIS_ID,
      message: "Mapping repository",
      progress: 42,
      status: Status.PENDING,
    });
  });
});
