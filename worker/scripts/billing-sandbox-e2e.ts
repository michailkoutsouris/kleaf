// Manual live Polar sandbox check (real API call) — NOT part of the auto suite.
// Needs real POLAR_* creds. Run from worker/:
//   export POLAR_ACCESS_TOKEN=... POLAR_SERVER=sandbox POLAR_PRODUCT_GROWTH=...
//   bun scripts/billing-sandbox-e2e.ts
import { createCheckout } from "../src/lib/polar";
import type { Env } from "../src/types";

const env = {
  POLAR_ACCESS_TOKEN: process.env.POLAR_ACCESS_TOKEN,
  POLAR_SERVER: process.env.POLAR_SERVER || "sandbox",
} as Env;
if (!env.POLAR_ACCESS_TOKEN) {
  console.error("POLAR_ACCESS_TOKEN required");
  process.exit(1);
}
const productId = process.env.POLAR_PRODUCT_GROWTH;
if (!productId) {
  console.error("POLAR_PRODUCT_GROWTH required");
  process.exit(1);
}

try {
  const url = await createCheckout(env, {
    organizationId: `sandbox-e2e-${Date.now()}`,
    productId,
    successUrl: "http://localhost:8080/settings/billing?checkout=success",
    customerEmail: "e2e@test.gr",
  });
  console.log("✓ live sandbox checkout created:");
  console.log("  " + url);
  process.exit(0);
} catch (e) {
  console.error("✗ checkout failed:", e instanceof Error ? e.message : e);
  process.exit(1);
}
