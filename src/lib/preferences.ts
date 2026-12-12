// The window's store of what this computer remembers (src/shared/preferences.ts
// holds the keys and their parsing). Synchronous: a write is in localStorage
// and on screen when the call returns. It is also the one writer of the
// preference marks on <html> (the theme, the corners, the language, discreet
// mode), following the computer's dark mode while the theme is "system".
import { useSyncExternalStore } from "react";

import {
  applyPreferencesToDocument,
  interfaceLanguage,
  isDarkTheme,
  parsePreference,
  preferenceKey,
  PREFERENCE_NAMES,
  writePreference,
  type PreferenceName,
  type PreferenceValue,
  type ThemePreference,
} from "@/shared/preferences";
import type { Language } from "@/shared/i18n-core";
import { triggerThemeTransition } from "@/lib/theme-transition";

export type { MasterKey, ThemePreference } from "@/shared/preferences";

// A Node test environment (PDF rendering) has no localStorage: every preference reads as its default there.
const storage: Storage | undefined = typeof localStorage === "undefined" ? undefined : localStorage;

// Parsed values, kept while the stored string is the same, so a list or an
// object is the same value from one read to the next (useSyncExternalStore needs that).
const parsed = new Map<PreferenceName, { raw: string | null; value: unknown }>();
const listeners = new Map<PreferenceName, Set<() => void>>();

export function getPreference<Name extends PreferenceName>(name: Name): PreferenceValue<Name> {
  const raw = storage?.getItem(preferenceKey(name)) ?? null;
  const cached = parsed.get(name);
  if (cached && cached.raw === raw) return cached.value as PreferenceValue<Name>;
  const value = parsePreference(name, raw);
  parsed.set(name, { raw, value });
  return value;
}

const notify = (name: PreferenceName) => listeners.get(name)?.forEach((listener) => listener());

export function setPreference<Name extends PreferenceName>(name: Name, value: PreferenceValue<Name>) {
  if (storage) writePreference(storage, name, value);
  notify(name);
}

/** Calls `onChange` after each change of `name`, in this window or another; returns the unsubscribe function. */
export function subscribePreference(name: PreferenceName, onChange: () => void): () => void {
  const set = listeners.get(name) ?? new Set();
  listeners.set(name, set);
  set.add(onChange);
  return () => set.delete(onChange);
}

/** A preference, re-rendering the caller when it changes. */
export const usePreference = <Name extends PreferenceName>(name: Name): PreferenceValue<Name> =>
  useSyncExternalStore(
    (onChange) => subscribePreference(name, onChange),
    () => getPreference(name),
  );

const NO_LANGUAGES: readonly string[] = [];
let language: { chosen: Language | null; computer: readonly string[]; value: Language } | undefined;

/** The interface language: the chosen one, else the computer's first that ships, else English. */
export function currentLanguage(): Language {
  // Every t() call asks, so the answer is kept while its inputs are the same.
  const chosen = getPreference("language");
  // Node (the PDF tests) has a navigator without languages.
  const computer = (typeof navigator === "undefined" ? undefined : navigator.languages) ?? NO_LANGUAGES;
  if (language?.chosen !== chosen || language.computer !== computer) {
    language = { chosen, computer, value: interfaceLanguage(chosen, computer) };
  }
  return language.value;
}

const subscribeLanguage = (onChange: () => void) => subscribePreference("language", onChange);

/**
 * The interface language, re-rendering the caller when it switches. App
 * re-renders the tree on a switch; a memoised component or a `useMemo` that
 * holds translated text takes this value too (as a dependency), or it keeps
 * the old language's words.
 */
export const useLanguage = (): Language => useSyncExternalStore(subscribeLanguage, currentLanguage);

const darkScheme = typeof window === "undefined" || !window.matchMedia ? undefined : window.matchMedia("(prefers-color-scheme: dark)");

/** The themes in the order the controls offer them, with their (untranslated) labels. */
export const THEMES = ["light", "system", "dark"] as const satisfies readonly ThemePreference[];
export const THEME_LABELS: Record<ThemePreference, string> = { light: "Light mode", system: "System theme", dark: "Dark mode" };

/** Whether the window paints dark now. */
const isDark = () => isDarkTheme(getPreference("theme"), darkScheme?.matches ?? false);

/**
 * Switches the theme. From a click (`origin`, its point on screen) the new
 * colours spread from there as a circle, when the colours change and motion is allowed.
 */
export function setTheme(theme: ThemePreference, origin?: { x: number; y: number }) {
  if (theme === getPreference("theme")) return;
  const turnsDark = isDarkTheme(theme, darkScheme?.matches ?? false);
  if (origin && turnsDark !== isDark()) {
    triggerThemeTransition({ ...origin, applyTheme: () => setPreference("theme", theme) });
  } else {
    setPreference("theme", theme);
  }
}

const applyDocument = () => {
  if (typeof document === "undefined") return;
  applyPreferencesToDocument(document.documentElement, {
    dark: isDark(),
    sharp: getPreference("corners") === "sharp",
    language: currentLanguage(),
    discreet: getPreference("discreet"),
  });
};

applyDocument();
for (const name of ["theme", "corners", "language", "discreet"] as const) subscribePreference(name, applyDocument);
darkScheme?.addEventListener("change", applyDocument);

// Another window of the app changed a preference.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    const changed = event.key === null ? PREFERENCE_NAMES : PREFERENCE_NAMES.filter((name) => preferenceKey(name) === event.key);
    changed.forEach(notify);
  });
}
