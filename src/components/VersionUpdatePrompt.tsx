import { useEffect, useRef } from "react";
import { toast } from "@/hooks/use-toast";
import { APP_VERSION } from "@/lib/version";
import { t } from "@/lib/i18n";

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Detects a newer deploy and shows a one-time refresh prompt. The server's
 * /version.json (Cache-Control: no-store) carries the deployed APP_VERSION;
 * the bundle carries its own — a mismatch means this tab is stale. Checked on
 * window focus (the natural "user came back" moment) + a slow interval.
 */
export function VersionUpdatePrompt() {
  const promptedRef = useRef(false);

  useEffect(() => {
    // Local dev bundles are always "dev" — never prompt there.
    if (APP_VERSION === "dev") return;

    const check = async () => {
      if (promptedRef.current || document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/version.json", { cache: "no-store" });
        if (!res.ok) return;
        const { version } = (await res.json()) as { version?: string };
        if (!version || version === "dev" || version === APP_VERSION) return;
        promptedRef.current = true;
        toast({
          title: t("Update available"),
          description: t("A new version of LM Korvin is ready. Refresh to load it."),
          duration: Infinity,
          action: {
            label: t("Refresh"),
            onClick: () => window.location.reload(),
          },
        });
      } catch {
        // Network hiccup — try again next cycle.
      }
    };

    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    const interval = window.setInterval(() => void check(), CHECK_INTERVAL_MS);
    void check();
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(interval);
    };
  }, []);

  return null;
}
