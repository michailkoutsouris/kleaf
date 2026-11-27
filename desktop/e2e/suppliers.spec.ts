// Suppliers in the desktop window, on the business file (ticket "Suppliers on SQLite").
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { clickMenu, createBusinessFile, goTo, launch, unlock, workspace } from "./app";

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

/** The suppliers table's row for `name`. */
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

async function addSupplier(page: Page, supplier: { name: string; type?: string; email?: string; address?: string; contact?: string }) {
  await page.getByRole("button", { name: "Add Supplier" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add Supplier" });
  await dialog.getByRole("textbox", { name: /Supplier Name/ }).fill(supplier.name);
  if (supplier.type) {
    await dialog.getByRole("combobox", { name: "Supplier Type" }).click();
    await page.getByRole("option", { name: supplier.type }).click();
  }
  if (supplier.email || supplier.address) {
    await dialog.getByRole("tab", { name: "Contact" }).click();
    if (supplier.email) await dialog.getByRole("textbox", { name: "Email" }).fill(supplier.email);
    if (supplier.address) await dialog.getByRole("textbox", { name: "Address" }).fill(supplier.address);
  }
  if (supplier.contact) {
    await dialog.getByRole("tab", { name: /People/ }).click();
    await dialog.getByRole("button", { name: "Add Contact" }).click();
    await dialog.getByPlaceholder("Contact name").fill(supplier.contact);
  }
  await dialog.getByRole("button", { name: "Add Supplier" }).click();
  await expect(dialog).toBeHidden();
}

test("the owner lists, searches, filters, creates, edits, opens and deletes suppliers", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Suppliers Test.korvin"));
  // A call to a module not on the business file yet answers 501; anything else failing is a fault.
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  await goTo(page, "/operations/suppliers-orders");
  await expect(page.getByText("No suppliers available yet").first()).toBeVisible();

  await addSupplier(page, {
    name: "Acme Parts",
    type: "Manufacturer",
    email: "sales@acme.test",
    address: "Odos Ermou 12",
    contact: "Bob Papas",
  });
  await addSupplier(page, { name: "Beta Oils" });
  await page.getByRole("button", { name: "Show as table" }).click();
  await expect(row(page, "Acme Parts")).toBeVisible();
  await expect(row(page, "Beta Oils")).toBeVisible();

  // Search, then filter by type.
  const directory = page.getByRole("tabpanel", { name: "Suppliers" }).getByRole("toolbar");
  await directory.getByRole("button", { name: "Search" }).click();
  await page.getByPlaceholder("Search suppliers (name, code, email, tax ID)...").fill("sales@acme");
  await expect(row(page, "Beta Oils")).toHaveCount(0);
  await expect(row(page, "Acme Parts")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(row(page, "Beta Oils")).toBeVisible();
  await directory.getByRole("button", { name: "Type" }).click();
  await page.getByRole("group", { name: "Type" }).getByRole("option", { name: "Manufacturer" }).click();
  await page.keyboard.press("Escape");
  await expect(row(page, "Beta Oils")).toHaveCount(0);
  await expect(row(page, "Acme Parts")).toBeVisible();
  await directory.getByRole("button", { name: "Clear all" }).click();
  await expect(row(page, "Beta Oils")).toBeVisible();

  // Edit: the contacts load into the form and stay with the supplier.
  await row(page, "Beta Oils").getByRole("button", { name: "Edit supplier" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Supplier" });
  await edit.getByRole("textbox", { name: /Supplier Name/ }).fill("Beta Lubricants");
  await edit.getByRole("button", { name: "Update Supplier" }).click();
  await expect(edit).toBeHidden();
  await expect(row(page, "Beta Lubricants")).toBeVisible();
  await expect(row(page, "Beta Oils")).toHaveCount(0);

  // Open: the detail page shows the hand-typed address and the contact.
  await row(page, "Acme Parts").getByText("Acme Parts").first().click();
  await expect(page.getByRole("heading", { name: /Acme Parts/ }).first()).toBeVisible();
  await expect(page.getByText("Odos Ermou 12").first()).toBeVisible();
  await expect(page.getByText("Bob Papas").first()).toBeVisible();

  await goTo(page, "/operations/suppliers-orders");
  await page.getByRole("button", { name: "Show as table" }).click();
  const suppliers: Array<{ id: string; name: string }> = await page.evaluate(() =>
    fetch("/api/rpc/inventory.listInventorySuppliers", { method: "POST", body: "{}" }).then((r) => r.json()),
  );
  const deletedId = suppliers.find((s) => s.name === "Beta Lubricants")!.id;
  await row(page, "Beta Lubricants").getByRole("button", { name: "Delete supplier" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(row(page, "Beta Lubricants")).toHaveCount(0);
  await expect(row(page, "Acme Parts")).toBeVisible();
  await goTo(page, `/operations/suppliers-orders/supplier/${deletedId}`);
  await expect(page.getByText("No supplier found").first()).toBeVisible();
  expect(failures).toEqual([]);
});

test("a supplier's avatar is set from a local file and survives lock and restart", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Supplier Avatar.korvin"));
  await goTo(page, "/operations/suppliers-orders");
  await addSupplier(page, { name: "Avatar Supplies" });
  const [{ id }] = await page.evaluate(() =>
    fetch("/api/rpc/inventory.listInventorySuppliers", { method: "POST", body: "{}" }).then((r) => r.json()),
  );
  const detail = `/operations/suppliers-orders/supplier/${id}`;
  // Radix renders an avatar's <img> only once its bytes have loaded.
  const avatar = (p: Page) => p.getByRole("img", { name: "Avatar Supplies" }).first();
  const servedChecksum = (p: Page) =>
    avatar(p).evaluate(async (img: HTMLImageElement) => {
      const bytes = await fetch(img.src).then((r) => r.arrayBuffer());
      return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16)).join("");
    });

  await goTo(page, detail);
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#2da44e";
    ctx.fillRect(0, 0, 96, 96);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByRole("button", { name: "Change profile photo" }).click();
  await page.getByRole("menuitem", { name: "Update" }).click();
  const dialog = page.getByRole("dialog", { name: "Profile photo" });
  await dialog.locator('input[type="file"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await dialog.getByRole("button", { name: "Save photo" }).click();
  await expect(dialog).toBeHidden();

  await page.reload(); // the detail view shows the stored file, not the dialog's local preview
  await expect(avatar(page)).toHaveAttribute("src", /^\/api\/files\/[\w-]+$/);
  const checksum = await servedChecksum(page);
  await goTo(page, "/operations/suppliers-orders");
  await expect(avatar(page)).toBeVisible();

  await clickMenu(app, "lock");
  await unlock(page);
  await app.close();
  ({ app, page } = await launch(space.userData));
  await unlock(page);
  await goTo(page, detail);
  await expect(avatar(page)).toBeVisible();
  expect(await servedChecksum(page)).toBe(checksum);
});
