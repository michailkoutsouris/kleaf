import { describe, expect, it, vi } from "vitest";

import { frameOptions, isMenuCommand, isWindowCommand, runWindowCommand, TRAFFIC_LIGHT_POSITION, windowControls, windowState } from "./window-chrome";

const fakeWindow = (state: { maximized?: boolean; fullScreen?: boolean } = {}) => ({
  minimize: vi.fn(),
  maximize: vi.fn(),
  unmaximize: vi.fn(),
  close: vi.fn(),
  setFullScreen: vi.fn(),
  isMaximized: () => state.maximized ?? false,
  isFullScreen: () => state.fullScreen ?? false,
});

describe("the frameless window", () => {
  it("leaves the window buttons to macOS and draws them everywhere else", () => {
    expect(windowControls("darwin")).toBe("native");
    expect(windowControls("win32")).toBe("custom");
    expect(windowControls("linux")).toBe("custom");
  });

  it("lets the tests draw the top bar's own buttons on macOS", () => {
    expect(windowControls("darwin", "custom")).toBe("custom");
    expect(windowControls("darwin", "anything else")).toBe("native");
  });

  it("has no native title bar with either kind of buttons", () => {
    expect(frameOptions("native")).toEqual({ titleBarStyle: "hidden", trafficLightPosition: TRAFFIC_LIGHT_POSITION });
    expect(frameOptions("custom")).toEqual({ frame: false });
  });

  it("runs minimise and close as asked", () => {
    const win = fakeWindow();
    runWindowCommand(win, "minimize");
    runWindowCommand(win, "close");
    expect(win.minimize).toHaveBeenCalledOnce();
    expect(win.close).toHaveBeenCalledOnce();
  });

  it("maximises a normal window and restores a maximised or full-screen one", () => {
    const normal = fakeWindow();
    runWindowCommand(normal, "toggle-maximize");
    expect(normal.maximize).toHaveBeenCalledOnce();

    const maximized = fakeWindow({ maximized: true });
    runWindowCommand(maximized, "toggle-maximize");
    expect(maximized.unmaximize).toHaveBeenCalledOnce();
    expect(maximized.maximize).not.toHaveBeenCalled();

    const fullScreen = fakeWindow({ fullScreen: true, maximized: true });
    runWindowCommand(fullScreen, "toggle-maximize");
    expect(fullScreen.setFullScreen).toHaveBeenCalledWith(false);
    expect(fullScreen.unmaximize).not.toHaveBeenCalled();
  });

  it("reports the state the top bar draws", () => {
    expect(windowState(fakeWindow({ maximized: true }))).toEqual({ maximized: true, fullScreen: false });
  });

  it("refuses a command a page made up", () => {
    expect(isWindowCommand("close")).toBe(true);
    expect(isWindowCommand("destroy")).toBe(false);
    expect(isMenuCommand("lock")).toBe(true);
    expect(isMenuCommand("toggle-full-screen")).toBe(true);
    expect(isMenuCommand("toggleDevTools")).toBe(false);
    expect(isMenuCommand(undefined)).toBe(false);
  });
});
