// Config entry for the Better Auth CLI (`better-auth generate` / `migrate`).
// Runs in Node, so the Neon serverless driver needs a WebSocket impl; the
// Workers runtime provides one globally. Point DATABASE_URL at the Neon
// database before running the CLI (placeholder otherwise).
import { neonConfig, Pool } from "@neondatabase/serverless";
import { createAuth } from "./auth";
import type { Env } from "./types";

try {
  const ws = (await import("ws")).default;
  neonConfig.webSocketConstructor = ws as unknown as typeof WebSocket;
} catch {
  // ws is optional; only needed for the Node CLI, not the Workers runtime.
}

const connectionString =
  process.env.DATABASE_URL ?? "postgresql://placeholder/placeholder";

const stubEnv: Env = {
  FILES: {} as R2Bucket,
  SYNC_HUB: {} as Env["SYNC_HUB"],
  APP_VERSION: "dev",
  DATABASE_URL: connectionString,
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:8787",
  PASSKEY_RP_ID: "localhost",
  // The CLI must see the admin plugin so `auth:migrate` generates the Phase 4
  // admin columns (`user.banned`, `user.banReason`, `session.impersonatedBy`).
  CONSOLE_ENABLED: "true",
};

export const auth = createAuth(stubEnv, new Pool({ connectionString }));
