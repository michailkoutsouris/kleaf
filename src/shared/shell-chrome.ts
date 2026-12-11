// The window's chrome, defined once for the main process (BrowserWindow,
// packaging) and the window's CSS, which gets these as CSS variables
// (applyShellChrome, at boot). No imports: the main process bundles this file.

/** The top bar, which is the window's title bar (no OS has a native one here). */
export const TITLEBAR_HEIGHT = 48;

/** macOS's traffic lights: 16px in, centred in the top bar (and the gate's logo bar). */
const TRAFFIC_LIGHTS = { inset: 16, height: 14 };
export const TRAFFIC_LIGHT_POSITION = { x: TRAFFIC_LIGHTS.inset, y: (TITLEBAR_HEIGHT - TRAFFIC_LIGHTS.height) / 2 };
/** The room the traffic lights take at the top bar's left. */
export const TRAFFIC_LIGHTS_WIDTH = 84;

/**
 * A new window's size, and the smallest it may get. The shell with its sidebar
 * open has no narrow layout: 1024px leaves the page a usable column, and 680px
 * fits a 1366x768 screen's work area and a full form dialog.
 */
export const WINDOW_SIZE = { width: 1280, height: 860, minWidth: 1024, minHeight: 680 };

/** The geometry above, as the CSS variables the shell's styles read. */
export const SHELL_CHROME_VARIABLES = {
  "--titlebar-h": `${TITLEBAR_HEIGHT}px`,
  "--traffic-lights-w": `${TRAFFIC_LIGHTS_WIDTH}px`,
} as const;

export function applyShellChrome(root: HTMLElement) {
  for (const [name, value] of Object.entries(SHELL_CHROME_VARIABLES)) root.style.setProperty(name, value);
}

/**
 * The dark theme's background (index.css `.dark { --background: H S% L% }`) as
 * #rrggbb, for what paints before any page does: the Store package's tiles.
 */
export function darkBackgroundHex(css: string) {
  const match = /\.dark\s*\{[^}]*?--background:\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/.exec(css);
  if (!match) throw new Error("index.css has no dark --background");
  const [h, s, l] = [Number(match[1]), Number(match[2]) / 100, Number(match[3]) / 100];
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const value = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}
