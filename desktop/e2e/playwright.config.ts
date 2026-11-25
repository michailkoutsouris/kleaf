import { defineConfig } from "@playwright/test";

// Drives the unpackaged desktop app (run `bun run desktop:build` first, as
// `bun run test:desktop` does). Each test launches its own app with a fresh
// user-data folder and fresh business files.
export default defineConfig({
  testDir: ".",
  outputDir: "../../test-results/desktop",
  // CI's packaged runs share slow runners (Windows arm64 above all): more time there.
  timeout: process.env.KORVIN_APP ? 180_000 : 90_000,
  expect: { timeout: process.env.KORVIN_APP ? 30_000 : 15_000 },
  workers: 1,
  reporter: [["list"]],
});
