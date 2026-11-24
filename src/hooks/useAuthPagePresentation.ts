import { useEffect } from "react";

/**
 * Pins the login / signup pages to a fixed visual presentation, independent of
 * the signed-out device's cached user preferences:
 *
 *   • **Border radius:** always rounded (never the `sharp` setting).
 *   • **Colour theme:** always the OS/system scheme (never a forced dark/light),
 *     and it tracks live `prefers-color-scheme` changes while mounted.
 *
 * (Language is handled per-page — both auth pages already default to Greek.)
 *
 * The `<html>` classes present at mount are restored on unmount so navigating
 * into the app hands control back to the user's real preferences.
 */
export function useAuthPagePresentation() {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const hadSharp = root.classList.contains("sharp");
    const hadDark = root.classList.contains("dark");

    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const applyPresentation = () => {
      root.classList.remove("sharp"); // rounded corners always
      root.classList.toggle("dark", Boolean(media?.matches)); // system scheme
    };
    applyPresentation();
    media?.addEventListener?.("change", applyPresentation);

    return () => {
      media?.removeEventListener?.("change", applyPresentation);
      // Hand the look back to the user's saved preferences.
      root.classList.toggle("sharp", hadSharp);
      root.classList.toggle("dark", hadDark);
    };
  }, []);
}
