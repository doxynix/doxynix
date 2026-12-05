import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMetadata, createNotFoundMetadata, createRepoMetadata } from "./metadata";

const { getLocaleMock, getTranslationsMock } = vi.hoisted(() => ({
  getLocaleMock: vi.fn(async () => "en"),
  getTranslationsMock: vi.fn(async (namespace: string) => {
    return (key: string, values?: Record<string, string>) => {
      let result = `${namespace}:${key}`;
      if (values && Object.keys(values).length > 0) {
        const paramsStr = Object.entries(values)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}=${v}`)
          .join(";");
        result += `[${paramsStr}]`;
      }
      return result;
    };
  }),
}));

vi.mock("next-intl/server", () => ({
  getLocale: getLocaleMock,
  getTranslations: getTranslationsMock,
}));

const LOCALISED_PATH_LANGUAGES = {
  de: "http://localhost:3000/de/docs/intro",
  en: "http://localhost:3000/docs/intro",
  es: "http://localhost:3000/es/docs/intro",
  fr: "http://localhost:3000/fr/docs/intro",
  it: "http://localhost:3000/it/docs/intro",
  ja: "http://localhost:3000/ja/docs/intro",
  ko: "http://localhost:3000/ko/docs/intro",
  pl: "http://localhost:3000/pl/docs/intro",
  "pt-BR": "http://localhost:3000/pt-BR/docs/intro",
  ru: "http://localhost:3000/ru/docs/intro",
  tr: "http://localhost:3000/tr/docs/intro",
  "x-default": "http://localhost:3000/docs/intro",
  "zh-CN": "http://localhost:3000/zh-CN/docs/intro",
};

describe("Metadata Factory Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("createMetadata (Static Pages)", () => {
    it("should generate full metadata with title, description, OpenGraph and Twitter", async () => {
      const generateMetadata = createMetadata("dashboard_title", "dashboard_desc");

      const result = await generateMetadata();

      expect(getTranslationsMock).toHaveBeenCalledWith("Metadata");
      // Strict equality: a page without a path must not carry an `alternates` key at all.
      expect(result).toStrictEqual({
        description: "Metadata:dashboard_desc",
        openGraph: {
          description: "Metadata:dashboard_desc",
          siteName: "Doxynix",
          title: "Metadata:dashboard_title",
          type: "website",
        },
        title: "Metadata:dashboard_title",
        twitter: {
          card: "summary_large_image",
          description: "Metadata:dashboard_desc",
          title: "Metadata:dashboard_title",
        },
      });
    });

    it("should handle optional description gracefully when only title is provided", async () => {
      const generateMetadata = createMetadata("landing_title");

      const result = await generateMetadata();

      expect(result).toEqual({
        description: undefined,
        openGraph: {
          description: undefined,
          siteName: "Doxynix",
          title: "Metadata:landing_title",
          type: "website",
        },
        title: "Metadata:landing_title",
        twitter: {
          card: "summary_large_image",
          description: undefined,
          title: "Metadata:landing_title",
        },
      });
    });
  });

  describe("createMetadata with a path (localised pages)", () => {
    it("emits canonical, every locale and x-default alternates for the default locale", async () => {
      getLocaleMock.mockResolvedValueOnce("en");

      const result = await createMetadata("docs_title", "docs_desc", "/docs/intro")();

      expect(result.alternates).toStrictEqual({
        canonical: "http://localhost:3000/docs/intro",
        languages: LOCALISED_PATH_LANGUAGES,
      });
      expect(result.openGraph).toStrictEqual({
        description: "Metadata:docs_desc",
        siteName: "Doxynix",
        title: "Metadata:docs_title",
        type: "website",
        url: "http://localhost:3000/docs/intro",
      });
    });

    it("keeps canonical on the active locale while x-default stays on the default locale", async () => {
      getLocaleMock.mockResolvedValueOnce("fr");

      const result = await createMetadata("docs_title", "docs_desc", "/docs/intro")();

      expect(getLocaleMock).toHaveBeenCalledTimes(1);
      expect(result.alternates).toEqual({
        canonical: "http://localhost:3000/fr/docs/intro",
        languages: LOCALISED_PATH_LANGUAGES,
      });
      expect(result.openGraph).toMatchObject({ url: "http://localhost:3000/fr/docs/intro" });
    });

    it("does not call getLocale when the page has no path", async () => {
      await createMetadata("docs_title")();

      expect(getLocaleMock).not.toHaveBeenCalled();
      expect(getTranslationsMock).toHaveBeenCalledWith("Metadata");
    });
  });

  describe("createNotFoundMetadata", () => {
    it("marks the page as noindex and nofollow while keeping the translated copy", async () => {
      const result = await createNotFoundMetadata()();

      expect(result.robots).toStrictEqual({ follow: false, index: false });
      expect(result.title).toBe("Metadata:not_found_title");
      expect(result.description).toBe("Metadata:not_found_desc");
      expect(result.openGraph).toMatchObject({ siteName: "Doxynix" });
    });
  });

  describe("createRepoMetadata (Dynamic Repository Pages)", () => {
    it("should default to 'overview' view when no argument is passed", async () => {
      const generateMetadata = createRepoMetadata();

      const result = await generateMetadata({
        params: Promise.resolve({
          name: "web",
          owner: "doxynix",
        }),
      });

      expect(getTranslationsMock).toHaveBeenCalledWith("Metadata");
      expect(result.title).toBe(
        "Metadata:repo_overview_title[name=web;number=;owner=doxynix;slug=doxynix/web]",
      );
      expect(result.description).toBe(
        "Metadata:repo_overview_desc[name=web;number=;owner=doxynix;slug=doxynix/web]",
      );
      expect(result.openGraph).toMatchObject({ siteName: "Doxynix" });
      expect(result.twitter).toMatchObject({ card: "summary_large_image" });
    });

    it.each([
      ["map", "repo_map_title", "repo_map_desc"],
      ["docs", "repo_docs_title", "repo_docs_desc"],
      ["code", "repo_code_title", "repo_code_desc"],
      ["pulls", "repo_pulls_title", "repo_pulls_desc"],
      ["settings", "repo_settings_title", "repo_settings_desc"],
      ["analyze", "repo_analyze_title", "repo_analyze_desc"],
    ] as const)(
      "should correctly resolve metadata for '%s' view",
      async (view, expectedTitleKey, expectedDescKey) => {
        const generateMetadata = createRepoMetadata(view);

        const result = await generateMetadata({
          params: Promise.resolve({
            name: "core",
            owner: "org",
          }),
        });

        expect(result.title).toBe(
          `Metadata:${expectedTitleKey}[name=core;number=;owner=org;slug=org/core]`,
        );
        expect(result.description).toBe(
          `Metadata:${expectedDescKey}[name=core;number=;owner=org;slug=org/core]`,
        );
        expect(result.twitter).toMatchObject({ card: "summary_large_image" });
      },
    );

    it("should correctly handle 'pull_detail' view with number parameter", async () => {
      const generateMetadata = createRepoMetadata("pull_detail");

      const result = await generateMetadata({
        params: Promise.resolve({
          name: "web",
          number: "42",
          owner: "doxynix",
        }),
      });

      expect(result.title).toBe(
        "Metadata:repo_pull_detail_title[name=web;number=42;owner=doxynix;slug=doxynix/web]",
      );
      expect(result.description).toBe(
        "Metadata:repo_pull_detail_desc[name=web;number=42;owner=doxynix;slug=doxynix/web]",
      );
      expect(result.twitter).toMatchObject({ card: "summary_large_image" });
    });

    it("should correctly handle 'owner' view where name is missing (slug = owner)", async () => {
      const generateMetadata = createRepoMetadata("owner");

      const result = await generateMetadata({
        params: Promise.resolve({
          owner: "facebook",
        }),
      });

      expect(result.title).toBe(
        "Metadata:repo_owner_title[name=;number=;owner=facebook;slug=facebook]",
      );
      expect(result.description).toBe(
        "Metadata:repo_owner_desc[name=;number=;owner=facebook;slug=facebook]",
      );
      expect(result.twitter).toMatchObject({ card: "summary_large_image" });
    });

    it("should handle empty or undefined params gracefully without crashing", async () => {
      const generateMetadata = createRepoMetadata("overview");

      const result = await generateMetadata({
        params: Promise.resolve({}),
      });

      expect(result.title).toBe("Metadata:repo_overview_title[name=;number=;owner=;slug=]");
      expect(result.description).toBe("Metadata:repo_overview_desc[name=;number=;owner=;slug=]");
      expect(result.twitter).toMatchObject({ card: "summary_large_image" });
    });
  });
});
