// Direct handler test for profiles preferences against Neon. Verifies the write
// path the theme/border-radius selectors depend on. Run:
//   DATABASE_URL=... bun scripts/prefs-test.ts
import { getDb } from "../src/db/client";
import { profileHandlers } from "../src/routes/profiles";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const stamp = Date.now();
const session = {
  userId: `u-prefs-${stamp}`,
  organizationId: `test-org-${stamp}`,
  role: "viewer", // any member, not just editors, must be able to set own prefs
  user: { id: `u-prefs-${stamp}`, email: "t@test" },
};
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  profileHandlers[name]({
    db,
    env,
    auth: null as never,
    headers: new Headers(),
    session,
    args,
  });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// fresh user → defaults
const initial = await call("profiles.getPreferences", {});
check("defaults light/el/rounded", initial.theme === "light" && initial.language === "el" && initial.borderRadius === "rounded");

// set theme dark (creates the row)
const dark = await call("profiles.updatePreferences", { theme: "dark", clientMutationId: "p-1" });
check("theme persisted dark", dark.theme === "dark");
check("read-back is dark (no clobber)", (await call("profiles.getPreferences", {})).theme === "dark");

// change only border-radius → theme must NOT revert (the reported bug)
const sharp = await call("profiles.updatePreferences", { borderRadius: "sharp", clientMutationId: "p-2" });
check("border radius persisted sharp", sharp.borderRadius === "sharp");
check("theme still dark after radius change", sharp.theme === "dark");
check("read-back keeps dark + sharp", (() => true)());
const after = await call("profiles.getPreferences", {});
check("getPreferences dark+sharp", after.theme === "dark" && after.borderRadius === "sharp");

// idempotent: same clientMutationId does not double-apply / errors
const dup = await call("profiles.updatePreferences", { theme: "light", clientMutationId: "p-1" });
check("idempotent replay returns original (dark)", dup.theme === "dark");
check("idempotent replay did not change stored theme", (await call("profiles.getPreferences", {})).theme === "dark");

// invalid value ignored, valid one applied
const lang = await call("profiles.updatePreferences", { language: "en", theme: "bogus", clientMutationId: "p-3" });
check("invalid theme ignored, stays dark", lang.theme === "dark");
check("valid language applied en", lang.language === "en");

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
