// The window has no native frame on any OS: the shell's top bar and the page
// panel's head (and the gate's logo bar) are its title bar. macOS keeps its
// traffic lights; elsewhere the window draws minimise, maximise and close
// top-right and offers the application menu. KORVIN_WINDOW_CONTROLS=custom
// draws those on macOS too, so they are tested wherever the suite runs.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, launch, unlock, workspace } from "./app";

let space: Awaited<ReturnType<typeof workspace>>;
let app: ElectronApplication | undefined;

test.beforeEach(async () => {
  space = await workspace();
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  await space.cleanup();
});

const windowInfo = (application: ElectronApplication) =>
  application.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    return {
      window: win.getBounds(),
      content: win.getContentBounds(),
      maximized: win.isMaximized(),
      minimized: win.isMinimized(),
      resizable: win.isResizable(),
    };
  });

/** The CSS app-region of the element matching `selector`, which is what makes a bar drag the window. */
/** The content is the whole window: no title bar or border of the OS's own (a pixel of rounding is neither). */
const fills = ({ content, window }: Awaited<ReturnType<typeof windowInfo>>) =>
  (["x", "y", "width", "height"] as const).every((side) => Math.abs(content[side] - window[side]) <= 1);

const appRegion = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((element) => getComputedStyle(element).getPropertyValue("-webkit-app-region"));

test("the window is frameless: the page fills it, the bars drag it and their controls do not", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  const info = await windowInfo(app);
  expect(fills(info)).toBe(true);
  expect(info.resizable).toBe(true);

  // The gate's logo bar is the title bar of a locked window.
  await expect(page.getByRole("heading", { name: "Your router can take the day off." })).toBeVisible();
  expect(await appRegion(page, ".kleaf-gate-bar")).toBe("drag");

  // Resize the native window itself, including its draggable title bar.
  // Asked for less, the window stops at its minimum: the shell has no narrow layout.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(600, 360));
  // Within a few pixels: Windows, Linux and an Intel Mac count the window's own edge in, and
  // Windows 11 on arm64 has stopped 4px over in height.
  // A size that is off is reported as how far over the minimum it is.
  await expect
    .poll(() => page.evaluate(() => [innerWidth - 1024, innerHeight - 680].map((over) => (over >= 0 && over <= 8 ? "minimum" : over))))
    .toEqual(["minimum", "minimum"]);
  // Beside the window's own buttons (drawn by the app on Windows and Linux), the bar holds only the
  // theme and the language; the other ways in are links at the panel's foot.
  await expect(page.locator(".kleaf-gate-bar .kleaf-gate-tools button")).toHaveCount(2);
  const actions = page.locator(".kleaf-unlock-panel .kleaf-gate-ways button");
  await expect(actions).toHaveCount(2);
  for (const action of await actions.all()) await expect(action).toBeInViewport();
  await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setBounds(bounds), info.window);

  await createBusinessFile(app, page, join(space.dir, "Frameless.korvin"));
  // The shell's own bars take the gate's place a moment after the business file opens.
  await expect.poll(() => appRegion(page, "header")).toBe("drag");
  expect(await appRegion(page, "[data-topbar]")).toBe("drag");
  // The top bar's controls take their own clicks: the sidebar toggle, the search and the bell.
  for (const control of ["[data-sidebar-toggle]", "[data-command-center]", "[data-notification-bell]"]) {
    expect(await appRegion(page, `[data-topbar] ${control}`)).toBe("no-drag");
  }

  // Hidden, the sidebar leaves nothing behind; the toggle stays in the top bar, focused, and shows it again.
  const toggle = page.locator("[data-topbar] [data-sidebar-toggle]");
  if (process.platform === "darwin") {
    // It sits after the traffic lights (16px in, three 14px lights 8px apart), never under them.
    expect((await toggle.boundingBox())!.x).toBeGreaterThanOrEqual(16 + 3 * 14 + 2 * 8);
  }
  await toggle.click();
  await expect(page.locator("[data-desktop-sidebar]")).toBeHidden();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("header [data-sidebar-toggle]")).toHaveCount(0);
  await toggle.click();
  await expect(page.locator("[data-desktop-sidebar]")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");

  // The search in the top bar's centre opens the command palette.
  await page.locator("[data-topbar] [data-command-center]").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  // Pressed again if need be: a hidden window on Windows and Linux draws a frame only every few
  // hundred milliseconds, and the palette does not take Escape before it has settled.
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 2_000 });
  }).toPass();

  // The notification center lies over the page head below 1360px: it takes its own clicks too.
  const bell = page.locator("[data-topbar] [data-notification-bell]");
  await bell.click();
  await expect(page.locator("#kleaf-notifications")).toBeVisible();
  expect(await appRegion(page, ".kleaf-notifications")).toBe("no-drag");
  await bell.click();
  await expect(bell).toHaveAttribute("aria-expanded", "false");

  if (process.platform === "darwin") {
    // macOS draws the window buttons (its traffic lights) and keeps the menu bar.
    await expect(page.locator("[data-window-controls]")).toHaveCount(0);
  } else {
    await expect(page.getByRole("button", { name: "Close window" })).toBeVisible();
  }

  // A dialog over the bar must take its own clicks, not drag the window.
  await page.goto("app://korvin/operations/customers");
  await page.getByRole("button", { name: "Add Customer" }).first().click();
  await expect(page.getByRole("dialog", { name: "Add Customer" })).toBeVisible();
  expect(await appRegion(page, "[role=dialog]")).toBe("no-drag");
  expect(await appRegion(page, ".kleaf-overlay")).toBe("no-drag");
});

