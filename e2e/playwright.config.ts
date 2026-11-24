import { defineConfig } from "@playwright/test";

/**
 * Playwright configuration for LM Korvin E2E tests.
 *
 * These tests run against the local Vite + Worker development servers.
 * The BASE_URL env var controls which URL the tests target:
 *   - Default local Vite origin: http://localhost:8080
 *   - Override for an explicitly selected test deployment when required
 */
export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  retries: 0,
  workers: 1, // sequential — shared DB state
  reporter: [["list"]],
  use: {
    baseURL: process.env.BASE_URL || "http://localhost:8080",
    // No real browser state to preserve between tests
    storageState: undefined,
    // Screenshot on failure for debugging
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
});
