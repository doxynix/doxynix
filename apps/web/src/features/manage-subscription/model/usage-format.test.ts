import { describe, expect, it } from "vitest";

import { formatCompactNumber, formatUsageDate } from "./usage-format";

describe("formatCompactNumber", () => {
  it("formats large counts compactly with one fraction digit", () => {
    expect(formatCompactNumber(1234, "en-US")).toBe("1.2K");
    expect(formatCompactNumber(2_500_000, "en-US")).toBe("2.5M");
    expect(formatCompactNumber(999, "en-US")).toBe("999");
  });

  it("formats zero and negative values", () => {
    expect(formatCompactNumber(0, "en-US")).toBe("0");
    expect(formatCompactNumber(-1200, "en-US")).toBe("-1.2K");
  });

  it("uses the requested locale", () => {
    expect(formatCompactNumber(1234, "de-DE")).toBe("1234");
  });
});

describe("formatUsageDate", () => {
  it("formats a date with a short month and numeric day", () => {
    expect(formatUsageDate(new Date("2026-03-15T12:00:00Z"), "en-US")).toBe("Mar 15");
  });

  it("formats a date in the requested locale", () => {
    expect(formatUsageDate(new Date("2026-03-15T12:00:00Z"), "de-DE")).toBe("15. März");
  });

  it("is stable across repeated calls", () => {
    const date = new Date("2026-01-02T12:00:00Z");

    expect(formatUsageDate(date, "en-US")).toBe(formatUsageDate(date, "en-US"));
  });
});
