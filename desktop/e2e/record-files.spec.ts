// Photos and PDFs on records in the desktop window: a phone photo goes on a vehicle made smaller and
// upright, a PDF on an expense as it is, both inside the encrypted business file, and a deleted one is gone.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { answerSaveDialog, clickMenu, createBusinessFile, goTo, holdToConfirm, launch, mutate, rpc, unlock, watchApiFailures, workspace } from "./app";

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

/** A photo as a phone held upright writes one: 4000 x 2000 pixels on their side, and the EXIF note that says to turn them. */
async function phonePhoto(page: Page) {
  const sideways = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [4000, 2000];
      const context = canvas.getContext("2d")!;
      for (let x = 0; x < 4000; x += 50) {
        context.fillStyle = `hsl(${x % 360}, 70%, 50%)`;
        context.fillRect(x, 0, 50, 2000);
      }
      return canvas.toDataURL("image/jpeg").split(",")[1]!;
    }),
    "base64",
  );
  const turn = Buffer.concat([
    Buffer.from([0xff, 0xe1, 0x00, 0x22]),
    Buffer.from("Exif\0\0II", "latin1"),
    // One entry, the orientation (0x0112): 6, a quarter turn.
    Buffer.from([0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]),
  ]);
  return Buffer.concat([sideways.subarray(0, 2), turn, sideways.subarray(2)]);
}

/** A stored photo's pixels, as the window shows it. */
const pixels = (page: Page, url: string) =>
  page.evaluate(async (path) => {
    const { width, height } = await createImageBitmap(await (await fetch(path)).blob());
    return [width, height];
  }, url);

test("the owner keeps a photo on a vehicle and a PDF on an expense, looks at them, saves a copy and deletes one for good", async () => {
  test.setTimeout(120_000);
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Files Test.kleaf"));
  const failures = watchApiFailures(page);
  await mutate(page, "locations.upsertLocation", { name: "Garage", type: "garage" });
  const vehicle = await mutate(page, "vehicles.upsertVehicle", { make: "Fiat", model: "Panda" });
  const supplier = await mutate(page, "suppliers.upsertSupplier", { name: "Utility Co" });
  const expense = await mutate(page, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, kind: "expense", notes: "Electricity", subtotal: 120, orderDate: "2026-12-01" });

  // The photo is stored smaller, and upright.
  const photo = await phonePhoto(page);
  const vehiclePage = `/operations/vehicles/vehicle/${vehicle.publicId}`;
  await goTo(page, vehiclePage);
  await expect(page.getByText("No files yet.")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: "left door.jpeg", mimeType: "image/jpeg", buffer: photo });
  const row = page.locator('[data-slot="list-row"]').filter({ hasText: "left door.jpg" });
  await expect(row).toBeVisible();
  const [stored] = await rpc(page, "files.listRecordFiles", { recordId: vehicle.publicId });
  expect(stored).toMatchObject({ name: "left door.jpg", mimeType: "image/jpeg" });
  expect(stored!.size).toBeLessThan(photo.length);
  expect(await pixels(page, stored!.url)).toEqual([800, 1600]);

  // A photo kleaf can't read is refused with the reason, and nothing is added.
  await page.locator('input[type="file"]').setInputFiles({ name: "IMG_0001.HEIC", mimeType: "image/heic", buffer: Buffer.from("not read") });
  await expect(page.getByText(/kleaf can't read HEIC photos/).first()).toBeVisible();
  expect(await rpc(page, "files.listRecordFiles", { recordId: vehicle.publicId })).toHaveLength(1);

  // Shown large, and saved as a copy where the person chooses.
  await row.getByRole("button", { name: "Show left door.jpg" }).click();
  const large = page.getByRole("dialog", { name: "left door.jpg" });
  await expect(large.getByRole("img", { name: "left door.jpg" })).toBeVisible();
  const copy = join(space.dir, "copy.jpg");
  await answerSaveDialog(app, copy);
  await large.getByRole("button", { name: "Save a copy" }).click();
  await expect.poll(() => { try { return readFileSync(copy).length; } catch { return 0; } }).toBe(stored!.size);
  await large.getByRole("button", { name: "Close", exact: true }).click();
  await expect(large).toBeHidden();

  // A PDF on the expense, from the side of its dialog.
  await goTo(page, "/operations/suppliers-orders?tab=expenses");
  await page.getByRole("row").filter({ hasText: "Electricity" }).getByRole("button", { name: "Edit expense" }).click();
  await page.getByRole("button", { name: "Files", exact: true }).click();
  const files = page.getByRole("dialog").filter({ hasText: expense.id });
  await files.locator('input[type="file"]').setInputFiles({ name: "receipt.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nreceipt") });
  await expect(files.getByText("receipt.pdf")).toBeVisible();
  expect(await rpc(page, "files.listRecordFiles", { recordId: expense.id })).toMatchObject([{ name: "receipt.pdf", mimeType: "application/pdf", size: 16 }]);

  // Both are there after a lock.
  await clickMenu(app, "lock");
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await unlock(page);
  await goTo(page, vehiclePage);
  await expect(row).toBeVisible();
  expect(await pixels(page, stored!.url)).toEqual([800, 1600]);
  expect(await rpc(page, "files.listRecordFiles", { recordId: expense.id })).toHaveLength(1);

  // Deleted after a confirmation, for good: History lists it and offers no undo.
  await row.getByRole("button", { name: "Delete file" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete file" });
  await holdToConfirm(confirm.getByRole("button", { name: "Hold to delete" }));
  await expect(page.getByText("No files yet.")).toBeVisible();
  const { entries } = await rpc(page, "activity.list", { entityId: vehicle.publicId });
  expect(entries[0]).toMatchObject({ action: "delete", entityType: "record_file", entityLabel: "left door.jpg", reversible: false });
  expect(failures).toEqual([]);
});