test("the window's own buttons minimise, maximise, restore and close the window, and its menu runs the application menu", async () => {
  // Minimising needs a window on screen that may take the foreground: run with KORVIN_FOREGROUND=1.
  // Maximising needs a window manager, which CI's bare Xvfb screen lacks (KORVIN_NO_WINDOW_MANAGER=1).
  test.skip(
    process.env.KORVIN_FOREGROUND !== "1" || process.env.KORVIN_NO_WINDOW_MANAGER === "1",
    "needs a foreground window (KORVIN_FOREGROUND=1) and a window manager",
  );
  let page: Page;
  ({ app, page } = await launch(space.userData, { KORVIN_WINDOW_CONTROLS: "custom" }));
  const running = app;
  expect(fills(await windowInfo(running))).toBe(true);

  // On the gate, before any business file is open.
  await expect(page.getByRole("heading", { name: "Your router can take the day off." })).toBeVisible();
  await page.getByRole("button", { name: "Maximize" }).click();
  await expect.poll(async () => (await windowInfo(running)).maximized).toBe(true);
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect.poll(async () => (await windowInfo(running)).maximized).toBe(false);
  await expect(page.getByRole("button", { name: "Maximize" })).toBeVisible();

  await createBusinessFile(running, page, join(space.dir, "Own Controls.korvin"));

  // In the shell: the same buttons, at the top bar's right end, each with a name.
  const controls = page.locator("[data-topbar] [data-window-controls]");
  await expect(controls.getByRole("button")).toHaveCount(4);
  for (const name of ["Application menu", "Minimize", "Maximize", "Close window"]) {
    await expect(controls.getByRole("button", { name })).toBeVisible();
  }

  await controls.getByRole("button", { name: "Minimize" }).click();
  await expect.poll(async () => (await windowInfo(running)).minimized).toBe(true);
  await running.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());
  await expect.poll(async () => (await windowInfo(running)).minimized).toBe(false);

  // The menu button stands in for the menu bar a frameless window has no room for.
  await controls.getByRole("button", { name: "Application menu" }).click();
  for (const name of ["New Window", "Open Business File…", "Lock", "Zoom In", "Zoom Out", "Actual Size", "Toggle Full Screen", "Quit"]) {
    await expect(page.getByRole("menuitem", { name: new RegExp(`^${name}`) })).toBeVisible();
  }
  // The view menu's role items act on this window's page.
  const zoom = () => running.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomLevel());
  await page.getByRole("menuitem", { name: /^Zoom In/ }).click();
  await expect.poll(zoom).toBeGreaterThan(0);
  await controls.getByRole("button", { name: "Application menu" }).click();
  await page.getByRole("menuitem", { name: /^Actual Size/ }).click();
  await expect.poll(zoom).toBe(0);
  await controls.getByRole("button", { name: "Application menu" }).click();
  await page.getByRole("menuitem", { name: /^Lock/ }).click();
  await unlock(page);
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);

  // Close: the last window closing quits the app.
  const closed = new Promise<void>((resolve) => running.on("close", () => resolve()));
  await controls.getByRole("button", { name: "Close window" }).click();
  await closed;
  app = undefined;
});
