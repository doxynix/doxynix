import { describe, expect, it } from "vitest";

import { getFileActionSkipReason, isBusy, shouldShowAuditPanel } from "./repo-code-view";

describe("shouldShowAuditPanel", () => {
  it("opens while an audit is pending", () => {
    expect(
      shouldShowAuditPanel({ isAuditDismissed: false, isAuditLoaded: false, pending: "audit" }),
    ).toBe(true);
  });

  it("stays closed while a document is being generated", () => {
    expect(
      shouldShowAuditPanel({ isAuditDismissed: false, isAuditLoaded: false, pending: "document" }),
    ).toBe(false);
  });

  it("opens for an audit result of the current file", () => {
    expect(
      shouldShowAuditPanel({ isAuditDismissed: false, isAuditLoaded: true, pending: null }),
    ).toBe(true);
  });

  it("respects dismissal", () => {
    expect(
      shouldShowAuditPanel({ isAuditDismissed: true, isAuditLoaded: true, pending: null }),
    ).toBe(false);
  });
});

describe("isBusy", () => {
  it("is false only without a pending action", () => {
    expect(isBusy(null)).toBe(false);
    expect(isBusy("audit")).toBe(true);
    expect(isBusy("document")).toBe(true);
  });
});

describe("getFileActionSkipReason", () => {
  it("returns the server reason only when no job was queued", () => {
    expect(getFileActionSkipReason({ jobId: null, reason: "The file looks generated." })).toBe(
      "The file looks generated.",
    );
    expect(getFileActionSkipReason({ jobId: "job-1" })).toBeNull();
  });
});
