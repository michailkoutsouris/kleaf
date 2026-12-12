import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { hasTrafficLights, WindowControls } from "@/components/desktop/WindowControls";
import type { KleafDesktop, WindowState } from "@/shared/desktop-contract";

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
  } as unknown as KleafDesktop;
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

  // A frameless window has no menu bar: the view menu's zoom and full screen stay reachable here.
  it("offers zoom and full screen in the application menu and runs them by their menu id", async () => {
    const { api } = fakeDesktop("custom");
    render(<WindowControls api={api} />);

    const user = userEvent.setup();
    for (const name of ["Zoom In", "Zoom Out", "Actual Size", "Toggle Full Screen"]) {
      await user.click(screen.getByRole("button", { name: "Application menu" }));
      await user.click(await screen.findByRole("menuitem", { name: new RegExp(`^${name}`) }));
    }

    expect(vi.mocked(api.menuCommand).mock.calls.map(([id]) => id)).toEqual(["zoom-in", "zoom-out", "reset-zoom", "toggle-full-screen"]);
  });

  it("lists the commands in the native menus' order, File then View, with Quit last", async () => {
    const { api } = fakeDesktop("custom");
    render(<WindowControls api={api} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Application menu" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "New Window", "Open Business File…", "Lock", "Actual Size", "Zoom In", "Zoom Out", "Toggle Full Screen", "Quit",
    ]);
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
