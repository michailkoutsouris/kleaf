// Phase 5b: profile own-avatar + GEMI lookup guards.
//   DATABASE_URL=... bun scripts/phase5b-test.ts
import { eq } from "drizzle-orm";
import { getDb } from "../src/db/client";
import { profiles } from "../src/db/schema";
import { lookupByAfm } from "../src/routes/external";
import { profileHandlers } from "../src/routes/profiles";
import type { Env } from "../src/types";

const deleted: string[] = [];
const env = {
  DATABASE_URL: process.env.DATABASE_URL,
  BETTER_AUTH_SECRET: "secret",
  BETTER_AUTH_URL: "https://api.example.com",
  FILES: { delete: async (k: string) => { deleted.push(k); }, put: async () => ({}), get: async () => null },
} as unknown as Env;
const db = getDb(env);
const userId = `u-prof-${Date.now()}`;
const session = { userId, organizationId: `prof-org-${Date.now()}`, role: "owner", user: { id: userId, email: "p@test" } };
const call = (name: string, args: Record<string, unknown> = {}): Promise<any> =>
  profileHandlers[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const profileRow = async () => (await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1))[0];

// ── profile own-avatar ─────────────────────────────────────────────────────
const r1 = await call("profiles.updateOwnAvatar", { storageId: "pk-1" });
check("own avatar url", r1.avatarUrl === "/api/files/pk-1");
check("profiles row created with key", (await profileRow())?.avatarKey === "pk-1");
const r2 = await call("profiles.updateOwnAvatar", { storageId: "pk-2" });
check("own avatar replaced", r2.avatarUrl === "/api/files/pk-2");
check("old own avatar deleted from R2", deleted.includes("pk-1"));
const r3 = await call("profiles.updateOwnAvatar", { storageId: null });
check("own avatar cleared", r3.avatarUrl === null && (await profileRow())?.avatarKey === null);
check("cleared own avatar deleted from R2", deleted.includes("pk-2"));

// ── GEMI lookup guards (no live API key in this env) ───────────────────────
const noKey = await lookupByAfm({} as Env, "123456789");
check("gemi 503 without key", noKey.status === 503);
const badAfm = await lookupByAfm({ GEMI_API_KEY: "x" } as Env, "12");
check("gemi 400 bad afm", badAfm.status === 400);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
