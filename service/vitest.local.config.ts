import { defineConfig } from "vitest/config";

// Seam 1: the local service on real encrypted business files. These load the
// SQLite3 Multiple Ciphers addon, so they run on Node (Bun 1.3.x crashes on it).
// Seam 2 (tests/local/mcp-bridge.test.ts) runs here too, on the bridge built first.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/local/**/*.test.ts"],
    globalSetup: ["tests/local/native-setup.ts"],
    testTimeout: 30_000,
    restoreMocks: true,
  },
});
