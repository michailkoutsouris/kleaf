import { defineConfig } from "drizzle-kit";

// The business file's SQLite migration chain (ADR-0002). It starts fresh: no
// hosted data is migrated. drizzle.config.ts keeps the Postgres chain until the
// last module is ported. `bun run db:generate:local` works offline.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/local/schema.ts",
  out: "./drizzle-local",
  casing: "snake_case",
});
