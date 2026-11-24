import { defineConfig } from "drizzle-kit";

// `drizzle-kit generate` works offline from the schema. `migrate` / `push`
// need DATABASE_URL pointing at the Neon database (placeholder until testing).
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  casing: "snake_case",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgresql://placeholder",
  },
});
