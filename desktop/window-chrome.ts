// The window has no native frame: the shell's top bar (and the page panel's
// head) is its title bar. macOS keeps its own window buttons (the traffic
// lights) at the top bar's left end; on Windows and Linux the app draws
// minimise, maximise and close at its right end and offers the application
// menu, which a frameless window has nowhere to show.
import type { BrowserWindowConstructorOptions } from "electron";

import {
  MENU_COMMANDS,
  WINDOW_COMMANDS,
  type MenuCommand,
  type WindowCommand,
  type WindowControls,
  type WindowState,
} from "../src/shared/desktop-contract";
import { TRAFFIC_LIGHT_POSITION } from "../src/shared/shell-chrome";

/** Who draws the window buttons. `custom` (a test knob, env.ts) draws the app's own on macOS too. */
export function windowControls(platform: NodeJS.Platform, custom = false): WindowControls {
  return platform !== "darwin" || custom ? "custom" : "native";
}

/** The BrowserWindow options that take the native title bar away. */
export function frameOptions(controls: WindowControls): BrowserWindowConstructorOptions {
  return controls === "native"
    ? { titleBarStyle: "hidden", trafficLightPosition: TRAFFIC_LIGHT_POSITION }
    : { frame: false };
}

export const isWindowCommand = (value: unknown): value is WindowCommand => WINDOW_COMMANDS.includes(value as WindowCommand);
export const isMenuCommand = (value: unknown): value is MenuCommand => MENU_COMMANDS.some(({ id }) => id === value);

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
