import { useCallback, useEffect, useMemo, useState } from "react";

import { useOptionalUserPreferencesSync } from "@/context/UserPreferencesSyncContext";
import {
  normalizeOperationModuleIds,
  type OperationModuleId,
} from "@/lib/operation-modules";
export { type OperationModuleId } from "@/lib/operation-modules";

const PINNED_OPERATIONS_STORAGE_KEY = "korvin_pinned_operations";
const PINNED_OPERATIONS_PENDING_STORAGE_KEY =
  "korvin_pinned_operations_pending";
const PINNED_OPERATIONS_CHANGE_EVENT = "korvin:pinned-operations-changed";
const pinnedOperationSyncs = new Map<string, Promise<{ success: boolean }>>();

const normalizePinnedOperations = (value: unknown): OperationModuleId[] => {
  return normalizeOperationModuleIds(value);
};

const readPinnedOperations = (): OperationModuleId[] => {
  if (typeof window === "undefined") {
    return [];
  }

  try {
    return normalizePinnedOperations(
      JSON.parse(
        window.localStorage.getItem(PINNED_OPERATIONS_STORAGE_KEY) ?? "[]",
      ),
    );
  } catch {
    return [];
  }
};

const hasPendingPinnedOperations = (): boolean => {
  if (typeof window === "undefined") {
    return false;
  }

  return (
    window.localStorage.getItem(PINNED_OPERATIONS_PENDING_STORAGE_KEY) === "1"
  );
};

const setPendingPinnedOperations = (pending: boolean) => {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (pending) {
      window.localStorage.setItem(PINNED_OPERATIONS_PENDING_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(PINNED_OPERATIONS_PENDING_STORAGE_KEY);
    }
  } catch {
    // Keep the in-memory/sidebar state usable when storage is unavailable.
  }
};

const notifyPinnedOperationsChanged = (pinnedOperations: OperationModuleId[]) => {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(
    new CustomEvent(PINNED_OPERATIONS_CHANGE_EVENT, {
      detail: pinnedOperations,
    }),
  );
};

const writePinnedOperations = (
  pinnedOperations: OperationModuleId[],
  options: { pending?: boolean } = {},
): OperationModuleId[] => {
  const normalizedPinnedOperations = normalizePinnedOperations(pinnedOperations);

  if (typeof window === "undefined") {
    return normalizedPinnedOperations;
  }

  try {
    window.localStorage.setItem(
      PINNED_OPERATIONS_STORAGE_KEY,
      JSON.stringify(normalizedPinnedOperations),
    );
    if (options.pending !== undefined) {
      setPendingPinnedOperations(options.pending);
    }
  } catch {
    return normalizedPinnedOperations;
  }

  notifyPinnedOperationsChanged(normalizedPinnedOperations);
  return normalizedPinnedOperations;
};

const arePinnedOperationsEqual = (
  first: OperationModuleId[],
  second: OperationModuleId[],
) => JSON.stringify(first) === JSON.stringify(second);

export const usePinnedOperations = () => {
  const userPreferences = useOptionalUserPreferencesSync();
  const [pinnedOperations, setPinnedOperations] = useState<OperationModuleId[]>(
    readPinnedOperations,
  );
  const syncedPinnedOperations = useMemo(
    () =>
      userPreferences
        ? normalizePinnedOperations(userPreferences.pinnedOperations)
        : null,
    [userPreferences?.pinnedOperations],
  );

  const pendingPreferenceWrite =
    userPreferences?.pendingFields.pinnedOperations === true;
  const setPinnedOperationsPreference =
    userPreferences?.setPinnedOperationsPreference;

  const syncPinnedOperations = useCallback(
    (
      nextPinnedOperations: OperationModuleId[],
      options: { force?: boolean } = {},
    ) => {
      if (!setPinnedOperationsPreference) {
        return null;
      }

      const syncKey = JSON.stringify(nextPinnedOperations);
      const existingSync = pinnedOperationSyncs.get(syncKey);
      if (existingSync) {
        return existingSync;
      }

      const sync = setPinnedOperationsPreference(nextPinnedOperations, options)
        .then((result) => {
          if (
            result.success &&
            arePinnedOperationsEqual(
              readPinnedOperations(),
              nextPinnedOperations,
            )
          ) {
            setPendingPinnedOperations(false);
          }
          return result;
        })
        .finally(() => {
          if (pinnedOperationSyncs.get(syncKey) === sync) {
            pinnedOperationSyncs.delete(syncKey);
          }
        });

      pinnedOperationSyncs.set(syncKey, sync);
      return sync;
    },
    [setPinnedOperationsPreference],
  );

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const refreshPinnedOperations = () => {
      setPinnedOperations(readPinnedOperations());
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === PINNED_OPERATIONS_STORAGE_KEY) {
        refreshPinnedOperations();
      }
    };

    window.addEventListener(
      PINNED_OPERATIONS_CHANGE_EVENT,
      refreshPinnedOperations,
    );
    window.addEventListener("storage", handleStorage);

    return () => {
      window.removeEventListener(
        PINNED_OPERATIONS_CHANGE_EVENT,
        refreshPinnedOperations,
      );
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  useEffect(() => {
    if (!syncedPinnedOperations) {
      return;
    }

    const localPinnedOperations = readPinnedOperations();
    if (hasPendingPinnedOperations()) {
      setPinnedOperations(localPinnedOperations);
      if (!pendingPreferenceWrite) {
        void syncPinnedOperations(localPinnedOperations, { force: true });
      }
      return;
    }

    if (
      syncedPinnedOperations.length === 0 &&
      localPinnedOperations.length > 0 &&
      setPinnedOperationsPreference
    ) {
      setPinnedOperations(localPinnedOperations);
      setPendingPinnedOperations(true);
      void syncPinnedOperations(localPinnedOperations, { force: true });
      return;
    }

    setPinnedOperations(syncedPinnedOperations);
    writePinnedOperations(syncedPinnedOperations, { pending: false });
  }, [
    pendingPreferenceWrite,
    setPinnedOperationsPreference,
    syncPinnedOperations,
    syncedPinnedOperations,
  ]);

  const pinnedOperationSet = useMemo(
    () => new Set<OperationModuleId>(pinnedOperations),
    [pinnedOperations],
  );

  const toggleOperationPin = useCallback(
    (operationId: OperationModuleId) => {
      const currentPinnedOperations = readPinnedOperations();
      const nextPinnedOperations = currentPinnedOperations.includes(operationId)
        ? currentPinnedOperations.filter((id) => id !== operationId)
        : [...currentPinnedOperations, operationId];
      const normalizedPinnedOperations = writePinnedOperations(
        nextPinnedOperations,
        { pending: true },
      );

      setPinnedOperations(normalizedPinnedOperations);
      void syncPinnedOperations(normalizedPinnedOperations);
    },
    [syncPinnedOperations],
  );

  return {
    pinnedOperations,
    pinnedOperationSet,
    toggleOperationPin,
  };
};
