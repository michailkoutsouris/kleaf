import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { createBusinessFile, goTo, launch, workspace } from "./app";

test("pinned pages, sidebar width and the scrollable command menu", async () => {
  const space = await workspace();
  const { app, page } = await launch(space.userData);
  try {
    await createBusinessFile(app, page, join(space.dir, "Navigation.kleaf"));
    await goTo(page, "/dashboard");
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    const pins = nav.getByRole("region", { name: "Pinned pages" });
    await expect(pins.getByRole("link", { name: "Dashboard" })).toBeVisible();
    await expect(nav.getByRole("button", { name: /pin page · Dashboard/i })).toHaveCount(0);
    const boxes = () => pins.getByRole("link").evaluateAll(links => links.map(link => link.getBoundingClientRect().toJSON()));
    const settings = page.getByRole("link", { name: "Settings", exact: true });
    await settings.click();
    await expect(settings).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("tab", { name: "Business", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Settings", exact: true })).toHaveCount(0);
    const pageRow = (await nav.getByRole("link", { name: "Customers", exact: true }).boundingBox())!;
    for (const control of [settings, page.getByRole("button", { name: "Lock", exact: true })]) {
      expect((await control.boundingBox())!.height).toBe(pageRow.height);
    }
    const footer = settings.locator("..");
    await expect(footer.getByRole("button")).toHaveCount(2);
    const tabs = page.getByRole("tablist", { name: "Settings sections" });
    await expect(tabs).toHaveAttribute("aria-orientation", "vertical");
    await expect(tabs.getByRole("tab", { name: "Preferences" })).toHaveCount(0);
    await footer.getByRole("button", { name: "Preferences", exact: true }).click();
    const ctrl = page.getByRole("radio", { name: "Ctrl", exact: true });
    await ctrl.focus();
    await ctrl.press("Home");
    await expect(ctrl).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await tabs.getByRole("tab", { name: "Documents and taxes", exact: true }).click();
    await page.keyboard.press("Control+e");
    await expect(tabs.getByRole("tab", { name: "Business", exact: true })).toHaveAttribute("aria-selected", "true");
    await page.reload();
    // Wait for the reloaded shell and Settings page to mount so the keyboard layer is installed
    // before holding the master key to reveal each page's shortcut beside it.
    await expect(tabs.getByRole("tab", { name: "Business", exact: true })).toBeVisible();
    await page.keyboard.down("Control");
    await expect(nav.getByText(/^(⌃|Ctrl\+)D$/)).toBeVisible();
    await page.keyboard.press("d");
    await page.keyboard.up("Control");
    await expect(page).toHaveURL(/dashboard$/);
    const panel = await page.locator("[data-shell-scroll]").boundingBox();
    expect(Math.abs((await boxes())[0].top - panel!.y)).toBeLessThan(1);
    const fullWidth = (await boxes())[0].width;
    for (const name of ["Customers", "Quotes", "History"]) {
      await nav.getByRole("link", { name, exact: true }).hover();
      await nav.getByRole("button", { name: `Pin page · ${name}`, exact: true }).click();
      const [dashboard, first, second, third] = await boxes();
      if (name === "Quotes") {
        expect(dashboard.width).toBe(fullWidth);
        expect(first.top).toBeGreaterThan(dashboard.top);
        expect(first.top).toBe(second.top);
      } else {
        expect(dashboard.width).toBeLessThan(fullWidth);
        expect(dashboard.top).toBe(first.top);
        if (third) expect(second.top).toBe(third.top);
      }
    }
    await expect(pins.getByRole("link")).toHaveCount(4);
    await expect(nav.getByRole("button", { name: "Pin page · Sales", exact: true })).toBeDisabled();
    const salesPin = nav.getByRole("button", { name: "Pin page · Sales", exact: true });
    await page.mouse.move(600, 300);
    await expect(salesPin).toHaveCSS("opacity", "0");
    const [target, source] = await boxes();
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 10 });
    await expect(pins.getByRole("link").first()).toHaveText("Customers");
    await page.mouse.up();
    await page.reload();
    await expect(pins.getByRole("link").first()).toHaveText("Customers");
    await pins.getByRole("link", { name: "History" }).hover();
    await pins.getByRole("button", { name: "Unpin page · History" }).click();
    await expect(nav.getByRole("button", { name: "Pin page · Sales", exact: true })).toBeEnabled();
    const separator = page.getByRole("separator", { name: "Sidebar width" });
    await page.mouse.move(600, 300);
    const grip = separator.locator("div");
    await expect(grip).toHaveCSS("opacity", "0");
    for (const y of [5, (await separator.boundingBox())!.height - 5]) {
      await separator.hover({ position: { x: 6, y } });
      await expect(grip).toHaveCSS("opacity", "1");
    }
    const handle = (await grip.boundingBox())!;
    const sidebar = (await page.locator("[data-desktop-sidebar]").boundingBox())!;
    expect(handle.height).toBeLessThan(48);
    expect(Math.abs(handle.y + handle.height / 2 - sidebar.y - sidebar.height / 2)).toBeLessThan(1);
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(320, handle.y + handle.height / 2);
    await page.mouse.up();
    await expect(separator).toHaveAttribute("aria-valuenow", "320");
    await separator.press("End");
    await page.reload();
    await expect(separator).toHaveAttribute("aria-valuenow", "360");
    await expect(pins.getByRole("link").first()).toHaveText("Dashboard");
    await page.keyboard.press("Control+k");
    const viewport = page.getByRole("dialog").locator("[data-vertical-scroll-viewport]");
    await expect(viewport).toBeVisible();
    expect(await viewport.evaluate(el => el.clientHeight)).toBeGreaterThan(100);
    await viewport.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(page.getByRole("option").last()).toBeInViewport();
  } finally {
    await app.close();
    await space.cleanup();
  }
});
