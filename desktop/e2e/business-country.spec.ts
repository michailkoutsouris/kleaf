// Setup's business country in the desktop window (spec stories 7-9): first
// run with a country preset and with Other both reach the app, and Settings
// then show the chosen business country, currency and whether catalog prices
// include tax. With KORVIN_APP set this
// runs on the packaged test build (Seam 3).
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { clickMenu, createBusinessFile, goTo, launch, rpc, unlock, workspace } from "./app";

let space: Awaited<ReturnType<typeof workspace>>;
let app: ElectronApplication | undefined;
let page: Page;

test.beforeEach(async () => {
  space = await workspace();
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  await space.cleanup();
});

async function expectCenteredGate() {
  const stage = page.locator(".korvin-gate-stage");
  const card = stage.locator(".korvin-unlock-panel");
  await expect(card).toBeVisible();
  await expect(card).toHaveCSS("backdrop-filter", "none");
  await expect(card).toHaveCSS("background-color", /^rgb\(/);
  await expect.poll(() => stage.evaluate(element => {
    const card = element.lastElementChild!.getBoundingClientRect();
    return Math.max(Math.abs(card.top + card.bottom - innerHeight), Math.abs(card.left + card.right - innerWidth));
  })).toBeLessThan(2);
}

async function settingsShow(country: string, currency: string, pricesIncludeTax: boolean) {
  await goTo(page, "/settings/organization");
  await expect(page.getByRole("textbox", { name: "Business country" })).toHaveValue(country);
  await expect(page.locator("#organizationCurrency")).toContainText(currency);
  await page.getByRole("tab", { name: "Documents and taxes" }).click();
  const prices = page.getByRole("switch", { name: "Catalog prices include tax" });
  await (pricesIncludeTax ? expect(prices).toBeChecked() : expect(prices).not.toBeChecked());
}

test("setup crossfades the previous grid at its original size and respects reduced motion", async () => {
  ({ app, page } = await launch(space.userData));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const button = page.getByRole("button", { name: "Give the router a break" });
  await expect(button).toBeVisible();
  const transition = await button.evaluate(element => {
    const grid = document.querySelector<HTMLCanvasElement>(".korvin-unlock-lines")!;
    const before = grid.getBoundingClientRect();
    (element as HTMLButtonElement).click();
    return new Promise(resolve => requestAnimationFrame(() => {
      const after = grid.getBoundingClientRect();
      const panel = document.querySelector<HTMLElement>(".korvin-unlock-panel")!;
      const content = panel.querySelector<HTMLElement>(".korvin-gate-content")!;
      const entrance = content.getAnimations()[0];
      if (entrance) {
        entrance.pause();
        entrance.currentTime = Number(entrance.effect!.getTiming().duration) / 2;
      }
      const style = getComputedStyle(content);
      const moving = Number(style.opacity) > 0 && Number(style.opacity) < 1 && new DOMMatrix(style.transform).m42 > 0;
      entrance?.play();
      const rect = panel.getBoundingClientRect();
      const scale = grid.width / after.width;
      const x = Math.ceil((rect.left - after.left) * scale);
      const y = Math.ceil((rect.top - after.top) * scale);
      const pixel = (offset: number) => grid.getContext("2d")!.getImageData(x + offset, y + offset, 1, 1).data.join(",");
      const curved = pixel(0) !== pixel(Math.ceil(8 * scale));
      resolve({
        moving, curved,
        fading: grid.parentElement?.classList.contains("korvin-outgoing-pattern"),
        width: after.width === before.width && after.width > 0,
        height: after.height === before.height && after.height > 0,
      });
    }));
  });
  expect(transition).toEqual({ moving: true, curved: true, fading: true, width: true, height: true });
  await expect(page.locator(".korvin-outgoing-pattern canvas")).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Skip my imaginary signup" }).click();
  await expect(page.getByRole("heading", { name: "Yes, you can read the source." })).toBeVisible();
  await expect(page.locator(".korvin-outgoing-pattern canvas")).toHaveCount(0);
});

test("first run in Greece completes in the computer's time zone, and Settings show Greece and the euro in any language", async () => {
  // The computer's zone, not Greece's: the preset only fills settings.
  ({ app, page } = await launch(space.userData, { TZ: "America/Toronto" }));
  await createBusinessFile(app, page, join(space.dir, "Greek Shop.korvin"));
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);

  await settingsShow("Greece", "EUR", true);
  expect(await rpc(page, "settings.getSettings")).toMatchObject({
    country: "GR",
    currency: "EUR",
    pricesIncludeTax: true,
    defaultTaxGroup: "vat-24",
    timeZone: "America/Toronto",
    documentValidity: { requiresCertifiedChannel: true },
  });

  await page.getByRole("tab", { name: "Business", exact: true }).click();
  // The interface language is this computer's choice, apart from the business country.
  await page.getByRole("tab", { name: "Preferences", exact: true }).click();
  await page.getByRole("combobox", { name: "Language", exact: true }).click();
  await page.getByRole("option", { name: /^Deutsch/ }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await goTo(page, "/settings/organization");
  await expect(page.getByRole("textbox", { name: "Land des Unternehmens" })).toHaveValue("Griechenland");
  expect(await rpc(page, "settings.getSettings")).toMatchObject({ country: "GR", currency: "EUR" });
});

test("first run with Other completes with the currency the owner picked, kept across a lock", async () => {
  ({ app, page } = await launch(space.userData));
  await expectCenteredGate();
  await createBusinessFile(app, page, join(space.dir, "Elsewhere.korvin"), undefined, { country: "Other", currency: "CHF" });
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);

  await settingsShow("Other", "CHF", false);
  expect(await rpc(page, "settings.getSettings")).toMatchObject({
    country: "OTHER",
    currency: "CHF",
    taxCodes: [],
    taxId: null,
    documentValidity: { requiresCertifiedChannel: null, notice: { canTurnOff: true, on: true } },
  });

  // The owner changes the prices-include-tax default the preset filled in.
  await page.getByRole("switch", { name: "Catalog prices include tax" }).click();
  await expect(page.getByRole("switch", { name: "Catalog prices include tax" })).toBeChecked();

  await clickMenu(app, "lock");
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await expect(page.locator(".korvin-unlock-panel")).toContainText("Elsewhere");
  await page.setViewportSize({ width: 600, height: 360 });
  await unlock(page);
  await settingsShow("Other", "CHF", true);
  expect(await rpc(page, "settings.getSettings")).toMatchObject({ pricesIncludeTax: true });
});
