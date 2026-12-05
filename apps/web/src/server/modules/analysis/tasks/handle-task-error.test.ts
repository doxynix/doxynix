import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  channel: vi.fn(),
  cleanup: vi.fn(),
  logError: vi.fn(),
  publish: vi.fn(),
  updateAnalysis: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { debug: vi.fn(), error: mocks.logError, info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/core/db", () => ({
  prisma: { analysis: { update: mocks.updateAnalysis } },
}));

vi.mock("@/server/core/realtime", () => ({
  realtimeService: { channel: mocks.channel },
}));

vi.mock("../logic/repo-file-scanner", () => ({ cleanup: mocks.cleanup }));

import { RealtimeUserPayloads } from "@/app/_components/realtime-payloads";

import { handleError } from "./handle-task-error";

const ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const CHANNEL = "analysis:user-1";
const TEMP_PATH = "/tmp/doxynix-clone-0195a1b2";

describe("handleError", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.updateAnalysis.mockResolvedValue(undefined);
    mocks.cleanup.mockResolvedValue(undefined);
    mocks.channel.mockReturnValue({ publish: mocks.publish });
    mocks.publish.mockResolvedValue(undefined);
  });

  it("marks the analysis FAILED, cleans the clone and tells the user why", async () => {
    const error = new Error("clone failed");

    await handleError(error, ANALYSIS_ID, CHANNEL, TEMP_PATH);

    expect(mocks.updateAnalysis).toHaveBeenCalledWith({
      data: {
        error: "clone failed",
        message: "Analysis failed",
        status: "FAILED",
      },
      where: { id: ANALYSIS_ID },
    });
    expect(mocks.cleanup).toHaveBeenCalledWith(TEMP_PATH);
    expect(mocks.channel).toHaveBeenCalledWith(CHANNEL);
    expect(mocks.publish).toHaveBeenCalledWith("analysis-progress", {
      analysisId: ANALYSIS_ID,
      message: "clone failed",
      progress: 100,
      status: "FAILED",
    });
    expect(
      RealtimeUserPayloads["analysis-progress"].safeParse(mocks.publish.mock.calls[0]?.[1]).success,
    ).toBe(true);
    expect(mocks.logError).toHaveBeenCalledWith(
      expect.objectContaining({
        analysisId: ANALYSIS_ID,
        error: { message: "clone failed", stack: error.stack },
        msg: "TASK_ERROR",
      }),
    );
  });

  it("reports a non-Error throw as an unknown failure without leaking its shape", async () => {
    // breaks when: the fallback message becomes `String(error)` and internal values reach the UI.
    await handleError("internal-token-value", ANALYSIS_ID, CHANNEL, TEMP_PATH);

    expect(mocks.updateAnalysis).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ error: "Unknown error" }) }),
    );
    expect(mocks.publish).toHaveBeenCalledWith(
      "analysis-progress",
      expect.objectContaining({ message: "Unknown error" }),
    );
    expect(JSON.stringify(mocks.updateAnalysis.mock.calls)).not.toContain("internal-token-value");
  });

  it("logs the raw non-Error value only to the server log", async () => {
    await handleError("internal-token-value", ANALYSIS_ID, CHANNEL, TEMP_PATH);

    expect(mocks.logError).toHaveBeenCalledWith(
      expect.objectContaining({ error: "internal-token-value" }),
    );
    expect(JSON.stringify(mocks.publish.mock.calls)).not.toContain("internal-token-value");
  });

  it("still fails the analysis when the clone cleanup throws", async () => {
    // breaks when: a permissions/EBUSY error from fs.rm leaves the row ANALYZING forever.
    const cleanupError = new Error("EBUSY: resource busy or locked");
    mocks.cleanup.mockRejectedValue(cleanupError);

    await expect(
      handleError(new Error("clone failed"), ANALYSIS_ID, CHANNEL, TEMP_PATH),
    ).resolves.toBeUndefined();

    expect(mocks.updateAnalysis).toHaveBeenCalledWith({
      data: { error: "clone failed", message: "Analysis failed", status: "FAILED" },
      where: { id: ANALYSIS_ID },
    });
    expect(mocks.publish).toHaveBeenCalledWith("analysis-progress", {
      analysisId: ANALYSIS_ID,
      message: "clone failed",
      progress: 100,
      status: "FAILED",
    });
    expect(
      RealtimeUserPayloads["analysis-progress"].safeParse(mocks.publish.mock.calls[0]?.[1]).success,
    ).toBe(true);
    expect(mocks.logError).toHaveBeenCalledWith(
      expect.objectContaining({
        analysisId: ANALYSIS_ID,
        error: { message: cleanupError.message, stack: cleanupError.stack },
        msg: "TASK_CLEANUP_ERROR",
      }),
    );
  });
});
