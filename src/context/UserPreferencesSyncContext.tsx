import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getLanguage, isLanguage, setLanguage, type Language } from "@/lib/i18n";
import {
  applyVisualPreferences,
  readVisualPreferencesCache,
} from "@/lib/preference-dom";
import { triggerThemeTransition } from "@/lib/theme-transition";
import {
  DEFAULT_USER_PREFERENCES,
  normalizePinnedOperationsPreference,
  resolveThemeIsDark,
  type BorderRadiusPreference,
  type ThemePreference,
  type UserPreferenceValues,
} from "@/lib/user-preferences";

// There are no user accounts: preferences belong to this computer. They live
// in the same localStorage cache the boot script (public/boot.js) reads, so a reload
// paints with them before React mounts. Nothing is sent to the local service.

/** Preference fields that can be changed independently. */
export type UserPreferenceField =
  | "theme"
  | "language"
  | "borderRadius"
  | "pinnedOperations";

type PreferenceMutationResult = { success: boolean; error?: string };

type PreferenceTransitionOrigin = {
  x: number;
  y: number;
};

type UserPreferencesSyncContextValue = UserPreferenceValues & {
  isDark: boolean;
  isSharp: boolean;
  /** Fields with a write in flight. Saving is synchronous, so always empty. */
  pendingFields: Partial<Record<UserPreferenceField, boolean>>;
  setThemePreference: (
    theme: ThemePreference,
    options?: { transitionOrigin?: PreferenceTransitionOrigin },
  ) => Promise<PreferenceMutationResult>;
  setLanguagePreference: (
    language: Language,
  ) => Promise<PreferenceMutationResult>;
  setBorderRadiusPreference: (
    borderRadius: BorderRadiusPreference,
  ) => Promise<PreferenceMutationResult>;
  setPinnedOperationsPreference: (
    pinnedOperations: string[],
    options?: { force?: boolean },
  ) => Promise<PreferenceMutationResult>;
};

const UserPreferencesSyncContext = createContext<
  UserPreferencesSyncContextValue | undefined
>(undefined);

const NOTHING_PENDING: Partial<Record<UserPreferenceField, boolean>> = {};

function normalizeThemePreference(value?: string | null): ThemePreference {
  if (value === "dark" || value === "system") {
    return value;
  }
  return DEFAULT_USER_PREFERENCES.theme;
}

function normalizeBorderRadiusPreference(
  value?: string | null,
): BorderRadiusPreference {
  return value === "sharp" ? "sharp" : DEFAULT_USER_PREFERENCES.borderRadius;
}

function normalizeLanguagePreference(value?: string | null): Language {
  return isLanguage(value) ? value : DEFAULT_USER_PREFERENCES.language;
}

/**
 * Start from what the boot script (`public/boot.js`) already applied, so
 * React state matches the DOM from the first render.
 */
function readInitialPreferences(): UserPreferenceValues {
  const cached = readVisualPreferencesCache();
  return {
    theme: normalizeThemePreference(cached?.theme),
    // The language t() already renders in (i18n remembers it on its own).
    language: getLanguage(),
    borderRadius: normalizeBorderRadiusPreference(cached?.borderRadius),
    // Pins persist through lib/operation-pins, which re-applies them here.
    pinnedOperations: [],
  };
}

