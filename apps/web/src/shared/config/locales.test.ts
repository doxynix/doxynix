import { describe, expect, it } from "vitest";

import {
  DEFAULT_LOCALE,
  FLAGS,
  getOgLocale,
  isLocale,
  LOCALE_LABEL_KEYS,
  LOCALE_REGEX_STR,
  LOCALES,
} from "./locales";

describe("prototype-chain tags", () => {
  // breaks when: the lookup uses `in`, which walks the prototype chain and accepts Object members.
  it("does not accept an Object prototype member as a locale", () => {
    expect(isLocale("constructor")).toBe(false);
    expect(isLocale("toString")).toBe(false);
    expect(isLocale("__proto__")).toBe(false);
  });

  // breaks when: `getOgLocale` returns `undefined` for an object member instead of the default.
  it("falls back to the default OG locale for a prototype member", () => {
    expect(getOgLocale("constructor")).toBe(getOgLocale(DEFAULT_LOCALE));
  });
});

describe("LOCALES", () => {
  it("lists the twelve supported locales in config order", () => {
    expect(LOCALES).toStrictEqual([
      "de",
      "en",
      "es",
      "fr",
      "it",
      "ja",
      "ko",
      "pl",
      "pt-BR",
      "ru",
      "tr",
      "zh-CN",
    ]);
  });

  it("maps each locale to its flag and label key", () => {
    expect(FLAGS.en).toBe("/icons/flags/us.svg");
    expect(FLAGS["pt-BR"]).toBe("/icons/flags/br.svg");
    expect(LOCALE_LABEL_KEYS.ja).toBe("settings_language_ja");
    expect(LOCALE_LABEL_KEYS["pt-BR"]).toBe("settings_language_pt_br");
  });

  it("builds an alternation that matches every locale and nothing else", () => {
    const pattern = new RegExp(`^(?:${LOCALE_REGEX_STR})$`);

    expect(LOCALE_REGEX_STR).toBe("de|en|es|fr|it|ja|ko|pl|pt-BR|ru|tr|zh-CN");
    expect(LOCALES.filter((locale) => pattern.test(locale))).toStrictEqual(LOCALES);
    expect(pattern.test("xx")).toBe(false);
  });
});

describe("isLocale", () => {
  it("accepts configured locale tags", () => {
    expect(isLocale("en")).toBe(true);
    expect(isLocale("pt-BR")).toBe(true);
    expect(isLocale("zh-CN")).toBe(true);
  });

  it("rejects tags outside the table and wrong casing", () => {
    expect(isLocale("xx")).toBe(false);
    expect(isLocale("EN")).toBe(false);
    expect(isLocale("pt-br")).toBe(false);
    expect(isLocale("")).toBe(false);
  });
});

describe("getOgLocale", () => {
  it("returns the Open Graph locale of a supported tag", () => {
    expect(getOgLocale("en")).toBe("en_US");
    expect(getOgLocale("pt-BR")).toBe("pt_BR");
    expect(getOgLocale("ja")).toBe("ja_JP");
  });

  it("falls back to the default locale for an unknown tag", () => {
    expect(getOgLocale("xx")).toBe("en_US");
    expect(getOgLocale("pt-br")).toBe("en_US");
    expect(getOgLocale("")).toBe("en_US");
  });
});

describe("DEFAULT_LOCALE", () => {
  it("is a supported locale", () => {
    expect(DEFAULT_LOCALE).toBe("en");
    expect(isLocale(DEFAULT_LOCALE)).toBe(true);
  });
});
