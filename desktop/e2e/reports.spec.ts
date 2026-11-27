// The report builder in the desktop window, on the business file (ticket
// "Report builder on SQLite"): a report over seeded records renders its chart,
// is saved, and exports as PDF and CSV through a native save dialog, written
// only where the business owner chooses.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { answerSaveDialog, createBusinessFile, goTo, launch, rpc, workspace } from "./app";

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

const mutate = (name: string, args: Record<string, unknown>) => rpc(page, name, { ...args, clientMutationId: crypto.randomUUID() });

test("a report over seeded records renders its chart, is saved and exports as PDF and CSV where the owner chooses", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Reports Test.korvin"));
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
  });
  await mutate("locations.upsertLocation", { name: "Shop", type: "store" });
  const supplier = await mutate("inventory.upsertInventorySupplier", { name: "Utility Co" });
  const expense = (orderDate: string, subtotal: number, notes: string) =>
    mutate("purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, items: [], subtotal, orderDate, notes });
  await expense("2026-05-04", 120.4, "Electricity, May");
  await expense("2026-06-03", 80, "Electricity, June");
  const downloads = join(space.dir, "downloads");
  await app.evaluate(({ app }, dir) => app.setPath("downloads", dir), downloads);

  // The first source's default report: purchase order totals by month, as a bar chart.
  await goTo(page, "/operations/reports");
  await expect(page.getByText("Sum · Order total · Month")).toBeVisible();
  await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(2);
  await page.getByRole("tab", { name: "Table" }).click();
  await expect(page.getByRole("row").filter({ hasText: "2026-05" })).toContainText(/120[.,]40/);
  await expect(page.getByRole("row").filter({ hasText: "2026-06" })).toContainText(/80[.,]00/);

  await page.getByRole("button", { name: "Save report" }).click();
  const save = page.getByRole("dialog", { name: "Save report" });
  await save.getByLabel("Report name").fill("Spend by month");
  await save.getByRole("button", { name: "Save report" }).click();
  await expect(save).toBeHidden();
  await expect(page.getByRole("button", { name: "Spend by month" })).toBeVisible();

  const chosen = join(space.dir, "chosen");
  await mkdir(chosen);
  const exportAs = async (format: "PDF document" | "CSV spreadsheet", file: string | undefined) => {
    await answerSaveDialog(app!, file);
    await page.getByRole("button", { name: "Export" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Export reports" });
    await dialog.getByText(format).click();
    await dialog.getByRole("button", { name: "Export" }).click();
    await expect(dialog).toBeHidden();
  };

  await exportAs("PDF document", join(chosen, "spend.pdf"));
  await expect.poll(() => existsSync(join(chosen, "spend.pdf"))).toBe(true);
  await expect.poll(() => readFileSync(join(chosen, "spend.pdf")).subarray(0, 5).toString()).toBe("%PDF-");

  await exportAs("CSV spreadsheet", join(chosen, "spend.csv"));
  await expect.poll(() => existsSync(join(chosen, "spend.csv"))).toBe(true);
  await expect
    .poll(() => readFileSync(join(chosen, "spend.csv"), "utf8"))
    .toBe("﻿Month,Sum · Order total,Records\r\n2026-05,120.40,1\r\n2026-06,80.00,1\r\n");

  // Cancelling the dialog writes nothing anywhere.
  await exportAs("CSV spreadsheet", undefined);
  await page.waitForTimeout(1_000);
  expect(readdirSync(chosen).sort()).toEqual(["spend.csv", "spend.pdf"]);
  expect(existsSync(downloads) ? readdirSync(downloads) : []).toEqual([]);
  expect(failures).toEqual([]);
});
