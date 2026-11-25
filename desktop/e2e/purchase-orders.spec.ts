// Purchase orders in the desktop window, on the business file (ticket
// "Purchase orders and receiving on SQLite; approval without roles").
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, workspace } from "./app";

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

/** The row of the table that shows `text`. */
const row = (text: string) => page.getByRole("row").filter({ hasText: text });

/** One RPC from the window, as the app makes it. */
const rpc = (name: string, args: Record<string, unknown> = {}) =>
  page.evaluate(
    ([name, args]) =>
      fetch(`/api/rpc/${name}`, {
        method: "POST",
        body: JSON.stringify({ ...args, clientMutationId: crypto.randomUUID() }),
      }).then((response) => response.json()),
    [name, args] as const,
  );

const stock = async (id: string) => ((await rpc("inventory.getInventoryItem", { id })) as { currentStock: number }).currentStock;

/** Picks `action` in the order's actions dialog and applies it; returns the dialog. */
async function orderAction(action: string) {
  await row("Acme Parts").getByRole("button", { name: "Order actions" }).click();
  const actions = page.getByRole("dialog", { name: /^Order actions/ });
  await actions.getByRole("radio", { name: new RegExp(action) }).click();
  await actions.getByRole("button", { name: "Apply" }).click();
  return actions;
}

/** Receives `quantity` bolts in the Receive Items dialog. */
async function receive(quantity: string) {
  await expect(await orderAction("Receive items")).toBeHidden();
  const dialog = page.getByRole("dialog", { name: "Receive Items" });
  await dialog.getByRole("row").filter({ hasText: "Bolt M8" }).getByRole("spinbutton").fill(quantity);
  await dialog.getByRole("button", { name: "Receive Items" }).click();
  await expect(dialog).toBeHidden();
}

test("the owner creates an order, approves it and receives it in part and then in full, stock rising once per receipt", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Purchase Orders Test.korvin"));
  // A call to a module not on the business file yet answers 501; anything else failing is a fault.
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  await rpc("locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
  await rpc("inventory.upsertInventorySupplier", { name: "Acme Parts" });
  const bolt = (await rpc("inventory.upsertInventoryItem", { sku: "BOLT-8", name: "Bolt M8", currentStock: 10, costPrice: 10 })) as {
    id: string;
  };
  // Orders of 50 or more need approval.
  await rpc("settings.updateProcurementSettings", { poApprovalThreshold: 50 });

  await goTo(page, "/operations/suppliers-orders?tab=orders");
  await page.getByRole("button", { name: "New Order" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New Purchase Order" });
  await dialog.getByRole("combobox", { name: /Supplier/ }).click();
  await page.getByRole("option", { name: "Acme Parts", exact: true }).click();
  await dialog.getByRole("tab", { name: /Items/ }).click();
  await dialog.getByRole("button", { name: /Bolt M8/ }).click();
  await dialog.getByRole("row").filter({ hasText: "Bolt M8" }).getByRole("spinbutton").first().fill("5");
  await dialog.getByRole("button", { name: "Add Purchase Order" }).click();
  await expect(dialog).toBeHidden();
  await expect(row("Acme Parts")).toContainText("Needs approval");
  expect(await stock(bolt.id)).toBe(10);

  // The actions dialog stays open on the order's new status.
  const actions = await orderAction("Approve order");
  await expect(actions.getByRole("heading")).toContainText("Approved");
  await actions.getByRole("button", { name: "Cancel" }).click();
  await expect(row("Acme Parts")).toContainText("Approved");
  await expect(row("Acme Parts")).not.toContainText("Needs approval");

  await receive("2");
  await expect(row("Acme Parts")).toContainText("Partial");
  expect(await stock(bolt.id)).toBe(12);

  await receive("3");
  await expect(row("Acme Parts")).toContainText("Received");
  expect(await stock(bolt.id)).toBe(15);

  const movements = (await rpc("inventory.listStockMovements", { itemId: bolt.id })) as Array<{ movementType: string; quantity: number }>;
  expect(movements.filter((m) => m.movementType === "in").map((m) => m.quantity).sort()).toEqual([2, 3]);
  expect(failures).toEqual([]);
});
