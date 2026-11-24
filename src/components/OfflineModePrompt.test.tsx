import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import OfflineModePrompt from "@/components/OfflineModePrompt";

const reloadWithLoader = vi.fn().mockResolvedValue(undefined);
const originalOnLine = navigator.onLine;

vi.mock("@/context/UniversalLoaderContext", () => ({
  useUniversalLoader: () => ({
    reloadWithLoader,
  }),
}));

function setNavigatorOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value,
  });
}

describe("OfflineModePrompt", () => {
  beforeEach(() => {
    setNavigatorOnline(true);
  });

  afterEach(() => {
    setNavigatorOnline(originalOnLine);
    reloadWithLoader.mockClear();
    vi.restoreAllMocks();
  });

  it("does not show while the browser is online", () => {
    render(<OfflineModePrompt />);

    expect(screen.queryByText("Connection lost")).not.toBeInTheDocument();
  });

  it("shows the force dialog while offline", () => {
    setNavigatorOnline(false);

    render(<OfflineModePrompt />);

    expect(screen.getByText("Connection lost")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Business changes cannot be saved while offline. Reconnect before creating, editing, or deleting records.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go offline" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh now" })).toBeInTheDocument();
  });

  it("lets the user continue offline until connectivity returns", () => {
    setNavigatorOnline(false);

    render(<OfflineModePrompt />);

    fireEvent.click(screen.getByRole("button", { name: "Go offline" }));
    expect(screen.queryByText("Connection lost")).not.toBeInTheDocument();

    act(() => {
      setNavigatorOnline(true);
      window.dispatchEvent(new Event("online"));
    });
    act(() => {
      setNavigatorOnline(false);
      window.dispatchEvent(new Event("offline"));
    });

    expect(screen.getByText("Connection lost")).toBeInTheDocument();
  });

  it("reloads through the universal loader", async () => {
    setNavigatorOnline(false);

    render(<OfflineModePrompt />);

    fireEvent.click(screen.getByRole("button", { name: "Refresh now" }));

    expect(reloadWithLoader).toHaveBeenCalledWith("reload-boundary");
  });
});
