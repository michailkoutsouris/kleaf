import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthProvider, useAuth } from "@/context/AuthContext";
import {
  DATABASE_CAPACITY_LOGIN_MESSAGE,
  isDatabaseCapacityOutageActive,
  resetDatabaseCapacityOutageForTests,
} from "@/lib/database-capacity";

const signInEmailMock = vi.fn();
const signOutMock = vi.fn();
const forceSessionRefreshMock = vi.fn();
const convexQueryMock = vi.fn();
const convexMutationMock = vi.fn();
const useSessionMock = vi.fn();
const navigateMock = vi.fn();
const sessionState = {
  data: null as { user?: { id: string } } | null,
  isPending: false,
};

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: {
      email: (...args: unknown[]) => signInEmailMock(...args),
    },
    signOut: (...args: unknown[]) => signOutMock(...args),
  },
  useSession: () => useSessionMock(),
  forceSessionRefresh: (...args: unknown[]) => forceSessionRefreshMock(...args),
  notifyOrganizationContextChange: vi.fn(),
  notifySessionInvalidation: vi.fn(),
  subscribeToOrganizationContextChange: vi.fn(() => () => {}),
  subscribeToSessionInvalidation: vi.fn(() => () => {}),
}));

vi.mock("@/context/UniversalLoaderContext", () => ({
  useUniversalLoader: () => ({
    showLoader: vi.fn(),
    hideLoader: vi.fn(),
  }),
}));

vi.mock("@/lib/rpc-client", () => ({
  RpcAuthUnavailableError: class RpcAuthUnavailableError extends Error {},
  abortRpcOrganizationScope: vi.fn(),
  setRpcScopeContext: vi.fn(),
  rpcApi: {
    profiles: {
      getBootstrap: "profiles.getBootstrap",
      updateOwnAvatar: "profiles.updateOwnAvatar",
    },
  },
  rpcQuery: (...args: unknown[]) => convexQueryMock(...args),
  rpcMutation: (...args: unknown[]) => convexMutationMock(...args),
  isRpcConfigured: true,
}));

