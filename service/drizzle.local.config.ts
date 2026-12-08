import { defineConfig } from "drizzle-kit";

// The business file's SQLite migration chain (ADR-0002), from the one baseline
// of the open-source release. `bun run db:generate:local` works offline.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/local/schema.ts",
  out: "./drizzle-local",
  casing: "snake_case",
});
