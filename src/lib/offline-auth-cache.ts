import type { AppOrganization, AppUser } from "@/context/AuthContext";

const OFFLINE_AUTH_SNAPSHOT_STORAGE_KEY = "korvin:offline-auth-snapshot";

/** Maximum age for offline snapshots: 24 hours. Beyond this the cached org
 *  membership, role, and session data are too likely to be stale. */
const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface OfflineAuthSnapshot {
  user: AppUser;
  organization: AppOrganization | null;
  organizations: AppOrganization[];
  activeOrganizationId: string | null;
  hasOrganization: boolean;
  cachedAt: number;
}

function isBrowser() {
  return typeof window !== "undefined";
}

export function readOfflineAuthSnapshot(): OfflineAuthSnapshot | null {
  if (!isBrowser()) {
    return null;
  }

  try {
    const rawValue = window.localStorage.getItem(
      OFFLINE_AUTH_SNAPSHOT_STORAGE_KEY,
    );
    if (!rawValue) {
      return null;
    }

    const parsed = JSON.parse(rawValue) as OfflineAuthSnapshot | null;
    if (!parsed?.user?.baUserId || !parsed.activeOrganizationId) {
      return null;
    }

    // Reject stale snapshots when online — org membership or roles may have
    // changed since the snapshot was written. When offline, stale data is
    // still better than nothing.
    const age = Date.now() - (parsed.cachedAt || 0);
    if (age > SNAPSHOT_MAX_AGE_MS && navigator.onLine) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function writeOfflineAuthSnapshot(snapshot: OfflineAuthSnapshot) {
  if (!isBrowser()) {
    return;
  }

  window.localStorage.setItem(
    OFFLINE_AUTH_SNAPSHOT_STORAGE_KEY,
    JSON.stringify(snapshot),
  );
}

export function clearOfflineAuthSnapshot() {
  if (!isBrowser()) {
    return;
  }

  window.localStorage.removeItem(OFFLINE_AUTH_SNAPSHOT_STORAGE_KEY);
}
