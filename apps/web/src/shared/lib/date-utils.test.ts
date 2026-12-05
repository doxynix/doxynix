import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LOCALES, type Locale } from "@/shared/config/locales";
import { formatFullDate, formatRelativeTime, formatShortDate } from "@/shared/lib/date-utils";

const RELATIVE_YESTERDAY: Record<Locale, string> = {
  de: "gestern",
  en: "yesterday",
  es: "ayer",
  fr: "hier",
  it: "ieri",
  ja: "昨日",
  ko: "어제",
  pl: "wczoraj",
  "pt-BR": "ontem",
  ru: "вчера",
  tr: "dün",
  "zh-CN": "昨天",
};

const RELATIVE_LAST_MONTH: Record<Locale, string> = {
  de: "letzten Monat",
  en: "last month",
  es: "el mes pasado",
  fr: "le mois dernier",
  it: "mese scorso",
  ja: "先月",
  ko: "지난달",
  pl: "w zeszłym miesiącu",
  "pt-BR": "mês passado",
  ru: "в прошлом месяце",
  tr: "geçen ay",
  "zh-CN": "上个月",
};

const FULL_DATE_PART: Record<Locale, string> = {
  de: "2. Januar 2026",
  en: "January 2, 2026",
  es: "2 de enero de 2026",
  fr: "2 janvier 2026",
  it: "2 gennaio 2026",
  ja: "2026年1月2日",
  ko: "2026년 1월 2일",
  pl: "2 stycznia 2026",
  "pt-BR": "2 de janeiro de 2026",
  ru: "2 января 2026",
  tr: "2 Ocak 2026",
  "zh-CN": "2026年1月2日",
};

describe("formatRelativeTime", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-27T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the default value for null and invalid dates", () => {
    const defaultValue = "N/A";
    expect(formatRelativeTime(null, "en", defaultValue)).toBe(defaultValue);
    expect(formatRelativeTime("not-a-date", "en", defaultValue)).toBe(defaultValue);
  });

  it("uses the dash default when the caller does not supply one", () => {
    expect(formatRelativeTime(null, "en")).toBe("—");
    expect(formatRelativeTime("not-a-date", "en")).toBe("—");
  });

  it("formats future dates with the in- prefix", () => {
    expect(formatRelativeTime(new Date("2026-03-01T12:00:00.000Z"), "en")).toBe("in 2 days");
  });

  it("formats years, days and hours", () => {
    expect(formatRelativeTime(new Date("2024-02-27T12:00:00.000Z"), "en")).toBe("2 years ago");
    expect(formatRelativeTime(new Date("2026-02-06T12:00:00.000Z"), "en")).toBe("21 days ago");
    expect(formatRelativeTime(new Date("2026-02-27T07:00:00.000Z"), "en")).toBe("5 hours ago");
  });

  it("formats a date that is now as a minute", () => {
    expect(formatRelativeTime(new Date("2026-02-27T12:00:00.000Z"), "en")).toBe("1 minute ago");
  });

  it("formats months", () => {
    expect(formatRelativeTime(new Date("2025-12-27T12:00:00.000Z"), "en")).toBe("2 months ago");
  });

  it("formats minutes when there are no hours", () => {
    expect(formatRelativeTime(new Date("2026-02-27T11:30:00.000Z"), "en")).toBe("30 minutes ago");
  });

  it.each(LOCALES)("formats yesterday for %s", (locale) => {
    const yesterday = new Date("2026-02-26T12:00:00.000Z");
    expect(formatRelativeTime(yesterday, locale)).toBe(RELATIVE_YESTERDAY[locale]);
  });

  it.each(LOCALES)("formats one month ago for %s", (locale) => {
    const lastMonth = new Date("2026-01-27T12:00:00.000Z");
    expect(formatRelativeTime(lastMonth, locale)).toBe(RELATIVE_LAST_MONTH[locale]);
  });
});

describe("formatFullDate", () => {
  it.each(LOCALES)("formats the date for %s", (locale) => {
    expect(formatFullDate("2026-01-02T03:04:00.000Z", locale)).toContain(FULL_DATE_PART[locale]);
  });

  it("returns dash fallback for invalid dates", () => {
    expect(formatFullDate("invalid-date", "en")).toBe("—");
  });

  it("formats the time on a 24-hour clock", () => {
    expect(formatFullDate("2026-01-02T03:04:00.000Z", "en")).not.toMatch(/\b(?:AM|PM)\b/u);
  });
});

describe("formatShortDate", () => {
  it("includes the day, the month and the year", () => {
    const formatted = formatShortDate("2026-01-02T03:04:00.000Z", "en");

    expect(formatted).toBe("Jan 2, 2026");
  });

  it("uses the locale's month name", () => {
    expect(formatShortDate("2026-01-02T12:00:00.000Z", "ru")).toContain("янв");
    expect(formatShortDate("2026-01-02T12:00:00.000Z", "de")).toContain("Jan");
  });

  it("accepts a Date and returns dash fallback for invalid input", () => {
    expect(formatShortDate(new Date("2026-03-04T12:00:00.000Z"), "en")).toContain("2026");
    expect(formatShortDate("invalid-date", "en")).toBe("—");
  });
});
