import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "@/context/AuthContext";
import {
  readOfflineAuthSnapshot,
  writeOfflineAuthSnapshot,
} from "@/lib/offline-auth-cache";
import { setLanguage, t, type Language } from "@/lib/i18n";
import {
  applyVisualPreferences,
  readVisualPreferencesCache,
} from "@/lib/preference-dom";
import { rpcApi, rpcMutation, createClientMutationId } from "@/lib/rpc-client";
import { triggerThemeTransition } from "@/lib/theme-transition";
import {
  DEFAULT_USER_PREFERENCES,
  normalizePinnedOperationsPreference,
  resolveThemeIsDark,
  type BorderRadiusPreference,
  type ThemePreference,
  type UserPreferenceValues,
} from "@/lib/user-preferences";

/** Preference fields that can be changed independently. */
export type UserPreferenceField =
  | "theme"
  | "language"
  | "borderRadius"
  | "pinnedOperations";

/** In-memory view of the user's preferences plus per-field "saving" flags. */
type UserPreferencesSnapshot = UserPreferenceValues & {
  updatedAt: number;
  version: number;
  /** Fields with an in-flight server write (used for the sidebar saving dot). */
  pendingFields: Partial<Record<UserPreferenceField, boolean>>;
};

type PreferenceMutationResult = {
  success: boolean;
  error?: string;
  queued?: boolean;
};

type PreferenceTransitionOrigin = {
  x: number;
  y: number;
};

type UserPreferencesSyncContextValue = UserPreferenceValues & {
  isDark: boolean;
  isSharp: boolean;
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

// A background retry cadence for a preference write that failed while offline.
const RETRY_INTERVAL_MS = 15_000;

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
  return value === "en" ? "en" : DEFAULT_USER_PREFERENCES.language;
}

/** Loose preference input: raw string fields (from the server/offline cache)
 *  are normalized into the strict union types below. */
type LoosePreferenceValues = {
  theme?: string | null;
  language?: string | null;
  borderRadius?: string | null;
  pinnedOperations?: readonly string[] | null;
  preferencesVersion?: number | null;
};

function createSnapshotFromValues(
  values: LoosePreferenceValues,
  updatedAt = Date.now(),
): UserPreferencesSnapshot {
  return {
    theme: normalizeThemePreference(values.theme),
    language: normalizeLanguagePreference(values.language),
    borderRadius: normalizeBorderRadiusPreference(values.borderRadius),
    pinnedOperations: normalizePinnedOperationsPreference(
      values.pinnedOperations,
    ),
    updatedAt,
    version: Number(values.preferencesVersion ?? 0),
    pendingFields: {},
  };
}

function createSnapshotFromAuthUser(
  user: {
    theme?: string;
    language?: string;
    borderRadius?: string;
    pinnedOperations?: string[];
    preferencesVersion?: number;
  } | null,
): UserPreferencesSnapshot {
  return createSnapshotFromValues({
    theme: user?.theme,
    language: user?.language,
    borderRadius: user?.borderRadius,
    pinnedOperations: user?.pinnedOperations,
    preferencesVersion: user?.preferencesVersion,
  });
}

/**
 * Build the initial snapshot from the same boot-time visual preferences cache
 * the inline `index.html` script reads. Doing this in the `useState`
 * initializer keeps React state aligned with the DOM classes the boot script
 * already applied, avoiding a render where `snapshot.theme` is "light" while
 * `<html>` already has the `dark` class.
 */
function createInitialSnapshot(
  user: {
    theme?: string;
    language?: string;
    borderRadius?: string;
    pinnedOperations?: string[];
  } | null,
): UserPreferencesSnapshot {
  if (user) {
    return createSnapshotFromAuthUser(user);
  }

  const cached = readVisualPreferencesCache();
  if (cached) {
    return createSnapshotFromValues(
      {
        theme: cached.theme ?? undefined,
        language: cached.language,
        borderRadius: cached.borderRadius ?? undefined,
      },
      cached.updatedAt,
    );
  }

  return createSnapshotFromValues(DEFAULT_USER_PREFERENCES);
}

