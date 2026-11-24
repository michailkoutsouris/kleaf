import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/i18n";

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
  logout: vi.fn().mockResolvedValue(undefined),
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

vi.mock("@/components/NotificationCenter", () => ({
  NotificationCenter: () => null,
  useInvitationCount: () => 0,
}));

vi.mock("@/components/UserAvatar", () => ({
  UserAvatar: () => <div data-testid="user-avatar" />,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({
    toast: vi.fn(),
  }),
}));

import { UserPreferencesSyncProvider } from "@/context/UserPreferencesSyncContext";
import SidebarUserPopup from "@/components/SidebarUserPopup";

function deferredResult<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

describe("SidebarUserPopup", () => {
  beforeEach(() => {
    setLanguage("en");
    rpcMutationMock.mockReset().mockResolvedValue({
      theme: "light",
      language: "en",
      borderRadius: "rounded",
      version: 1,
      updatedAt: 100,
    });
    authState.logout.mockClear();
    document.documentElement.classList.remove("dark");
    document.documentElement.classList.remove("sharp");
  });

  it("keeps the menu open and locks all preference toggles until the pending write settles", async () => {
    const user = userEvent.setup();
    const themeMutation = deferredResult<unknown>();

    rpcMutationMock.mockReturnValueOnce(themeMutation.promise);

    render(
      <MemoryRouter>
        <UserPreferencesSyncProvider>
          <SidebarUserPopup collapsed={false} />
        </UserPreferencesSyncProvider>
      </MemoryRouter>,
    );

    await user.click(screen.getByLabelText("Open user menu"));

    const darkModeButton = await screen.findByLabelText("Dark mode");
    await user.click(darkModeButton);

    expect(screen.getByLabelText("Dark mode")).toBeInTheDocument();
    expect(screen.getByLabelText("Dark mode").className).toContain(
      "bg-background",
    );
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(screen.getByLabelText("Light mode")).toBeDisabled();
    expect(screen.getByLabelText("System theme")).toBeDisabled();
    expect(screen.getByLabelText("Dark mode")).toBeDisabled();
    expect(screen.getByLabelText("Rounded corners")).toBeDisabled();
    expect(screen.getByLabelText("Sharp corners")).toBeDisabled();

    await user.click(screen.getByLabelText("Sharp corners"));

    expect(screen.getByLabelText("Dark mode").className).toContain(
      "bg-background",
    );
    expect(screen.getByLabelText("Sharp corners").className).not.toContain(
      "bg-background",
    );
    expect(document.documentElement.classList.contains("sharp")).toBe(false);
    expect(rpcMutationMock).toHaveBeenCalledTimes(1);

    themeMutation.resolve({
      theme: "dark",
      language: "en",
      borderRadius: "rounded",
      version: 2,
      updatedAt: 200,
    });

    await waitFor(() => {
      expect(screen.getByLabelText("Sharp corners")).not.toBeDisabled();
    });
  });

  it("delegates notification opening when a parent handler is provided", async () => {
    const user = userEvent.setup();
    const handleNotificationOpen = vi.fn();

    render(
      <MemoryRouter>
        <UserPreferencesSyncProvider>
          <SidebarUserPopup
            collapsed
            onNotificationOpen={handleNotificationOpen}
          />
        </UserPreferencesSyncProvider>
      </MemoryRouter>,
    );

    await user.click(screen.getByLabelText("Notifications"));

    expect(handleNotificationOpen).toHaveBeenCalledTimes(1);
  });
});
