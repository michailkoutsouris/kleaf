// The synthetic sample business file (issue #68): `bun run sample` makes it,
// and the desktop app opens and unlocks it like any other business file, with
// the dashboard and the module pages showing its records. With KLEAF_APP set
// this runs on the packaged test build.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { goTo, launch, rpc, unlock, workspace } from "./app";

// The sample-only passphrase documented in CONTRIBUTING.md.
const SAMPLE_PASSPHRASE = "sample business only";
const SERVICE = fileURLToPath(new URL("../../service", import.meta.url));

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

test("the sample business file opens and unlocks, and the dashboard and module pages show its records", async () => {
  const file = join(space.dir, "Sample.kleaf");
  const made = spawnSync("bun", ["run", "sample", file, "--seed", "1"], { cwd: SERVICE, encoding: "utf8", timeout: 120_000 });
  expect(made.status, made.stderr).toBe(0);
  expect(made.stdout).toContain(`Passphrase:   ${SAMPLE_PASSPHRASE}`);

  ({ app, page } = await launch(space.userData, {}, [file]));
  await unlock(page, SAMPLE_PASSPHRASE);
  await expect(page).toHaveURL(/^app:\/\/kleaf\/dashboard/);
  await expect(page.getByRole("heading", { name: /^Needs attention/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Φίλτρο λαδιού/ }).first()).toBeVisible(); // low stock

  const [customer] = await rpc(page, "customers.listCustomers");
  const [vehicle] = await rpc(page, "vehicles.listVehicles");
  const [booking] = await rpc(page, "bookings.listBookings");
  const [staff] = await rpc(page, "personnel.listPersonnel");
  for (const [path, text] of [
    ["/operations/customers", customer.fullName],
    ["/operations/inventory", "Τακάκια φρένων"],
    ["/operations/products-services", "Σέρβις αυτοκινήτου"],
    ["/operations/suppliers-orders", "Ανταλλακτικά Δείγμα ΑΕ"],
    ["/operations/vehicles", vehicle.model],
    ["/operations/accommodation", booking.guestName],
    ["/operations/personnel", staff.firstName],
    ["/operations/locations", "Συνεργείο"],
  ] as const) {
    await goTo(page, path);
    await expect(page.getByText(text).first(), path).toBeVisible();
  }
});
