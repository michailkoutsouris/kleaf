import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("better-auth/react", () => ({
  createAuthClient: () => ({
    signIn: { email: vi.fn() },
    signUp: vi.fn(),
    signOut: vi.fn(),
    useSession: vi.fn(),
    getSession: vi.fn(),
    twoFactor: {},
    organization: {},
    passkey: {},
    emailOtp: {},
    changePassword: vi.fn(),
    listSessions: vi.fn(),
    revokeSession: vi.fn(),
    revokeOtherSessions: vi.fn(),
  }),
}));

vi.mock("better-auth/client/plugins", () => ({
  twoFactorClient: () => ({}),
  organizationClient: () => ({}),
  emailOTPClient: () => ({}),
  adminClient: () => ({}),
}));

vi.mock("@better-auth/passkey/client", () => ({
  passkeyClient: () => ({}),
}));

vi.mock("better-auth/plugins/access", () => ({
  createAccessControl: () => ({
    newRole: (statements: unknown) => statements,
  }),
}));

import {
  subscribeToOrganizationContextChange,
  subscribeToSessionInvalidation,
} from "@/lib/auth-client";

describe("auth-client session invalidation", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("reacts to storage invalidation messages from another tab", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToSessionInvalidation(listener);

    const payload = {
      type: "session-invalidated" as const,
      reason: "session_revoked",
      timestamp: Date.now(),
      sourceTabId: "other-tab",
    };

    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "lmkorvin:session-invalidated",
        newValue: JSON.stringify(payload),
      }),
    );

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(payload);

    unsubscribe();
  });

  it("reacts to organization changes from another tab", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToOrganizationContextChange(listener);
    const payload = {
      type: "organization-context-changed" as const,
      organizationId: "org-2",
      userId: "user-1",
      timestamp: Date.now(),
      sourceTabId: "other-tab",
    };

    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "lmkorvin:organization-context-changed",
        newValue: JSON.stringify(payload),
      }),
    );

    expect(listener).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledWith(payload);
    unsubscribe();
  });
});
