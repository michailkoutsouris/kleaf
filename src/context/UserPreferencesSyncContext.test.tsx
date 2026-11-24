import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage, t } from "@/lib/i18n";

const rpcMutationMock = vi.fn();

let offlineSnapshot = {
  user: {
    baUserId: "user-1",
    email: "user@example.com",
    avatarUrl: null,
    firstName: "Test",
    lastName: "User",
    theme: "light",
    language: "en",
    borderRadius: "rounded",
  },
  organization: null,
  organizations: [],
  activeOrganizationId: "org-1",
  hasOrganization: false,
  cachedAt: 1,
};

const authState = {
  user: offlineSnapshot.user,
  isAuthenticated: true,
};

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => authState,
}));

vi.mock("@/lib/rpc-client", () => ({
  rpcApi: new Proxy(
    {},
    {
      get: (_t, moduleName: string) =>
        new Proxy(
          {},
          { get: (_m, fnName: string) => `${moduleName}.${String(fnName)}` },
        ),
    },
  ),
  rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  createClientMutationId: () => "cmid-test",
}));

vi.mock("@/lib/offline-auth-cache", () => ({
  readOfflineAuthSnapshot: () => offlineSnapshot,
  writeOfflineAuthSnapshot: (nextSnapshot: typeof offlineSnapshot) => {
    offlineSnapshot = nextSnapshot;
  },
}));

import {
  UserPreferencesSyncProvider,
  useUserPreferencesSync,
} from "@/context/UserPreferencesSyncContext";

function deferredResult<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

let mountCount = 0;
let shellMountCount = 0;

function TestConsumer() {
  const {
    theme,
    language,
    borderRadius,
    setThemePreference,
    setLanguagePreference,
    setBorderRadiusPreference,
  } = useUserPreferencesSync();

  useEffect(() => {
    mountCount += 1;
  }, []);

  return (
    <div>
      <div data-testid="theme">{theme}</div>
      <div data-testid="language">{language}</div>
      <div data-testid="borderRadius">{borderRadius}</div>
      <div data-testid="translated-theme">{t("Theme")}</div>
      <button
        type="button"
        onClick={() => {
          void setThemePreference("dark");
        }}
      >
        Set dark
      </button>
      <button
        type="button"
        onClick={() => {
          void setBorderRadiusPreference("sharp");
        }}
      >
        Set sharp
      </button>
      <button
        type="button"
        onClick={() => {
          void setBorderRadiusPreference("rounded");
        }}
      >
        Set rounded
      </button>
      <button
        type="button"
        onClick={() => {
          void setLanguagePreference("el");
        }}
      >
        Set Greek
      </button>
    </div>
  );
}

function RoutedLikeContent() {
  useEffect(() => {
    shellMountCount += 1;
  }, []);

  return <div data-testid="shell-translated-theme">{t("Theme")}</div>;
}

function PreferenceAwareShell() {
  useUserPreferencesSync();
  return <RoutedLikeContent />;
}

