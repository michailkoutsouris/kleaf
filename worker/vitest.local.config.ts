import { defineConfig } from "vitest/config";

// Seam 1: the local service on real encrypted business files. These load the
// SQLite3 Multiple Ciphers addon, so they run on Node (Bun 1.3.x crashes on it).
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/local/**/*.test.ts"],
    testTimeout: 30_000,
  },
});
