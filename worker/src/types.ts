import type { SyncHubBase } from "./durable/SyncHub";

// Workers Rate Limiting binding (open-beta "unsafe" binding — no lib type yet).
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

// Bindings + vars available on the Worker `env`. Mirrors wrangler.jsonc and
// the secrets documented in .dev.vars.example.
export interface Env {
  // Bindings
  FILES: R2Bucket;
  SYNC_HUB: DurableObjectNamespace<SyncHubBase>;
  // Rate limits (optional: middleware soft-fails when absent, e.g. older dev
  // environments). See wrangler.jsonc "unsafe.bindings".
  RL_AUTH?: RateLimiter;
  RL_RPC?: RateLimiter;
  RL_EXTERNAL?: RateLimiter;

  // Vars
  APP_VERSION: string;
  // "production" (wrangler.jsonc vars) | "development" (.dev.vars). Distinguishes
  // the live deploy from local dev (which uses a separate Neon branch).
  APP_ENV?: string;
  // Compatibility rollout gate. Enable only after all supported clients send
  // X-Korvin-Organization-Id on organization-scoped business requests.
  SYNC_ENFORCE_ORG_HEADER?: string;

  // Database (Neon Postgres) — connection string from the Cloudflare↔Neon
  // integration / `wrangler secret put DATABASE_URL`.
  DATABASE_URL: string;
  // Neon control-plane usage monitoring. NEON_API_KEY should be a
  // project-scoped read key; project id and allowance are non-secret vars.
  NEON_API_KEY?: string;
  NEON_PROJECT_ID?: string;
  NEON_COMPUTE_HOUR_LIMIT?: string;

  // Secrets / config (from .dev.vars locally, `wrangler secret put` in prod)
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  FRONTEND_URL?: string;
  CORS_ORIGINS?: string;
  PASSKEY_RP_ID?: string;

  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  RESEND_FROM_NAME?: string;
  RESEND_REPLY_TO?: string;

  TURNSTILE_ENABLED?: string;
  TURNSTILE_SECRET_KEY?: string;

  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
  MICROSOFT_TENANT_ID?: string;
  FACEBOOK_CLIENT_ID?: string;
  FACEBOOK_CLIENT_SECRET?: string;

  // External integrations (Phase 5). Routes degrade to 503 when unset.
  GOOGLE_PLACES_API_KEY?: string;
  GEMI_API_KEY?: string;

  // Error tracking (optional): set via `wrangler secret put SENTRY_DSN` to
  // enable Sentry; absent = no-op.
  SENTRY_DSN?: string;

  // B.R.O. agent (Business Records Orchestrator).
  // Secret: `wrangler secret put ANTHROPIC_API_KEY` (local: .dev.vars).
  // Routes degrade to 503 when unset or when BRO_ENABLED === "false".
  ANTHROPIC_API_KEY?: string;
  BRO_ENABLED?: string;
  BRO_MODEL?: string; // default "claude-sonnet-5"
  BRO_DAILY_TOKEN_BUDGET?: string; // per-org tokens/day, default 2000000
  BRO_EXTRACT_MODEL?: string; // bulk-ingest extraction model, default "claude-haiku-4-5"

  // ── myDATA (ΑΑΔΕ) transmission — dormant until MYDATA_ENABLED === "true"
  // AND the org saves its AADE credentials (org-level, mydata_credentials).
  // MYDATA_MOCK is for test scripts ONLY (deterministic fake marks, no HTTP) —
  // never set it in deployed environments.
  MYDATA_ENABLED?: string;
  MYDATA_MOCK?: string;

  // ── Billing (Polar.sh) — dormant until BILLING_ENABLED === "true". While
  // unset/false, entitlements resolve to UNLIMITED and B.R.O. keeps its legacy
  // per-org daily token cap, so nothing gates. ───────────────────────────────
  BILLING_ENABLED?: string;
  // Polar API. Secret: `wrangler secret put POLAR_ACCESS_TOKEN` / POLAR_WEBHOOK_SECRET.
  // Routes degrade to 503 when the access token is unset.
  POLAR_ACCESS_TOKEN?: string;
  POLAR_WEBHOOK_SECRET?: string;
  POLAR_SERVER?: string; // "sandbox" | "production"
  POLAR_ORG_ID?: string;
  // Polar product ids (non-secret vars) — set after creating the sandbox/prod
  // products; consumed by the product↔plan map in lib/polar.ts.
  POLAR_PRODUCT_STARTER?: string;
  POLAR_PRODUCT_GROWTH?: string;
  POLAR_PRODUCT_BUSINESS?: string;
  POLAR_PRODUCT_ENTERPRISE?: string;
  POLAR_PRODUCT_STARTER_ANNUAL?: string;
  POLAR_PRODUCT_GROWTH_ANNUAL?: string;
  POLAR_PRODUCT_BUSINESS_ANNUAL?: string;
  POLAR_PRODUCT_TOPUP?: string;

  // Platform admin: comma-separated hardcoded user ids. This is the only console
  // admin source.
  PLATFORM_ADMIN_USER_IDS?: string;
  CONSOLE_URL?: string; // https://console.lmkorvin.com
  // Arms the admin console: registers the Better Auth admin() plugin and flips
  // the cookie to .lmkorvin.com. DORMANT until "true" — deploy this code without
  // it and auth is unchanged (no admin columns required, no forced re-login).
  // Only set it AFTER auth:migrate + db:migrate(0015) have run on prod.
  CONSOLE_ENABLED?: string;
}
