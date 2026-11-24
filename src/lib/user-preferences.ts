import type { Language } from "@/lib/i18n";
import {
  normalizeOperationModuleIds,
  type OperationModuleId,
} from "@/lib/operation-modules";

export type ThemePreference = "light" | "dark" | "system";
export type BorderRadiusPreference = "rounded" | "sharp";

export type UserPreferenceValues = {
  theme: ThemePreference;
  language: Language;
  borderRadius: BorderRadiusPreference;
  pinnedOperations: OperationModuleId[];
};

export const DEFAULT_USER_PREFERENCES: UserPreferenceValues = {
  theme: "light",
  language: "el",
  borderRadius: "rounded",
  pinnedOperations: [],
};

export const normalizePinnedOperationsPreference = (
  value?: unknown,
): OperationModuleId[] => normalizeOperationModuleIds(value);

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
