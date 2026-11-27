import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { hasTrafficLights, WindowControls } from "@/components/desktop/WindowControls";
import type { KorvinDesktop, WindowState } from "@/lib/desktop";

function fakeDesktop(controls: "native" | "custom", platform = "win32") {
  let notify: (state: WindowState) => void = () => {};
  const api = {
    windowChrome: { platform, controls },
    windowState: vi.fn(async () => ({ maximized: false, fullScreen: false })),
    windowControl: vi.fn(async () => {}),
    menuCommand: vi.fn(async () => {}),
    onWindowState: vi.fn((callback: (state: WindowState) => void) => {
      notify = callback;
      return () => {};
    }),
  } as unknown as KorvinDesktop;
  return { api, setState: (state: WindowState) => act(() => notify(state)) };
}

describe("WindowControls", () => {
  it("draws nothing where the OS draws the window buttons", () => {
    const { api } = fakeDesktop("native", "darwin");
    const { container } = render(<WindowControls api={api} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("draws named minimise, maximise and close buttons and sends each to the shell", async () => {
    const { api } = fakeDesktop("custom");
    render(<WindowControls api={api} />);

    fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
    fireEvent.click(screen.getByRole("button", { name: "Maximize" }));
    fireEvent.click(screen.getByRole("button", { name: "Close window" }));

    expect(vi.mocked(api.windowControl).mock.calls.map(([command]) => command)).toEqual(["minimize", "toggle-maximize", "close"]);
    expect(screen.getByRole("button", { name: "Application menu" })).toBeInTheDocument();
  });

  it("offers Restore in place of Maximize while the window is maximised or full screen", async () => {
    const { api, setState } = fakeDesktop("custom");
    render(<WindowControls api={api} />);

    setState({ maximized: true, fullScreen: false });
    expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Maximize" })).toBeNull();

    setState({ maximized: false, fullScreen: false });
    expect(screen.getByRole("button", { name: "Maximize" })).toBeInTheDocument();
  });

  it("leaves room for the traffic lights only on macOS, and not in full screen", () => {
    const mac = fakeDesktop("native", "darwin").api;
    expect(hasTrafficLights(mac, { maximized: false, fullScreen: false })).toBe(true);
    expect(hasTrafficLights(mac, { maximized: false, fullScreen: true })).toBe(false);
    expect(hasTrafficLights(fakeDesktop("custom").api, { maximized: false, fullScreen: false })).toBe(false);
    expect(hasTrafficLights(undefined, { maximized: false, fullScreen: false })).toBe(false);
  });
});
