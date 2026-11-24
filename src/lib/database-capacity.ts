export const DATABASE_CAPACITY_EXHAUSTED_CODE =
  "DATABASE_CAPACITY_EXHAUSTED";
export const DATABASE_CAPACITY_LOGIN_MESSAGE =
  "The service is temporarily unavailable. Your credentials were not rejected. Please try again later.";

const STORAGE_KEY = "korvin:database-capacity-outage:v1";
const listeners = new Set<() => void>();
let active = readStoredState();

function readStoredState(): boolean {
  try {
    return typeof sessionStorage !== "undefined" &&
      sessionStorage.getItem(STORAGE_KEY) === "active";
  } catch {
    return false;
  }
}

function persist(next: boolean): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    if (next) sessionStorage.setItem(STORAGE_KEY, "active");
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be disabled; the in-memory circuit still protects this tab.
  }
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function markDatabaseCapacityOutage(): void {
  if (active) return;
  active = true;
  persist(true);
  emit();
}

export function clearDatabaseCapacityOutage(): void {
  if (!active) return;
  active = false;
  persist(false);
  emit();
}

export function isDatabaseCapacityOutageActive(): boolean {
  return active;
}

export function subscribeToDatabaseCapacityOutage(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetDatabaseCapacityOutageForTests(): void {
  active = false;
  persist(false);
  emit();
}
