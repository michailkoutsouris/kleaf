import { createAuthClient } from "better-auth/react";
import { twoFactorClient } from "better-auth/client/plugins";
import { organizationClient } from "better-auth/client/plugins";
import { emailOTPClient } from "better-auth/client/plugins";
import { adminClient } from "better-auth/client/plugins";
import { passkeyClient } from "@better-auth/passkey/client";
import { createAccessControl } from "better-auth/plugins/access";

// ─── Mirror the server-side access control/roles for client-side checks ───
const orgStatements = {
  organization: ["update", "delete"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  domainData: ["create", "read", "update", "delete"],
  settings: ["read", "update"],
  dataManagement: ["export", "import", "delete"],
} as const;

const organizationAccessControl = createAccessControl(orgStatements);

const organizationRoles = {
  owner: organizationAccessControl.newRole({
    organization: ["update", "delete"],
    member: ["create", "update", "delete"],
    invitation: ["create", "cancel"],
    domainData: ["create", "read", "update", "delete"],
    settings: ["read", "update"],
    dataManagement: ["export", "import", "delete"],
  }),
  admin: organizationAccessControl.newRole({
    organization: ["update"],
    member: ["create", "update", "delete"],
    invitation: ["create", "cancel"],
    domainData: ["create", "read", "update", "delete"],
    settings: ["read", "update"],
    // Owner-only in UI + server; mirror worker/src/lib/access.ts.
    dataManagement: [],
  }),
  editor: organizationAccessControl.newRole({
    domainData: ["create", "read", "update", "delete"],
    settings: ["read"],
  }),
  viewer: organizationAccessControl.newRole({
    domainData: ["read"],
    settings: ["read"],
  }),
};

export const authClient = createAuthClient({
  // Same-origin in the customer app (window.location.origin = app.lmkorvin.com).
  // The console build runs on console.lmkorvin.com — a different origin with no
  // API — so it sets VITE_AUTH_BASE_URL=https://app.lmkorvin.com to point auth at
  // the shared API. Cross-origin cookies work via the .lmkorvin.com session cookie.
  baseURL: import.meta.env.VITE_AUTH_BASE_URL || window.location.origin,
  fetchOptions: {
    credentials: "include",
  },
  plugins: [
    twoFactorClient(),
    organizationClient({
      ac: organizationAccessControl,
      roles: organizationRoles,
    }),
    passkeyClient(),
    emailOTPClient(),
    // Platform-admin methods (impersonate, listUsers, ban, setRole) — used only by
    // the console; adds typed client methods, inert in the customer app.
    adminClient(),
  ],
});

/**
 * Force the reactive session atom to re-fetch authoritative state from the
 * server.  Call this after any auth mutation that changes user/session state
 * (MFA enable/disable, profile update, session revocation, etc.).
 *
 * Cookie cache is globally disabled on the server, so every getSession() call
 * hits the database — no stale cache bypass needed.
 */
export async function forceSessionRefresh() {
  return await authClient.getSession({ fetchOptions: { throw: false } });
}

const SESSION_INVALIDATION_CHANNEL = "lmkorvin-session";
const SESSION_INVALIDATION_STORAGE_KEY = "lmkorvin:session-invalidated";
const ORGANIZATION_CONTEXT_CHANNEL = "lmkorvin-organization-context";
const ORGANIZATION_CONTEXT_STORAGE_KEY = "lmkorvin:organization-context-changed";
const SESSION_INVALIDATION_TAB_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

type SessionInvalidationMessage = {
  type: "session-invalidated";
  reason: string;
  timestamp: number;
  sourceTabId: string;
};

export type OrganizationContextMessage = {
  type: "organization-context-changed";
  organizationId: string;
  userId: string;
  timestamp: number;
  sourceTabId: string;
};

function publishSessionInvalidation(
  message: SessionInvalidationMessage,
) {
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel(SESSION_INVALIDATION_CHANNEL);
    channel.postMessage(message);
    channel.close();
  }

  if (typeof window !== "undefined") {
    window.localStorage.setItem(
      SESSION_INVALIDATION_STORAGE_KEY,
      JSON.stringify(message),
    );
    window.localStorage.removeItem(SESSION_INVALIDATION_STORAGE_KEY);
  }
}

