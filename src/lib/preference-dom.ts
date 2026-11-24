import { setLanguage, type Language } from "@/lib/i18n";
import { resolveThemeIsDark } from "@/lib/user-preferences";

type VisualPreferenceSource = {
  userId?: string | null;
  baUserId?: string | null;
  theme?: string | null;
  language?: string | null;
  borderRadius?: string | null;
};

export type CachedVisualPreferences = {
  userId: string | null;
  theme: string | null;
  language: Language;
  borderRadius: string | null;
  updatedAt: number;
};

const VISUAL_PREFERENCES_STORAGE_KEY = "korvin:visual-preferences";
const VISUAL_SETTLE_MS = 250;

const normalizeVisualLanguage = (language?: string | null): Language =>
  language === "en" ? "en" : "el";

function getVisualPreferenceUserId(preferences: VisualPreferenceSource) {
  return preferences.userId || preferences.baUserId || null;
}

/**
 * Synchronously read the boot-time visual preference cache from localStorage.
 *
 * This is the same cache the inline boot script in `index.html` reads to
 * pre-apply theme/border-radius/language classes before React mounts. We expose
 * it here so React state can initialize from the same source — that way the
 * snapshot in `UserPreferencesSyncProvider` matches the DOM from t=0 instead
 * of starting at `DEFAULT_USER_PREFERENCES` and then transitioning, which is
 * what previously caused brief default-value flashes.
 */
export function readVisualPreferencesCache(): CachedVisualPreferences | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(VISUAL_PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<CachedVisualPreferences> | null;
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    return {
      userId: typeof parsed.userId === "string" ? parsed.userId : null,
      theme: typeof parsed.theme === "string" ? parsed.theme : null,
      language: normalizeVisualLanguage(parsed.language),
      borderRadius:
        typeof parsed.borderRadius === "string" ? parsed.borderRadius : null,
      updatedAt:
        typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

function markVisualPreferencesSettling(root: HTMLElement) {
  if (root.dataset.themeTransition !== undefined) {
    return;
  }

  window.clearTimeout(window.korvinVisualPreferenceSettleTimer);
  root.dataset.korvinVisualSettling = "true";
  window.korvinVisualPreferenceSettleTimer = window.setTimeout(() => {
    delete root.dataset.korvinVisualSettling;
  }, VISUAL_SETTLE_MS);
}

function cacheVisualPreferences(preferences: VisualPreferenceSource) {
  try {
    window.localStorage.setItem(
      VISUAL_PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        userId: getVisualPreferenceUserId(preferences),
        theme: preferences.theme ?? null,
        language: normalizeVisualLanguage(preferences.language),
        borderRadius: preferences.borderRadius ?? null,
        updatedAt: Date.now(),
      }),
    );
  } catch {
    // Preference cache is a first-paint optimization only.
  }
}

type VisualField = "theme" | "language" | "borderRadius";

/**
 * Apply visual preferences to `<html>` and refresh the boot cache.
 *
 * `options.fields` restricts which fields are pushed to the DOM (defaults to
 * all). Callers pass only the field(s) that actually changed so an unrelated
 * update — e.g. toggling the border radius — never re-applies a stale `theme`
 * and flips the colour scheme. The cache is always refreshed from the full
 * `preferences` so the boot script stays in sync.
 */
export function applyVisualPreferences(
  preferences: VisualPreferenceSource,
  options?: { fields?: VisualField[] },
) {
  if (typeof document === "undefined") {
    return;
  }

  const fields = options?.fields;
  const apply = (field: VisualField) => !fields || fields.includes(field);

  const root = document.documentElement;
  const language = normalizeVisualLanguage(preferences.language);
  const nextIsDark = resolveThemeIsDark(preferences.theme);
  const nextIsSharp = preferences.borderRadius === "sharp";
  const hasVisualChange =
    (apply("language") &&
      (root.lang !== language || root.dataset.language !== language)) ||
    (apply("borderRadius") &&
      root.classList.contains("sharp") !== nextIsSharp) ||
    (apply("theme") &&
      root.dataset.themeTransition === undefined &&
      root.classList.contains("dark") !== nextIsDark);

  if (hasVisualChange) {
    markVisualPreferencesSettling(root);
  }
  if (apply("language")) {
    setLanguage(language);
  }
  if (apply("borderRadius")) {
    root.classList.toggle("sharp", nextIsSharp);
  }
  if (apply("theme") && root.dataset.themeTransition === undefined) {
    root.classList.toggle("dark", nextIsDark);
  }

  cacheVisualPreferences(preferences);
}

declare global {
  interface Window {
    korvinVisualPreferenceSettleTimer?: number;
  }
}
