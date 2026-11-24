import { useEffect, useState } from "react";

import { useUserPreferencesSync } from "@/context/UserPreferencesSyncContext";
import { resolveThemeIsDark } from "@/lib/user-preferences";

/** The app theme from this computer's preferences, following the OS when "system". */
export const useAppTheme = () => {
  const {
    theme,
    borderRadius,
    isSharp,
  } = useUserPreferencesSync();
  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : false,
  );

  useEffect(() => {
    if (theme !== "system") {
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      setSystemDark(media.matches);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  const toggle = () => {
    // This is handled by calling updatePreferences in Settings
    // The toggle function here is just for reference
    console.warn("Use Settings page to change theme");
  };

  return {
    isDark: theme === "system" ? systemDark : resolveThemeIsDark(theme),
    isSharp,
    toggle,
    theme,
    borderRadius,
  };
};
