// The Microsoft Store listing's screenshots (docs/microsoft-store-listing.md), nine per language,
// from this build and the sample business. Skipped unless STORE_SHOTS names the folder to write to:
//   bun run desktop:build && STORE_SHOTS=~/Downloads/kleaf-store/screenshots \
//     npx playwright test --config desktop/e2e/playwright.config.ts store-shots
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { LANGUAGE_CODES } from "../../src/shared/i18n-core";
import { goTo, launch, workspace } from "./app";

const OUT = process.env.STORE_SHOTS;
const SERVICE = fileURLToPath(new URL("../../service", import.meta.url));
const PAGES: [string, string][] = [
  ["1-dashboard", "/dashboard"],
  ["2-sales", "/operations/sales"],
  ["3-invoicing", "/operations/invoicing"],
  ["4-inventory", "/operations/inventory"],
  ["5-vehicles", "/operations/vehicles"],
  ["6-reports", "/operations/reports"],
  ["7-history", "/operations/history"],
];

test("store shots", async () => {
  test.skip(!OUT, "set STORE_SHOTS to the folder the screenshots go to");
  test.setTimeout(900_000);
  const space = await workspace();
  let app: ElectronApplication | undefined;
  try {
    const file = join(space.dir, "Sample.kleaf");
    const today = new Date().toISOString().slice(0, 10);
    const made = spawnSync("bun", ["run", "sample", file, "--seed", "1", "--date", today], { cwd: SERVICE, encoding: "utf8", timeout: 120_000 });
    expect(made.status, made.stderr).toBe(0);
    for (const language of LANGUAGE_CODES) {
      mkdirSync(join(OUT!, language), { recursive: true });
      let page: Page;
      ({ app, page } = await launch(space.userData, {}, [file], { keepLanguage: true }));
      if ((await page.evaluate(() => localStorage.getItem("language"))) !== language) {
        await page.evaluate((code) => localStorage.setItem("language", code), language);
        await page.reload();
      }
      // The Store wants 1366 x 768 or larger: 1440 x 900 at scale 2 gives 2880 x 1800.
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const passphrase = page.locator('input[type="password"]').first();
      await passphrase.waitFor();
      await passphrase.fill("sample business only");
      await passphrase.press("Enter");
      await page.waitForURL(/dashboard/);
      const shot = (name: string) => page.screenshot({ path: join(OUT!, language, `${name}.png`) });
      for (const [name, path] of PAGES) {
        await goTo(page, path);
        await page.waitForTimeout(1500);
        await shot(name);
      }
      await goTo(page, "/dashboard");
      await page.waitForTimeout(800);
      await page.locator("[data-discreet-toggle]").click();
      await page.waitForTimeout(6000); // the "is on" notice leaves
      await shot("8-discreet-mode");
      await page.evaluate(() => localStorage.removeItem("discreetMode"));
      await page.evaluate(() => document.documentElement.classList.add("dark"));
      await page.reload();
      await page.evaluate(() => document.documentElement.classList.add("dark"));
      await page.waitForTimeout(1500);
      await shot("9-dashboard-dark");
      await app.close();
      app = undefined;
    }
  } finally {
    await app?.close().catch(() => undefined);
    await space.cleanup();
  }
});
