import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

type TimerRef = { current: null | ReturnType<typeof setTimeout> };

function clearResetTimer(timer: TimerRef): void {
  if (timer.current !== null) {
    clearTimeout(timer.current);
    timer.current = null;
  }
}

export function useCopyToClipboard(timeout = 2000) {
  const t = useTranslations("Common");
  const [isCopied, setIsCopied] = useState(false);
  const resetTimer = useRef<null | ReturnType<typeof setTimeout>>(null);

  useEffect(() => () => clearResetTimer(resetTimer), []);

  const copy = async (value: string) => {
    if (typeof window === "undefined") {
      return;
    }

    clearResetTimer(resetTimer);

    const isClipboardAvailable = typeof navigator !== "undefined" && "clipboard" in navigator;

    if (!isClipboardAvailable) {
      setIsCopied(false);
      toast.error(t("clipboard_unavailable"));
      return;
    }

    try {
      await navigator.clipboard.writeText(value);
      clearResetTimer(resetTimer);
      setIsCopied(true);
      resetTimer.current = setTimeout(() => {
        resetTimer.current = null;
        setIsCopied(false);
      }, timeout);
    } catch (error) {
      clearResetTimer(resetTimer);
      console.error("Failed to copy:", error);
      toast.error(t("copy_failed"));
      setIsCopied(false);
    }
  };

  return { copy, isCopied };
}