vi.mock("@/lib/request-timeout", () => ({
  withRequestTimeout: async <T,>(promise: Promise<T>) => promise,
  toUserFacingRequestError: (error: unknown, fallback = "Unknown error") =>
    error instanceof Error ? error.message : fallback,
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>(
    "react-router-dom",
  );
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

const bootstrapProfile = {
  userId: "ba-user-1",
  email: "user@example.com",
  first_name: "Alex",
  last_name: "User",
  language: "el",
  theme: "light",
  borderRadius: "rounded",
  hasOrganization: false,
  organizations: [],
};

describe("AuthContext login flow", () => {
  beforeEach(() => {
    signInEmailMock.mockReset();
    signOutMock.mockReset();
    forceSessionRefreshMock.mockReset().mockResolvedValue(null);
    convexQueryMock.mockReset().mockResolvedValue(bootstrapProfile);
    convexMutationMock.mockReset().mockResolvedValue(null);
    sessionState.data = null;
    sessionState.isPending = false;
    useSessionMock.mockReset().mockImplementation(() => sessionState);
    navigateMock.mockReset();
    resetDatabaseCapacityOutageForTests();
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <AuthProvider>{children}</AuthProvider>
    </MemoryRouter>
  );

  it("completes normal login without throwing a t() runtime error", async () => {
    signInEmailMock.mockResolvedValue({ error: null, data: {} });

    const { result } = renderHook(() => useAuth(), { wrapper });

    let response;
    await act(async () => {
      response = await result.current.login("user@example.com", "secret");
    });

    expect(response).toEqual({ success: true });
    expect(signInEmailMock).toHaveBeenCalledWith({
      email: "user@example.com",
      password: "secret",
      fetchOptions: undefined,
    });
  });

  it("does not refetch bootstrap immediately when the session atom catches up after login", async () => {
    signInEmailMock.mockResolvedValue({ error: null, data: {} });

    const { result, rerender } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.login("user@example.com", "secret");
    });

    expect(convexQueryMock).toHaveBeenCalledTimes(1);

    sessionState.data = { user: { id: "ba-user-1" } };
    rerender();

    await act(async () => {
      await Promise.resolve();
    });

    expect(convexQueryMock).toHaveBeenCalledTimes(1);
  });

  it("returns requireMFA when Better Auth requests two-factor verification", async () => {
    signInEmailMock.mockResolvedValue({
      error: null,
      data: { twoFactorRedirect: true },
    });

    const { result } = renderHook(() => useAuth(), { wrapper });

    let response;
    await act(async () => {
      response = await result.current.login("user@example.com", "secret");
    });

    expect(response).toEqual({ requireMFA: true });
  });

  it("still returns a normal credentials error for failed login attempts", async () => {
    signInEmailMock.mockResolvedValue({
      error: { message: "Invalid credentials", code: "invalid_credentials" },
    });

    const { result } = renderHook(() => useAuth(), { wrapper });

    let response;
    await act(async () => {
      response = await result.current.login("user@example.com", "wrong-password");
    });

    expect(response).toEqual({ error: "Invalid credentials" });
  });

  it("distinguishes service capacity from rejected credentials", async () => {
    signInEmailMock.mockResolvedValue({
      error: {
        message:
          "The service is temporarily unavailable because database capacity has been reached. Please try again later.",
        code: "DATABASE_CAPACITY_EXHAUSTED",
      },
    });

    const { result } = renderHook(() => useAuth(), { wrapper });
    let response;
    await act(async () => {
      response = await result.current.login("user@example.com", "secret");
    });

    expect(response).toEqual({ error: DATABASE_CAPACITY_LOGIN_MESSAGE });
    expect(isDatabaseCapacityOutageActive()).toBe(true);
  });

  it("keeps the authenticated route state during background session revalidation", async () => {
    sessionState.data = { user: { id: "ba-user-1" } };

    const { result, rerender } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.authResolution).toBe("authenticated");
    });
    expect(result.current.isAuthenticated).toBe(true);

    sessionState.data = null;
    sessionState.isPending = true;

    rerender();

    expect(result.current.authResolution).toBe("authenticated");
    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it("updates the user avatar immediately after saving a profile avatar", async () => {
    sessionState.data = { user: { id: "ba-user-1" } };
    convexQueryMock
      .mockReset()
      .mockResolvedValueOnce({
        ...bootstrapProfile,
        avatarUrl: "https://cdn.example.com/original-avatar.png",
      })
      .mockImplementation(() => new Promise(() => {}));
    convexMutationMock.mockResolvedValueOnce({
      avatarUrl: "https://cdn.example.com/new-avatar.png",
    });

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.user?.avatarUrl).toBe(
        "https://cdn.example.com/original-avatar.png",
      );
    });

    let response;
    await act(async () => {
      response = await result.current.updateAvatar("storage-id-1");
    });

    expect(response).toEqual({ success: true });
    expect(convexMutationMock).toHaveBeenCalledWith(
      "profiles.updateOwnAvatar",
      { storageId: "storage-id-1" },
    );
    expect(result.current.user?.avatarUrl).toBe(
      "https://cdn.example.com/new-avatar.png",
    );
  });

  it("clears the user avatar immediately after removing a profile avatar", async () => {
    sessionState.data = { user: { id: "ba-user-1" } };
    convexQueryMock
      .mockReset()
      .mockResolvedValueOnce({
        ...bootstrapProfile,
        avatarUrl: "https://cdn.example.com/original-avatar.png",
      })
      .mockImplementation(() => new Promise(() => {}));
    convexMutationMock.mockResolvedValueOnce({ avatarUrl: null });

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.user?.avatarUrl).toBe(
        "https://cdn.example.com/original-avatar.png",
      );
    });

    let response;
    await act(async () => {
      response = await result.current.updateAvatar(null);
    });

    expect(response).toEqual({ success: true });
    expect(convexMutationMock).toHaveBeenCalledWith(
      "profiles.updateOwnAvatar",
      { storageId: null },
    );
    expect(result.current.user?.avatarUrl).toBeNull();
  });
});
