import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  UniversalLoaderProvider,
  useUniversalLoader,
} from "@/context/UniversalLoaderContext";

const TestHarness = () => {
  const { active, showLoader, hideLoader, reloadWithLoader } = useUniversalLoader();

  return (
    <div>
      <div data-testid="active-state">{active ? "active" : "idle"}</div>
      <button type="button" onClick={() => showLoader("navigation")}>show navigation</button>
      <button type="button" onClick={() => showLoader("reload-boundary")}>show reload</button>
      <button type="button" onClick={() => hideLoader("navigation")}>hide navigation</button>
      <button type="button" onClick={() => hideLoader("reload-boundary")}>hide reload</button>
      <button type="button" onClick={() => void reloadWithLoader()}>reload</button>
    </div>
  );
};

describe("UniversalLoaderProvider", () => {
  let requestAnimationFrameSpy: ReturnType<typeof vi.spyOn> | undefined;

  beforeEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    document.body.style.touchAction = "";
    document.documentElement.removeAttribute("data-theme-transition");

    requestAnimationFrameSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((callback: FrameRequestCallback) => {
        const callIndex = requestAnimationFrameSpy?.mock.calls.length ?? 0;
        if (callIndex === 1) {
          callback(performance.now());
        }
        return callIndex;
      });
    window.history.replaceState({}, "", "/dashboard?foo=bar#stats");
  });

  afterEach(() => {
    requestAnimationFrameSpy?.mockRestore();
  });

  it("keeps loader active until all reasons are cleared", async () => {
    const user = userEvent.setup();

    render(
      <UniversalLoaderProvider>
        <TestHarness />
      </UniversalLoaderProvider>,
    );

    expect(screen.getByTestId("active-state")).toHaveTextContent("idle");

    await user.click(screen.getByRole("button", { name: "show navigation" }));
    expect(screen.getByTestId("active-state")).toHaveTextContent("active");
    expect(document.querySelector("[data-loading-spinner]")).toBeInTheDocument();
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("hidden");

    await user.click(screen.getByRole("button", { name: "show reload" }));
    await user.click(screen.getByRole("button", { name: "hide navigation" }));
    expect(screen.getByTestId("active-state")).toHaveTextContent("active");

    await user.click(screen.getByRole("button", { name: "hide reload" }));
    expect(screen.getByTestId("active-state")).toHaveTextContent("idle");
  });

  it("sets theme transition flag and waits for animation frames before reload", async () => {
    const user = userEvent.setup();

    render(
      <UniversalLoaderProvider>
        <TestHarness />
      </UniversalLoaderProvider>,
    );

    await user.click(screen.getByRole("button", { name: "reload" }));

    expect(document.documentElement.getAttribute("data-theme-transition")).toBe(
      "true",
    );
    expect(screen.getByTestId("active-state")).toHaveTextContent("active");

    await waitFor(() => {
      expect(requestAnimationFrameSpy).toHaveBeenCalledTimes(2);
    });
  });
});
