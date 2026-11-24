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
  FRONTEND_URL?: string;
  // HMAC key for the short-lived avatar upload tokens (lib/uploadToken.ts).
  UPLOAD_TOKEN_SECRET: string;
  CORS_ORIGINS?: string;

  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  RESEND_FROM_NAME?: string;
  RESEND_REPLY_TO?: string;

  TURNSTILE_ENABLED?: string;
  TURNSTILE_SECRET_KEY?: string;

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
}
