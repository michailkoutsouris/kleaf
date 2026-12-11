export type ThemePreference = "light" | "dark" | "system";
export type BorderRadiusPreference = "rounded" | "sharp";

// The interface language is kept by src/lib/i18n.ts, not here.
export type UserPreferenceValues = {
  theme: ThemePreference;
  borderRadius: BorderRadiusPreference;
};

export const DEFAULT_USER_PREFERENCES: UserPreferenceValues = {
  theme: "light",
  borderRadius: "rounded",
};

export const resolveThemeIsDark = (theme: string | undefined): boolean => {
  if (theme === "dark") return true;
  if (theme === "system") {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return false;
    }
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  return false;
};
