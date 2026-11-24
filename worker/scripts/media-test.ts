// Direct test for Phase 5 R2 media: upload token + avatar setters.
//   DATABASE_URL=... bun scripts/media-test.ts
import { getDb } from "../src/db/client";
import { signUploadToken, verifyUploadToken } from "../src/lib/uploadToken";
import { customerHandlers } from "../src/routes/customers";
import { inventoryHandlers } from "../src/routes/inventory";
import { mediaHandlers } from "../src/routes/media";
import type { Env } from "../src/types";

const deletedKeys: string[] = [];
const putKeys: string[] = [];
const filesStub = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete: async (k: string) => { deletedKeys.push(k); },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  put: async (k: string) => { putKeys.push(k); return {} as any; },
  get: async () => null,
};
const env = {
  DATABASE_URL: process.env.DATABASE_URL,
  BETTER_AUTH_SECRET: "test-secret-for-media-0123456789",
  BETTER_AUTH_URL: "https://api.example.com/",
  FILES: filesStub,
} as unknown as Env;
const db = getDb(env);
const session = {
  userId: "u-media", organizationId: `media-org-${Date.now()}`, role: "owner",
  user: { id: "u-media", email: "m@test" },
};
const all = { ...customerHandlers, ...inventoryHandlers, ...mediaHandlers };
const call = (name: string, args: Record<string, unknown> = {}): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// ── upload token round-trip ────────────────────────────────────────────────
const t0 = 1_000_000_000_000;
const token = await signUploadToken(env, { orgId: "org1", userId: "user1" }, t0);
const claims = await verifyUploadToken(env, token, t0 + 1000);
check("token verifies", claims?.orgId === "org1" && claims?.userId === "user1");
check("token expired rejected", (await verifyUploadToken(env, token, t0 + 6 * 60 * 1000)) === null);
check("token tampered rejected", (await verifyUploadToken(env, token.slice(0, -2) + "xy", t0 + 1000)) === null);
check("token empty rejected", (await verifyUploadToken(env, "", t0)) === null);

// ── generateAvatarUploadUrl ────────────────────────────────────────────────
const url = await call("media.generateAvatarUploadUrl");
check("upload url shape", typeof url === "string" && url.startsWith("https://api.example.com/api/files?token="));
const urlToken = decodeURIComponent(new URL(url).searchParams.get("token") ?? "");
check("upload url token valid", (await verifyUploadToken(env, urlToken, Date.now())) !== null);

// ── customer avatar ────────────────────────────────────────────────────────
const cust = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Ava", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const a1 = await call("customers.updateCustomerAvatar", { id: cust.publicId, storageId: "key-aaa" });
check("customer avatar set", a1.avatarKey === "key-aaa" && a1.avatarUrl === "/api/files/key-aaa");
const a2 = await call("customers.updateCustomerAvatar", { id: cust.publicId, storageId: "key-bbb" });
check("customer avatar replaced", a2.avatarUrl === "/api/files/key-bbb");
check("old customer avatar deleted from R2", deletedKeys.includes("key-aaa"));
const a3 = await call("customers.updateCustomerAvatar", { id: cust.publicId, storageId: null });
check("customer avatar cleared", a3.avatarKey === null && a3.avatarUrl === null);
check("cleared customer avatar deleted from R2", deletedKeys.includes("key-bbb"));

// ── supplier avatar ────────────────────────────────────────────────────────
const sup = await call("inventory.upsertInventorySupplier", { name: "Acme", clientMutationId: "s1" });
const s1 = await call("inventory.updateInventorySupplierAvatar", { id: sup.id, storageId: "sup-key-1" });
check("supplier avatar set", s1.avatarUrl === "/api/files/sup-key-1");
const s2 = await call("inventory.updateInventorySupplierAvatar", { id: sup.id, storageId: null });
check("supplier avatar cleared", s2.avatarUrl === null);
check("old supplier avatar deleted from R2", deletedKeys.includes("sup-key-1"));

// ── guards ─────────────────────────────────────────────────────────────────
let threw = "";
try { await call("customers.updateCustomerAvatar", { id: "CUS-NOPE0000", storageId: "x" }); } catch (e: any) { threw = e.message; }
check("missing customer 404", /not found/i.test(threw), threw);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