export function UserPreferencesSyncProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<UserPreferenceValues>(readInitialPreferences);
  const snapshotRef = useRef(snapshot);

  const commitPreferencePatch = useCallback(
    async (
      patch: Partial<UserPreferenceValues>,
    ): Promise<PreferenceMutationResult> => {
      const current = snapshotRef.current;
      const next: UserPreferenceValues = {
        theme: patch.theme !== undefined ? normalizeThemePreference(patch.theme) : current.theme,
        language:
          patch.language !== undefined ? normalizeLanguagePreference(patch.language) : current.language,
        borderRadius:
          patch.borderRadius !== undefined
            ? normalizeBorderRadiusPreference(patch.borderRadius)
            : current.borderRadius,
        pinnedOperations:
          patch.pinnedOperations !== undefined
            ? normalizePinnedOperationsPreference(patch.pinnedOperations)
            : current.pinnedOperations,
      };
      // Push only the visual fields that changed, so an unrelated change never
      // re-applies a stale theme; the cache is refreshed from all of them.
      const fields = (["theme", "language", "borderRadius"] as const).filter(
        (field) => current[field] !== next[field],
      );
      applyVisualPreferences(next, { fields });
      snapshotRef.current = next;
      setSnapshot(next);
      return { success: true };
    },
    [],
  );

  const setThemePreference = useCallback(
    async (
      theme: ThemePreference,
      options?: { transitionOrigin?: PreferenceTransitionOrigin },
    ) => {
      const currentTheme = snapshotRef.current.theme;
      if (theme === currentTheme) {
        return { success: true } satisfies PreferenceMutationResult;
      }

      const currentIsDark = resolveThemeIsDark(currentTheme);
      const nextIsDark = resolveThemeIsDark(theme);
      if (options?.transitionOrigin && currentIsDark !== nextIsDark) {
        triggerThemeTransition({
          ...options.transitionOrigin,
          applyTheme: () => {
            document.documentElement.classList.toggle("dark", nextIsDark);
          },
        });
      }

      return commitPreferencePatch({ theme });
    },
    [commitPreferencePatch],
  );

  const setLanguagePreference = useCallback(
    async (language: Language) => {
      if (language === snapshotRef.current.language) {
        return { success: true } satisfies PreferenceMutationResult;
      }
      setLanguage(language);
      return commitPreferencePatch({ language });
    },
    [commitPreferencePatch],
  );

  const setBorderRadiusPreference = useCallback(
    async (borderRadius: BorderRadiusPreference) => {
      if (borderRadius === snapshotRef.current.borderRadius) {
        return { success: true } satisfies PreferenceMutationResult;
      }
      document.documentElement.classList.toggle("sharp", borderRadius === "sharp");
      return commitPreferencePatch({ borderRadius });
    },
    [commitPreferencePatch],
  );

  const setPinnedOperationsPreference = useCallback(
    async (
      pinnedOperations: string[],
      options?: { force?: boolean },
    ) => {
      const normalizedPinnedOperations =
        normalizePinnedOperationsPreference(pinnedOperations);
      if (
        !options?.force &&
        JSON.stringify(normalizedPinnedOperations) ===
        JSON.stringify(snapshotRef.current.pinnedOperations)
      ) {
        return { success: true } satisfies PreferenceMutationResult;
      }

      return commitPreferencePatch({
        pinnedOperations: normalizedPinnedOperations,
      });
    },
    [commitPreferencePatch],
  );

  const value = useMemo<UserPreferencesSyncContextValue>(
    () => ({
      theme: snapshot.theme,
      language: snapshot.language,
      borderRadius: snapshot.borderRadius,
      pinnedOperations: snapshot.pinnedOperations,
      isDark: resolveThemeIsDark(snapshot.theme),
      isSharp: snapshot.borderRadius === "sharp",
      pendingFields: NOTHING_PENDING,
      setThemePreference,
      setLanguagePreference,
      setBorderRadiusPreference,
      setPinnedOperationsPreference,
    }),
    [
      setBorderRadiusPreference,
      setLanguagePreference,
      setPinnedOperationsPreference,
      setThemePreference,
      snapshot.borderRadius,
      snapshot.language,
      snapshot.pinnedOperations,
      snapshot.theme,
    ],
  );

  return (
    <UserPreferencesSyncContext.Provider value={value}>
      {children}
    </UserPreferencesSyncContext.Provider>
  );
}

export function useUserPreferencesSync() {
  const context = useContext(UserPreferencesSyncContext);
  if (!context) {
    throw new Error(
      "useUserPreferencesSync must be used within a UserPreferencesSyncProvider",
    );
  }
  return context;
}

export function useOptionalUserPreferencesSync() {
  return useContext(UserPreferencesSyncContext);
}
