// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  type AppearancePreferences,
  DEFAULT_APPEARANCE,
  STORAGE_KEY,
} from "@/shared/lib/appearance-preferences";
import { replaceAppearancePreferences } from "@/shared/lib/hooks/use-appearance-preferences";

import { useAppearanceSync } from "./use-appearance-sync";

const mocks = vi.hoisted(() => ({
  getAppearance: vi.fn(),
  setTheme: vi.fn(),
  theme: "system",
  themeListeners: new Set<() => void>(),
  updateAppearance: vi.fn(),
}));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    user: {
      getAppearance: {
        queryOptions: () => ({
          queryFn: () => mocks.getAppearance(),
          queryKey: ["user", "getAppearance"],
        }),
      },
      updateAppearance: {
        mutationOptions: (options: Record<string, unknown> = {}) => ({
          ...options,
          mutationFn: (input: AppearancePreferences) => mocks.updateAppearance(input),
        }),
      },
    },
  }),
}));

vi.mock("next-themes", async () => {
  const { useSyncExternalStore } = await import("react");

  return {
    useTheme: () => ({
      setTheme: mocks.setTheme,
      theme: useSyncExternalStore(
        (listener) => {
          mocks.themeListeners.add(listener);

          return () => {
            mocks.themeListeners.delete(listener);
          };
        },
        () => mocks.theme,
        () => mocks.theme,
      ),
    }),
  };
});

const SERVER_PREFERENCES: AppearancePreferences = {
  ...DEFAULT_APPEARANCE,
  mode: "dark",
  radius: "soft",
};

const EXTERNAL_PREFERENCES: AppearancePreferences = {
  ...SERVER_PREFERENCES,
  radius: "sharp",
};

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });

  return createElement(QueryClientProvider, { client }, children);
}

function renderSync() {
  return renderHook(() => useAppearanceSync(), { wrapper });
}

function storedPreferences(): AppearancePreferences {
  return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as AppearancePreferences;
}

async function settle(ms: number) {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  });
}

describe("useAppearanceSync", () => {
  beforeEach(() => {
    mocks.getAppearance.mockReset();
    mocks.theme = "system";
    mocks.themeListeners.clear();
    mocks.setTheme.mockReset();
    mocks.setTheme.mockImplementation((mode: string) => {
      mocks.theme = mode;
      for (const listener of mocks.themeListeners) {
        listener();
      }
    });
    mocks.updateAppearance.mockReset();
    mocks.updateAppearance.mockResolvedValue({});
    window.localStorage.clear();
    replaceAppearancePreferences(DEFAULT_APPEARANCE);
  });

  it("adopts the stored appearance and does not push it back", async () => {
    mocks.getAppearance.mockResolvedValue(SERVER_PREFERENCES);

    renderSync();

    await waitFor(() => expect(mocks.setTheme).toHaveBeenCalledWith("dark"));
    expect(storedPreferences()).toEqual(SERVER_PREFERENCES);

    await settle(500);

    expect(mocks.updateAppearance).not.toHaveBeenCalled();
  });

  it("uploads the local appearance when the account has none stored", async () => {
    mocks.getAppearance.mockResolvedValue(null);

    renderSync();

    await waitFor(() => expect(mocks.updateAppearance).toHaveBeenCalledWith(DEFAULT_APPEARANCE));

    await settle(500);

    expect(mocks.updateAppearance).toHaveBeenCalledTimes(1);
  });

  it("debounces a local change before pushing it", async () => {
    mocks.getAppearance.mockResolvedValue(SERVER_PREFERENCES);

    renderSync();

    await waitFor(() => expect(mocks.setTheme).toHaveBeenCalledWith("dark"));

    act(() => {
      replaceAppearancePreferences(EXTERNAL_PREFERENCES);
    });

    expect(mocks.updateAppearance).not.toHaveBeenCalled();

    await waitFor(() => expect(mocks.updateAppearance).toHaveBeenCalledWith(EXTERNAL_PREFERENCES), {
      timeout: 2000,
    });
  });

  it("pushes a change written by another tab", async () => {
    mocks.getAppearance.mockResolvedValue(SERVER_PREFERENCES);

    renderSync();

    await waitFor(() => expect(mocks.setTheme).toHaveBeenCalledWith("dark"));

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(EXTERNAL_PREFERENCES));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
    });

    await waitFor(() => expect(mocks.updateAppearance).toHaveBeenCalledWith(EXTERNAL_PREFERENCES), {
      timeout: 2000,
    });
  });

  it("mirrors a theme change into the local appearance", async () => {
    mocks.getAppearance.mockResolvedValue(SERVER_PREFERENCES);

    renderSync();

    await waitFor(() => expect(mocks.setTheme).toHaveBeenCalledWith("dark"));

    act(() => {
      mocks.setTheme("light");
    });

    await waitFor(() => expect(storedPreferences().mode).toBe("light"));
    await waitFor(
      () =>
        expect(mocks.updateAppearance).toHaveBeenCalledWith({
          ...SERVER_PREFERENCES,
          mode: "light",
        }),
      { timeout: 2000 },
    );
  });

  it("ignores a theme value that is not a valid mode", async () => {
    mocks.getAppearance.mockResolvedValue(SERVER_PREFERENCES);

    renderSync();

    await waitFor(() => expect(mocks.setTheme).toHaveBeenCalledWith("dark"));

    act(() => {
      mocks.setTheme("sepia");
    });

    await settle(100);

    expect(storedPreferences().mode).toBe("dark");
    expect(mocks.updateAppearance).not.toHaveBeenCalled();
  });
});
