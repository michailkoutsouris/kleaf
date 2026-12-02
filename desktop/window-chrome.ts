// The window has no native frame: the shell's top bar (and the page panel's
// head) is its title bar. macOS keeps its own window buttons (the traffic
// lights) at the top bar's left end; on Windows and Linux the app draws
// minimise, maximise and close at its right end and offers the application
// menu, which a frameless window has nowhere to show.
import type { BrowserWindowConstructorOptions } from "electron";

/** "native": the OS draws the window buttons. "custom": the app draws them. */
export type WindowControls = "native" | "custom";

/** Where the traffic lights sit: centred in the 48px top bar (and the gate's logo bar), 16px in. */
export const TRAFFIC_LIGHT_POSITION = { x: 16, y: 17 };

/**
 * Who draws the window buttons. `override` is KORVIN_WINDOW_CONTROLS, which
 * lets the tests drive the app's own buttons on macOS.
 */
export function windowControls(platform: NodeJS.Platform, override?: string): WindowControls {
  return platform !== "darwin" || override === "custom" ? "custom" : "native";
}

/** The BrowserWindow options that take the native title bar away. */
export function frameOptions(controls: WindowControls): BrowserWindowConstructorOptions {
  return controls === "native"
    ? { titleBarStyle: "hidden", trafficLightPosition: TRAFFIC_LIGHT_POSITION }
    : { frame: false };
}

export const WINDOW_COMMANDS = ["minimize", "toggle-maximize", "close"] as const;
export type WindowCommand = (typeof WINDOW_COMMANDS)[number];
export const isWindowCommand = (value: unknown): value is WindowCommand => WINDOW_COMMANDS.includes(value as WindowCommand);

/** The application menu's items the app's menu button can run, by their id in the menu. */
export const MENU_COMMANDS = ["new-window", "open-business-file", "lock", "quit", "zoom-in", "zoom-out", "reset-zoom", "toggle-full-screen"] as const;
export type MenuCommand = (typeof MENU_COMMANDS)[number];
export const isMenuCommand = (value: unknown): value is MenuCommand => MENU_COMMANDS.includes(value as MenuCommand);

/** What the window buttons need to know to draw the window's state. */
export type WindowState = { maximized: boolean; fullScreen: boolean };

type Controllable = {
  minimize(): void;
  maximize(): void;
  unmaximize(): void;
  isMaximized(): boolean;
  isFullScreen(): boolean;
  setFullScreen(on: boolean): void;
  close(): void;
};

export const windowState = (win: Pick<Controllable, "isMaximized" | "isFullScreen">): WindowState => ({
  maximized: win.isMaximized(),
  fullScreen: win.isFullScreen(),
});

/** Runs one of the app's window buttons. Maximise restores a maximised or full-screen window. */
export function runWindowCommand(win: Controllable, command: WindowCommand) {
  if (command === "minimize") win.minimize();
  else if (command === "close") win.close();
  else if (win.isFullScreen()) win.setFullScreen(false);
  else if (win.isMaximized()) win.unmaximize();
  else win.maximize();
}
