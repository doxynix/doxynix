import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appLogger: {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
  metadata: {
    append: vi.fn(),
    current: vi.fn(),
    set: vi.fn(),
  },
}));

vi.mock("@trigger.dev/sdk", () => ({ metadata: mocks.metadata }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));

import { currentTaskMetadata, taskLogger } from "./task-logger";

describe("taskLogger", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Date.prototype, "toLocaleTimeString").mockReturnValue("12:34:56");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes an info line to the console and the run metadata in LEVEL:::TIME:::MSG form", () => {
    // breaks when: the serialized line or the metadata key changes, or the line stops reaching metadata.
    taskLogger.info("Cloning repository");

    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      msg: "[INFO] [12:34:56] Cloning repository",
    });
    expect(mocks.metadata.append).toHaveBeenCalledWith(
      "task_logs",
      "info:::12:34:56:::Cloning repository",
    );
  });

  it.each([
    ["warn", "WARN"],
    ["error", "ERROR"],
    ["success", "SUCCESS"],
  ])("tags a %s log with its level in both sinks", (level, upper) => {
    // breaks when: a level is normalized to info, or the uppercase console tag drifts from the wire tag.
    taskLogger.log("steady", level as "error" | "info" | "success" | "warn");

    expect(mocks.metadata.append).toHaveBeenCalledWith("task_logs", `${level}:::12:34:56:::steady`);
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      msg: `[${upper}] [12:34:56] steady`,
    });
  });

  it("exposes level shorthands that all delegate to the same wire format", () => {
    // breaks when: a shorthand bypasses log() and loses the metadata append.
    taskLogger.info("i");
    taskLogger.warn("w");
    taskLogger.error("e");
    taskLogger.success("s");

    expect(mocks.metadata.append.mock.calls.map(([, line]) => line)).toEqual([
      "info:::12:34:56:::i",
      "warn:::12:34:56:::w",
      "error:::12:34:56:::e",
      "success:::12:34:56:::s",
    ]);
  });

  it("appends every line in order instead of replacing the buffer", () => {
    // breaks when: a second log overwrites the first or the append is deduplicated.
    taskLogger.info("first");
    taskLogger.warn("second");

    expect(mocks.metadata.append.mock.calls).toEqual([
      ["task_logs", "info:::12:34:56:::first"],
      ["task_logs", "warn:::12:34:56:::second"],
    ]);
  });

  it("still logs when task metadata is unavailable", () => {
    // breaks when: a metadata failure escapes taskLogger and aborts the task.
    mocks.metadata.append.mockImplementationOnce(() => {
      throw new Error("no task context");
    });

    expect(() => taskLogger.info("outside a task")).not.toThrow();
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      msg: "[INFO] [12:34:56] outside a task",
    });
    expect(mocks.appLogger.debug).toHaveBeenCalledWith({
      error: expect.any(Error),
      msg: "Trigger metadata unavailable; skipping realtime update",
    });
  });

  it("sets progress on the run metadata", () => {
    // breaks when: the progress key or the raw percent changes.
    taskLogger.setProgress(42);

    expect(mocks.metadata.set).toHaveBeenCalledWith("progress", 42);
  });

  it("sets the status message on the run metadata", () => {
    // breaks when: the status message is written under the wrong metadata key.
    taskLogger.setStatusMessage("Mapping repository");

    expect(mocks.metadata.set).toHaveBeenCalledWith("status_message", "Mapping repository");
  });

  it("swallows a metadata failure from setProgress and setStatusMessage", () => {
    // breaks when: realtime progress updates become a fatal dependency of the task.
    mocks.metadata.set.mockImplementation(() => {
      throw new Error("no task context");
    });

    expect(() => taskLogger.setProgress(10)).not.toThrow();
    expect(() => taskLogger.setStatusMessage("Reading files")).not.toThrow();
    expect(mocks.appLogger.debug).toHaveBeenCalledTimes(2);
  });

  it("returns the current run metadata", () => {
    // breaks when: currentTaskMetadata stops reading through the Trigger.dev metadata store.
    mocks.metadata.current.mockReturnValue({ attempt: 2, runId: "run_1", taskId: "analyze" });

    expect(currentTaskMetadata()).toEqual({ attempt: 2, runId: "run_1", taskId: "analyze" });
  });

  it("returns undefined and logs when no run metadata is available", () => {
    // breaks when: reading metadata outside a task throws into the caller.
    mocks.metadata.current.mockImplementation(() => {
      throw new Error("no task context");
    });

    expect(currentTaskMetadata()).toBeUndefined();
    expect(mocks.appLogger.debug).toHaveBeenCalledWith({
      error: expect.any(Error),
      msg: "Trigger metadata unavailable; reading empty metadata",
    });
  });
});
