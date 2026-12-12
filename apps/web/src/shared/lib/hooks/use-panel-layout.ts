"use client";

import type { LayoutStorage } from "react-resizable-panels";
import { useDefaultLayout } from "react-resizable-panels";

// `useDefaultLayout` reads storage synchronously while rendering, and its default storage is a bare `localStorage` reference, which throws during SSR.
// It also parses the raw value while rendering, so a corrupt key has to be dropped here or the panel view crashes.
function readStoredLayout(key: string): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  const raw = localStorage.getItem(key);

  if (raw === null) {
    return null;
  }

  try {
    JSON.parse(raw);

    return raw;
  } catch {
    localStorage.removeItem(key);

    return null;
  }
}

const storage: LayoutStorage = {
  getItem: (key) => readStoredLayout(key),
  setItem: (key, value) => {
    if (typeof window !== "undefined") {
      localStorage.setItem(key, value);
    }
  },
};

export function usePanelLayout(groupId: string) {
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: groupId,
    onlySaveAfterUserInteractions: true,
    storage,
  });

  return { defaultLayout, onLayoutChanged };
}
