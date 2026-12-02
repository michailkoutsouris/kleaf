// Formats follow the computer's locale, and the in-app override, whatever the
// interface language. With KORVIN_APP set this runs on the packaged test build
// (Seam 3). The dashboard's values join once the sales modules run on the
// business file; until then it has none to format.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { addCustomer, createBusinessFile, goTo, launch, setBusinessCurrency, unlock, workspace } from "./app";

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

/** How each OS is told the computer's locale is German (Germany) for one launch. */
function germanComputer(): { env: Record<string, string>; switches: string[] } | null {
  // macOS reads its locale from the user defaults, which arguments override per process.
  if (process.platform === "darwin") return { env: {}, switches: ["-AppleLocale", "de_DE", "-AppleLanguages", "(de-DE)"] };
  if (process.platform === "linux") return { env: { LANG: "de_DE.UTF-8", LC_ALL: "de_DE.UTF-8" }, switches: [] };
  return null; // Windows takes the locale from the account, not the process.
}

// The customers' and suppliers' amounts (in the business currency, pounds), the import dialog's row limit and History's times, as each locale writes them.
const ZERO_GBP = { "de-DE": /^0,00\s£$/, "en-US": /^£0\.00$/ };
const ROW_LIMIT = { "de-DE": "5.000 rows", "en-US": "5,000 rows" };
// History's rows give the time only: the day is their heading.
const HISTORY_WHEN = { "de-DE": /^\d{2}:\d{2}$/, "en-US": /^\d{1,2}:\d{2}\s[AP]M$/ };

async function expectFormats(locale: "de-DE" | "en-US", example: string) {
  await goTo(page, "/operations/customers");
  await expect(page.getByText("Avg Purchase Value")).toBeVisible(); // still English
  await expect(page.getByText(ZERO_GBP[locale]).first()).toBeVisible();
  await page.getByRole("button", { name: "Import" }).click();
  const dialog = page.getByRole("dialog", { name: "Import customers" });
  await expect(dialog).toContainText(ROW_LIMIT[locale]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await goTo(page, "/operations/suppliers-orders");
  await expect(page.getByText("Pending Value")).toBeVisible();
  await expect(page.getByText(ZERO_GBP[locale]).first()).toBeVisible();
  await goTo(page, "/operations/history");
  // Two entries: the customer and the business currency change.
  await expect(page.getByText(HISTORY_WHEN[locale])).toHaveCount(2);
  await goTo(page, "/settings/organization?tab=settings-computer");
  await expect(page.getByText(example)).toBeVisible();
}

test("under a German computer locale the English app formats the German way, until the override says otherwise", async () => {
  const german = germanComputer();
  test.skip(!german, "this OS sets its locale per account, not per process");
  ({ app, page } = await launch(space.userData, german!.env, german!.switches));
  await createBusinessFile(app, page, join(space.dir, "Formats.korvin"));
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Anna Format");
  await setBusinessCurrency(page, "GBP");

  await expectFormats("de-DE", "25.11.2026 · 1.234,56");
  const format = page.getByRole("combobox", { name: "Regional format" });
  await expect(format).toHaveText("Follow the computer");

  await format.click();
  await page.getByRole("option", { name: "English (United States)" }).click();
  await expect(page.getByText("11/25/2026 · 1,234.56")).toBeVisible();
  await expectFormats("en-US", "11/25/2026 · 1,234.56");

  // The override belongs to this computer and outlives a restart.
  await app.close();
  ({ app, page } = await launch(space.userData, german!.env, german!.switches));
  await unlock(page);
  await expectFormats("en-US", "11/25/2026 · 1,234.56");

  await page.getByRole("combobox", { name: "Regional format" }).click();
  await page.getByRole("option", { name: "Follow the computer" }).click();
  await expectFormats("de-DE", "25.11.2026 · 1.234,56");
});
