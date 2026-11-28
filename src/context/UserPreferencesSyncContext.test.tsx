import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage, t } from "@/lib/i18n";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

import {
  UserPreferencesSyncProvider,
  useUserPreferencesSync,
} from "@/context/UserPreferencesSyncContext";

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
      <div data-testid="translated-theme">{t("Settings")}</div>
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

  return <div data-testid="shell-translated-theme">{t("Settings")}</div>;
}

function PreferenceAwareShell() {
  useUserPreferencesSync();
  return <RoutedLikeContent />;
}

describe("UserPreferencesSyncProvider", () => {
  beforeEach(() => {
    setLanguage("en");
    fetchMock.mockReset();
    mountCount = 0;
    shellMountCount = 0;
    document.documentElement.classList.remove("dark");
    document.documentElement.classList.remove("sharp");
    // applyVisualPreferences refreshes this cache on every apply; clear it so
    // one test's writes can't leak into another's boot-time hydration.
    window.localStorage.removeItem("korvin:visual-preferences");
  });

  it("applies a change at once and remembers it on this computer, with no server write", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <UserPreferencesSyncProvider>
        <TestConsumer />
      </UserPreferencesSyncProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Set dark" }));
    await user.click(screen.getByRole("button", { name: "Set sharp" }));

    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.classList.contains("sharp")).toBe(true);
    unmount();

    // A reload starts from the remembered preferences.
    render(
      <UserPreferencesSyncProvider>
        <TestConsumer />
      </UserPreferencesSyncProvider>,
    );
    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    expect(screen.getByTestId("borderRadius")).toHaveTextContent("sharp");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rerenders translated content on language change without remounting the subtree", async () => {
    const user = userEvent.setup();

    render(
      <UserPreferencesSyncProvider>
        <TestConsumer />
      </UserPreferencesSyncProvider>,
    );

    expect(screen.getByTestId("translated-theme")).toHaveTextContent("Settings");
    expect(mountCount).toBe(1);

    await user.click(screen.getByRole("button", { name: "Set Greek" }));

    expect(screen.getByTestId("language")).toHaveTextContent("el");
    expect(screen.getByTestId("translated-theme")).toHaveTextContent("Ρυθμίσεις");
    expect(mountCount).toBe(1);
  });

  it("rerenders routed content dynamically when the app shell consumes preference context", async () => {
    const user = userEvent.setup();

    render(
      <UserPreferencesSyncProvider>
        <>
          <TestConsumer />
          <PreferenceAwareShell />
        </>
      </UserPreferencesSyncProvider>,
    );

    expect(screen.getByTestId("shell-translated-theme")).toHaveTextContent("Settings");
    expect(shellMountCount).toBe(1);

    await user.click(screen.getByRole("button", { name: "Set Greek" }));

    expect(screen.getByTestId("shell-translated-theme")).toHaveTextContent("Ρυθμίσεις");
    expect(shellMountCount).toBe(1);
  });
});