function parseSessionInvalidationMessage(
  value: unknown,
): SessionInvalidationMessage | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const candidate = value as Partial<SessionInvalidationMessage>;
  if (
    candidate.type !== "session-invalidated" ||
    typeof candidate.reason !== "string" ||
    typeof candidate.timestamp !== "number" ||
    typeof candidate.sourceTabId !== "string"
  ) {
    return null;
  }

  return {
    type: candidate.type,
    reason: candidate.reason,
    timestamp: candidate.timestamp,
    sourceTabId: candidate.sourceTabId,
  };
}

/**
 * Notify other open tabs that their session has been invalidated.
 *
 * This is a same-browser signal only. The authoritative auth state still
 * comes from Better Auth cookie sessions.
 */
export async function notifySessionInvalidation(reason = "session_revoked") {
  try {
    publishSessionInvalidation({
      type: "session-invalidated",
      reason,
      timestamp: Date.now(),
      sourceTabId: SESSION_INVALIDATION_TAB_ID,
    });
  } catch {
    // Best-effort only
  }
}

export function subscribeToSessionInvalidation(
  listener: (message: SessionInvalidationMessage) => void | Promise<void>,
) {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handleMessage = (value: unknown) => {
    const message = parseSessionInvalidationMessage(value);
    if (!message || message.sourceTabId === SESSION_INVALIDATION_TAB_ID) {
      return;
    }
    void listener(message);
  };

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(SESSION_INVALIDATION_CHANNEL);
    channel.addEventListener("message", (event) => {
      handleMessage(event.data);
    });
  }

  const handleStorage = (event: StorageEvent) => {
    if (
      event.key !== SESSION_INVALIDATION_STORAGE_KEY ||
      typeof event.newValue !== "string" ||
      event.newValue.length === 0
    ) {
      return;
    }

    try {
      handleMessage(JSON.parse(event.newValue));
    } catch {
      // Ignore malformed payloads.
    }
  };

  window.addEventListener("storage", handleStorage);

  return () => {
    channel?.close();
    window.removeEventListener("storage", handleStorage);
  };
}

function parseOrganizationContextMessage(
  value: unknown,
): OrganizationContextMessage | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const candidate = value as Partial<OrganizationContextMessage>;
  if (
    candidate.type !== "organization-context-changed" ||
    typeof candidate.organizationId !== "string" ||
    candidate.organizationId.length === 0 ||
    typeof candidate.userId !== "string" ||
    candidate.userId.length === 0 ||
    typeof candidate.timestamp !== "number" ||
    typeof candidate.sourceTabId !== "string"
  ) {
    return null;
  }

  return candidate as OrganizationContextMessage;
}

/**
 * Broadcast an authoritative Better Auth organization change to sibling tabs.
 * The message contains identifiers only; each receiver refreshes its own session
 * and cache instead of trusting state copied from another tab.
 */
export function notifyOrganizationContextChange(
  organizationId: string,
  userId: string,
) {
  const message: OrganizationContextMessage = {
    type: "organization-context-changed",
    organizationId,
    userId,
    timestamp: Date.now(),
    sourceTabId: SESSION_INVALIDATION_TAB_ID,
  };

  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel(ORGANIZATION_CONTEXT_CHANNEL);
    channel.postMessage(message);
    channel.close();
  }

  if (typeof window !== "undefined") {
    window.localStorage.setItem(
      ORGANIZATION_CONTEXT_STORAGE_KEY,
      JSON.stringify(message),
    );
    window.localStorage.removeItem(ORGANIZATION_CONTEXT_STORAGE_KEY);
  }
}

export function subscribeToOrganizationContextChange(
  listener: (message: OrganizationContextMessage) => void | Promise<void>,
) {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handleMessage = (value: unknown) => {
    const message = parseOrganizationContextMessage(value);
    if (!message || message.sourceTabId === SESSION_INVALIDATION_TAB_ID) {
      return;
    }
    void listener(message);
  };

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(ORGANIZATION_CONTEXT_CHANNEL);
    channel.addEventListener("message", (event) => handleMessage(event.data));
  }

  const handleStorage = (event: StorageEvent) => {
    if (
      event.key !== ORGANIZATION_CONTEXT_STORAGE_KEY ||
      typeof event.newValue !== "string" ||
      event.newValue.length === 0
    ) {
      return;
    }
    try {
      handleMessage(JSON.parse(event.newValue));
    } catch {
      // Ignore malformed cross-tab payloads.
    }
  };

  window.addEventListener("storage", handleStorage);
  return () => {
    channel?.close();
    window.removeEventListener("storage", handleStorage);
  };
}

// Re-export commonly used methods for convenience
export const {
  useSession,
  emailOtp,
} = authClient;
