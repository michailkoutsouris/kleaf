import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";

import { openConnection } from "../../src/local/database";
import { ARGON2_FLOOR, parseEnvelope, unwrapWithPassphrase } from "../../src/local/envelope";
import { BUSINESS_FILE } from "../../../src/shared/business-file";
import { createLocalService } from "../../src/local/service";
import type { CountrySetup } from "../../src/local/business-settings";
import type { LocalService } from "../../src/local/service";
import type { ChangeSource } from "../../src/routes/types";
import type { RpcName } from "../../../src/shared/rpc-catalogue";
import { PASSPHRASE } from "../passphrase";

export { PASSPHRASE };


export type ServiceOptions = Parameters<typeof createLocalService>[0];

/** A temp folder removed when the test ends. */
export async function tempFolder() {
  const dir = await mkdtemp(join(tmpdir(), "kleaf-test-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** The setup a test business file takes unless it names one: Other (no country rules, no taxes) in euros. */
export const SETUP: CountrySetup = { country: "OTHER", currency: "EUR" };

/**
 * A fresh, unlocked business file in a temp folder, set up for `setup`'s
 * business country. The passphrase slot uses the RFC 9106 floor instead of
 * a calibrated cost, so each test stays fast.
 */
export async function freshBusinessFile(options: ServiceOptions = {}, setup: CountrySetup = SETUP) {
  const path = join(await tempFolder(), "Test business.kleaf");
  const service = createLocalService({ argon2: ARGON2_FLOOR, ...options });
  const { recoveryKey } = await service.create(path, PASSPHRASE, setup);
  onTestFinished(async () => void (await service.lock()));
  return { service, path, recoveryKey };
}

/**
 * A second connection to a business file for raw SQL: read-only for
 * assertions, or `writable` to seed rows directly or plant a failure. It
 * unwraps the data key with the test passphrase, as the service does.
 */
export async function inspect(path: string, { writable = false } = {}) {
  const envelope = parseEnvelope(await readFile(join(path, BUSINESS_FILE.envelope), "utf8"));
  const dataKey = await unwrapWithPassphrase(envelope, PASSPHRASE);
  const conn = openConnection(join(path, BUSINESS_FILE.database), dataKey, { readOnly: !writable });
  onTestFinished(() => void conn.raw.close());
  return {
    /** Drizzle on the same connection, for calling exported helpers that take a database. */
    db: conn.db,
    all: (sql: string, ...params: unknown[]) => conn.raw.prepare(sql).all(...params) as any[],
    run: (sql: string, ...params: unknown[]) => conn.raw.prepare(sql).run(...params),
    close: () => conn.raw.close(),
  };
}

/** SHA-256 of every file in a folder, by name: proves a step changed nothing on disk. */
export async function fingerprint(folder: string) {
  const out: Record<string, string> = {};
  for (const name of (await readdir(folder)).sort()) {
    out[name] = createHash("sha256").update(await readFile(join(folder, name))).digest("hex");
  }
  return out;
}

/** An RPC as the window sends it, or as `source` (an agent, an import) does. */
export const call = <N extends RpcName>(
  service: Pick<LocalService, "dispatch">,
  name: N,
  args: Record<string, unknown> = {},
  source: ChangeSource = "desktop",
) => service.dispatch(name, args, source) as Promise<any>;

/** A change with a fresh clientMutationId, as every submit sends one. */
export const mutate = <N extends RpcName>(
  service: Pick<LocalService, "dispatch">,
  name: N,
  args: Record<string, unknown> = {},
  source: ChangeSource = "desktop",
) => call(service, name, { clientMutationId: crypto.randomUUID(), ...args }, source);

/** call and mutate bound to one service, for a test that talks to one business file. */
export const clientOf = (service: Pick<LocalService, "dispatch">) => ({
  call: <N extends RpcName>(name: N, args: Record<string, unknown> = {}, source: ChangeSource = "desktop") => call(service, name, args, source),
  mutate: <N extends RpcName>(name: N, args: Record<string, unknown> = {}, source: ChangeSource = "desktop") =>
    mutate(service, name, args, source),
});

/** A location saved as the window saves one: the place every record needs. */
export const addLocation = (service: Pick<LocalService, "dispatch">, name = "Shop", type = "store") =>
  mutate(service, "locations.upsertLocation", { name, type });

/** The customers' names, as the Customers list reads them. */
export const customerNames = async (service: Pick<LocalService, "dispatch">) =>
  ((await call(service, "customers.listCustomers")) as Array<{ fullName: string }>).map((customer) => customer.fullName);

/** A business file's key envelope as it lies on disk (the raw JSON). */
export const readEnvelope = async (path: string) => JSON.parse(await readFile(join(path, BUSINESS_FILE.envelope), "utf8"));

/** What a promise was refused with; fails the test when it resolves instead. */
export const refused = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: any) => error,
  );

/** A customer saved as the window saves one (a person in Greece unless `extra` says otherwise). */
export const saveCustomer = (service: Pick<LocalService, "dispatch">, fullName: string, extra: Record<string, unknown> = {}) =>
  mutate(service, "customers.upsertCustomer", { fullName, country: "GR", ...extra }) as Promise<{
    id: string;
    publicId: string;
    version: number;
    fullName: string;
  }>;

/** An inventory item's stock on hand, as the service reports it. */
export const stockOf = async (service: Pick<LocalService, "dispatch">, id: string) =>
  (await call(service, "inventory.getInventoryItem", { id })).currentStock as number;

/**
 * A settings change at the settings' current version, as the window sends one
 * (a change to a record names the version it read).
 */
export async function changeSettings(
  service: Pick<LocalService, "dispatch">,
  name: RpcName,
  args: Record<string, unknown>,
  source: ChangeSource = "desktop",
) {
  const { version } = await call(service, "settings.getSettings", {}, source);
  return mutate(service, name, { expectedVersion: version, ...args }, source);
}

/**
 * The version a record is at now, as `getter` reads it (a get by id, or a list
 * the record is in, bare or as `items`): what a change to it sends as `expectedVersion`.
 */
export async function versionOf(service: Pick<LocalService, "dispatch">, getter: RpcName, id: string) {
  const list = getter.includes(".list");
  const read = (await service.dispatch(getter, list ? {} : { id }, "desktop")) as any;
  const rows: Array<{ id?: string; publicId?: string; version: number }> | null = list ? (Array.isArray(read) ? read : read.items) : null;
  const row = rows ? rows.find((r) => r.id === id || r.publicId === id) : read;
  if (!row) throw new Error(`versionOf: ${getter} found no ${id}`);
  return row.version as number;
}

const INVOICED_SOURCES = {
  "invoices.createRepairOrderInvoice": "repairOrders.getRepairOrder",
  "invoices.createVehicleRentalInvoice": "rentalAgreements.getRentalAgreement",
  "invoices.createVehicleSaleInvoice": "vehicleSalesListings.getVehicleSalesListing",
} as const satisfies Partial<Record<RpcName, RpcName>>;

/** A repair order, rental or listing invoiced at its current version, as the window sends it. */
export const invoiceSource = async (
  service: Pick<LocalService, "dispatch">,
  name: keyof typeof INVOICED_SOURCES,
  args: Record<string, unknown> & { id: string },
) => mutate(service, name, { expectedVersion: await versionOf(service, INVOICED_SOURCES[name], args.id), ...args });