function getChangedFields(
  patch: Partial<UserPreferenceValues>,
): UserPreferenceField[] {
  return (Object.keys(patch) as UserPreferenceField[]).filter(
    (field) => patch[field] !== undefined,
  );
}

export function UserPreferencesSyncProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { user } = useAuth();
  const userId = user?.baUserId ?? null;
  const [snapshot, setSnapshot] = useState<UserPreferencesSnapshot>(() =>
    createInitialSnapshot(user),
  );
  const snapshotRef = useRef(snapshot);
  // Tracks whether we've ever observed an authenticated user. We only reset the
  // snapshot to defaults on a real logout (signed-in → signed-out); on initial
  // mount the user is briefly null while the session resolves, and resetting
  // then would clobber the cached preferences hydrated in `useState`.
  const hasObservedAuthenticatedUserRef = useRef<boolean>(Boolean(userId));
  // The latest unacknowledged patch per field, retried while offline. Keyed by
  // field so a newer change supersedes an older pending one.
  const pendingPatchRef = useRef<Partial<UserPreferenceValues>>({});

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  const setSnapshotState = useCallback(
    (
      next: UserPreferencesSnapshot,
      options: { applyToDocument?: boolean } = {},
    ) => {
      const current = snapshotRef.current;
      // Only push the visual fields that actually changed so an unrelated change
      // (e.g. border radius) never re-applies a stale `theme` and flips the
      // colour scheme.
      const changedFields = (
        ["theme", "language", "borderRadius"] as const
      ).filter((field) => current[field] !== next[field]);

      if (options.applyToDocument !== false && changedFields.length > 0) {
        applyVisualPreferences({ ...next, userId }, { fields: changedFields });
      }
      snapshotRef.current = next;
      setSnapshot(next);
    },
    [userId],
  );

  const persistOfflineSnapshot = useCallback(
    (next: UserPreferencesSnapshot) => {
      if (!userId) {
        return;
      }
      const offlineSnapshot = readOfflineAuthSnapshot();
      if (!offlineSnapshot || offlineSnapshot.user.baUserId !== userId) {
        return;
      }
      writeOfflineAuthSnapshot({
        ...offlineSnapshot,
        user: {
          ...offlineSnapshot.user,
          theme: next.theme,
          language: next.language,
          borderRadius: next.borderRadius,
          pinnedOperations: next.pinnedOperations,
        },
      });
    },
    [userId],
  );

  useEffect(() => {
    if (!userId) {
      // Only reset to defaults on a real logout (truthy → null transition). On
      // initial mount the user is briefly null while the session resolves;
      // overwriting the snapshot then would discard the cached preferences we
      // hydrated in `useState` and flash defaults before the real user arrives.
      if (hasObservedAuthenticatedUserRef.current) {
        setSnapshotState(createSnapshotFromValues(DEFAULT_USER_PREFERENCES), {
          applyToDocument: false,
        });
        hasObservedAuthenticatedUserRef.current = false;
        pendingPatchRef.current = {};
      }
      return;
    }

    hasObservedAuthenticatedUserRef.current = true;
    // Seed from the authenticated user's stored preferences and apply the
    // DIFF to the document. `setSnapshotState` only pushes fields that differ
    // from the current snapshot, which makes both boot paths correct:
    // - Reload while signed in: the `index.html` boot script already applied
    //   the cached preferences and the snapshot was hydrated from that same
    //   cache, so the seed matches and nothing is re-applied (no flash).
    // - In-SPA login: the boot script ran against the LOGGED-OUT cache, so the
    //   stored theme/language were never applied — the seed differs from the
    //   snapshot and the diff applies them. (Previously this path passed
    //   `applyToDocument: false`, leaving the DOM on light/el until the user
    //   toggled the preference away and back by hand.)
    // A server row without stored values normalizes to the same defaults the
    // logged-out UI already shows, so the new-user case is a no-op too.
    const offlineSnapshot = readOfflineAuthSnapshot();
    const seed =
      offlineSnapshot?.user.baUserId === userId
        ? createSnapshotFromValues(
            {
              theme: offlineSnapshot.user.theme,
              language: offlineSnapshot.user.language as Language,
              borderRadius:
                offlineSnapshot.user.borderRadius as BorderRadiusPreference,
              pinnedOperations: offlineSnapshot.user.pinnedOperations,
              preferencesVersion: offlineSnapshot.user.preferencesVersion,
            },
            offlineSnapshot.cachedAt,
          )
        : createSnapshotFromAuthUser(user);
    setSnapshotState(seed);
  }, [setSnapshotState, user, userId]);

  const persistToServer = useCallback(
    async (
      patch: Partial<UserPreferenceValues>,
    ): Promise<PreferenceMutationResult> => {
      const fields = getChangedFields(patch);
      if (fields.length === 0) {
        return { success: true };
      }

      const markPending = (pending: boolean) => {
        const current = snapshotRef.current;
        const nextPendingFields = { ...current.pendingFields };
        for (const field of fields) {
          if (pending) {
            nextPendingFields[field] = true;
          } else {
            delete nextPendingFields[field];
          }
        }
        const next: UserPreferencesSnapshot = {
          ...current,
          pendingFields: nextPendingFields,
        };
        snapshotRef.current = next;
        setSnapshot(next);
      };

      // Record the latest intent per field so the reconnect retry can replay it.
      pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
      markPending(true);

      try {
        const result = await rpcMutation<{ version?: number }>(
          rpcApi.profiles.updatePreferences,
          {
            ...patch,
            clientMutationId: createClientMutationId(),
            expectedVersion:
              snapshotRef.current.version > 0
                ? snapshotRef.current.version
                : undefined,
          },
        );
        if (typeof result.version === "number") {
          const next = { ...snapshotRef.current, version: result.version };
          snapshotRef.current = next;
          setSnapshot(next);
        }
        // Clear only the fields still holding this exact value (a newer change
        // may have superseded them in pendingPatchRef).
        for (const field of fields) {
          if (pendingPatchRef.current[field] === patch[field]) {
            delete pendingPatchRef.current[field];
          }
        }
        markPending(false);
        return { success: true, queued: false };
      } catch (error) {
        // Keep the value pending; the reconnect retry will replay it. The local
        // snapshot already reflects the change, so the UI stays correct.
        markPending(false);
        return {
          success: false,
          queued: true,
          error:
            error instanceof Error
              ? error.message
              : t("Failed to update preferences"),
        };
      }
    },
    [],
  );

  // Retry any unacknowledged preference writes when connectivity returns.
  useEffect(() => {
    if (!userId) {
      return;
    }
    const retry = () => {
      const pending = pendingPatchRef.current;
      if (Object.keys(pending).length === 0) {
        return;
      }
      void persistToServer({ ...pending });
    };
    window.addEventListener("online", retry);
    const interval = window.setInterval(retry, RETRY_INTERVAL_MS);
    return () => {
      window.removeEventListener("online", retry);
      window.clearInterval(interval);
    };
  }, [persistToServer, userId]);

  const commitPreferencePatch = useCallback(
    async (
      patch: Partial<UserPreferenceValues>,
    ): Promise<PreferenceMutationResult> => {
      if (!userId) {
        return { success: false, error: t("Preference sync is unavailable") };
      }

      const fields = getChangedFields(patch);
      if (fields.length === 0) {
        return { success: true };
      }

      const currentSnapshot = snapshotRef.current;
      const nextSnapshot: UserPreferencesSnapshot = {
        ...currentSnapshot,
        ...(patch.theme !== undefined
          ? { theme: normalizeThemePreference(patch.theme) }
          : {}),
        ...(patch.language !== undefined
          ? { language: normalizeLanguagePreference(patch.language) }
          : {}),
        ...(patch.borderRadius !== undefined
          ? { borderRadius: normalizeBorderRadiusPreference(patch.borderRadius) }
          : {}),
        ...(patch.pinnedOperations !== undefined
          ? {
              pinnedOperations: normalizePinnedOperationsPreference(
                patch.pinnedOperations,
              ),
            }
          : {}),
        updatedAt: Date.now(),
      };

      setSnapshotState(nextSnapshot);
      persistOfflineSnapshot(nextSnapshot);

      return persistToServer(patch);
    },
    [persistOfflineSnapshot, persistToServer, setSnapshotState, userId],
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
      pendingFields: snapshot.pendingFields,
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
      snapshot.pendingFields,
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