describe("UserPreferencesSyncProvider", () => {
  beforeEach(() => {
    setLanguage("en");
    rpcMutationMock.mockReset().mockResolvedValue({
      theme: "light",
      language: "en",
      borderRadius: "rounded",
      version: 1,
      updatedAt: 100,
    });
    offlineSnapshot = {
      user: {
        baUserId: "user-1",
        email: "user@example.com",
        avatarUrl: null,
        firstName: "Test",
        lastName: "User",
        theme: "light",
        language: "en",
        borderRadius: "rounded",
      },
      organization: null,
      organizations: [],
      activeOrganizationId: "org-1",
      hasOrganization: false,
      cachedAt: 1,
    };
    authState.user = offlineSnapshot.user;
    authState.isAuthenticated = true;
    mountCount = 0;
    shellMountCount = 0;
    document.documentElement.classList.remove("dark");
    document.documentElement.classList.remove("sharp");
    // applyVisualPreferences refreshes this cache on every apply; clear it so
    // one test's writes can't leak into another's boot-time hydration.
    window.localStorage.removeItem("korvin:visual-preferences");
  });

  it("applies the first theme change immediately before the mutation resolves", async () => {
    const user = userEvent.setup();
    const pendingMutation = deferredResult<unknown>();
    rpcMutationMock.mockReturnValueOnce(pendingMutation.promise);

    render(
      <UserPreferencesSyncProvider>
        <TestConsumer />
      </UserPreferencesSyncProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Set dark" }));

    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    pendingMutation.resolve(null);
    await waitFor(() => {
      expect(rpcMutationMock).toHaveBeenCalledWith(
        "profiles.updatePreferences",
        expect.objectContaining({ theme: "dark", clientMutationId: "cmid-test" }),
      );
    });
  });

  it("preserves the latest local theme and border radius when earlier writes resolve", async () => {
    const user = userEvent.setup();
    const themeMutation = deferredResult<unknown>();
    const borderMutation = deferredResult<unknown>();

    rpcMutationMock
      .mockReturnValueOnce(themeMutation.promise)
      .mockReturnValueOnce(borderMutation.promise);

    render(
      <UserPreferencesSyncProvider>
        <TestConsumer />
      </UserPreferencesSyncProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Set dark" }));
    await user.click(screen.getByRole("button", { name: "Set sharp" }));

    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    expect(screen.getByTestId("borderRadius")).toHaveTextContent("sharp");

    themeMutation.resolve({
      theme: "dark",
      language: "en",
      borderRadius: "rounded",
      version: 2,
      updatedAt: 200,
    });

    await waitFor(() => {
      expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    });
    // The stale server row from the earlier theme write must not clobber the
    // newer local border-radius change.
    expect(screen.getByTestId("borderRadius")).toHaveTextContent("sharp");

    borderMutation.resolve(null);
  });

  it("rerenders translated content on language change without remounting the subtree", async () => {
    const user = userEvent.setup();
    const languageMutation = deferredResult<unknown>();
    rpcMutationMock.mockReturnValueOnce(languageMutation.promise);

    render(
      <UserPreferencesSyncProvider>
        <TestConsumer />
      </UserPreferencesSyncProvider>,
    );

    expect(screen.getByTestId("translated-theme")).toHaveTextContent("Theme");
    expect(mountCount).toBe(1);

    await user.click(screen.getByRole("button", { name: "Set Greek" }));

    expect(screen.getByTestId("language")).toHaveTextContent("el");
    expect(screen.getByTestId("translated-theme")).toHaveTextContent("Θέμα");
    expect(mountCount).toBe(1);

    languageMutation.resolve(null);
  });

  it("keeps the local change when the server write fails (queued for retry)", async () => {
    const user = userEvent.setup();
    rpcMutationMock.mockRejectedValueOnce(new Error("offline"));

    render(
      <UserPreferencesSyncProvider>
        <TestConsumer />
      </UserPreferencesSyncProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Set dark" }));

    // Local state is committed immediately regardless of the server outcome.
    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    await waitFor(() => {
      expect(rpcMutationMock).toHaveBeenCalled();
    });
    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
  });

  it("applies the stored theme and language to the document on login", async () => {
    // Regression: an in-SPA login seeds React state from the stored
    // preferences but previously passed `applyToDocument: false`, so the DOM
    // kept the logged-out boot values until the user toggled the preference
    // away and back by hand.
    // Model the real logged-out boot: the index.html script applied the
    // boot cache (light/en) to the DOM, and the snapshot hydrates from that
    // same cache — cache, DOM and i18n all agree on light/en.
    window.localStorage.setItem(
      "korvin:visual-preferences",
      JSON.stringify({
        userId: null,
        theme: "light",
        language: "en",
        borderRadius: "rounded",
        updatedAt: 1,
      }),
    );
    offlineSnapshot.user = {
      ...offlineSnapshot.user,
      theme: "dark",
      language: "el",
    };
    authState.user = null as unknown as typeof offlineSnapshot.user;
    authState.isAuthenticated = false;

    const { rerender } = render(
      <UserPreferencesSyncProvider>
        <TestConsumer />
      </UserPreferencesSyncProvider>,
    );

    // Logged out: defaults, no dark class.
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    // Log in — the auth user (and offline snapshot) carry dark/el.
    authState.user = offlineSnapshot.user;
    authState.isAuthenticated = true;
    rerender(
      <UserPreferencesSyncProvider>
        <TestConsumer />
      </UserPreferencesSyncProvider>,
    );

    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });
    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    expect(screen.getByTestId("language")).toHaveTextContent("el");
    // The language module itself must switch too (drives every t() call).
    expect(screen.getByTestId("translated-theme")).toHaveTextContent("Θέμα");
    // Seeding reflects stored state — it must not write anything back.
    expect(rpcMutationMock).not.toHaveBeenCalled();
  });

  it("rerenders routed content dynamically when the app shell consumes preference context", async () => {
    const user = userEvent.setup();
    const languageMutation = deferredResult<unknown>();
    rpcMutationMock.mockReturnValueOnce(languageMutation.promise);

    render(
      <UserPreferencesSyncProvider>
        <>
          <TestConsumer />
          <PreferenceAwareShell />
        </>
      </UserPreferencesSyncProvider>,
    );

    expect(screen.getByTestId("shell-translated-theme")).toHaveTextContent("Theme");
    expect(shellMountCount).toBe(1);

    await user.click(screen.getByRole("button", { name: "Set Greek" }));

    expect(screen.getByTestId("shell-translated-theme")).toHaveTextContent("Θέμα");
    expect(shellMountCount).toBe(1);

    languageMutation.resolve(null);
  });
});
