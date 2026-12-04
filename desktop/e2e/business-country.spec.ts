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
  const stage = page.locator(".kleaf-gate-stage");
  const card = stage.locator(".kleaf-unlock-panel");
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

test("a setup step is one move on one stage: the backdrop stays, the old content slides out, and reduced motion only fades", async () => {
  ({ app, page } = await launch(space.userData));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const button = page.getByRole("button", { name: "Give the router a break" });
  await expect(button).toBeVisible();
  const step = await button.evaluate(element => {
    const grid = document.querySelector<HTMLCanvasElement>(".kleaf-unlock-lines")!;
    const panel = document.querySelector<HTMLElement>(".kleaf-unlock-panel")!;
    const before = grid.getBoundingClientRect();
    (element as HTMLButtonElement).click();
    return new Promise(resolve => requestAnimationFrame(() => {
      const after = grid.getBoundingClientRect();
      const picture = panel.querySelector<HTMLElement>(".kleaf-gate-picture");
      const arriving = panel.querySelector<HTMLElement>(".kleaf-gate-content:not(.kleaf-gate-picture) h1")!;
      resolve({
        // The same canvas, the same size: the backdrop flips its tiles in place.
        sameBackdrop: document.querySelector(".kleaf-unlock-lines") === grid && document.querySelectorAll(".kleaf-unlock-lines").length === 1,
        sameSize: after.width === before.width && after.height === before.height && after.width > 0,
        // What left is a picture nobody can reach, on its way out; the new content is on its way in.
        leaving: Boolean(picture?.hasAttribute("inert") && picture.getAttribute("aria-hidden") === "true" && picture.getAnimations().length),
        leftText: picture?.querySelector("h1")?.textContent,
        arriving: arriving.closest(".kleaf-gate-fields")!.firstElementChild!.getAnimations().length > 0,
        arrivedText: arriving.textContent,
      });
    }));
  });
  expect(step).toEqual({
    sameBackdrop: true,
    sameSize: true,
    leaving: true,
    leftText: "Your router can take the day off.",
    arriving: true,
    arrivedText: "Our signup queue is remarkably short.",
  });
  await expect(page.locator(".kleaf-gate-picture")).toHaveCount(0);
  await expect(page.getByText("Step 2 of 7")).toBeVisible();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Skip my imaginary signup" }).click();
  await expect(page.getByRole("heading", { name: "Yes, you can read the source." })).toBeVisible();
  await expect(page.locator(".kleaf-gate-picture")).toHaveCount(0);
});

test("unlocking opens onto the app as one scene, and the gate is gone when it ends", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Scene.korvin"));
  await clickMenu(app, "lock");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await unlock(page);
  // The gate stays over the app, out of reach, while it leaves.
  const gate = page.locator(".kleaf-gate");
  await expect(gate).toHaveAttribute("data-leaving", "true");
  await expect(gate).toHaveAttribute("inert", "");
  await expect(page.locator("[data-topbar]")).toBeAttached();
  await expect(gate).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-gate-reveal");
  await expect(page).toHaveURL(/^app:\/\/korvin\//);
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
  await page.getByRole("button", { name: "Preferences", exact: true }).click();
  await page.getByRole("combobox", { name: "Language", exact: true }).click();
  await page.getByRole("option", { name: /^Deutsch/ }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await page.keyboard.press("Escape");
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
  await expect(page.locator(".kleaf-unlock-panel")).toContainText("Elsewhere");
  await page.setViewportSize({ width: 1024, height: 680 });
  await unlock(page);
  await settingsShow("Other", "CHF", true);
  expect(await rpc(page, "settings.getSettings")).toMatchObject({ pricesIncludeTax: true });
});
