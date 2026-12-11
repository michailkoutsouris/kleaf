import { defineConfig } from "@playwright/test";

import { harnessEnv } from "../env";

// Drives the unpackaged desktop app (run `bun run desktop:build` first, as
// `bun run test:desktop` does). Each test launches its own app with a fresh
// user-data folder and fresh business files.
export default defineConfig({
  testDir: ".",
  outputDir: "../../test-results/desktop",
  // CI's packaged runs share slow runners (Windows arm64 above all): more time there.
  timeout: harnessEnv("app") ? 180_000 : 90_000,
  expect: { timeout: harnessEnv("app") ? 30_000 : 15_000 },
  workers: 1,
  reporter: [["list"]],
  // On a pull request's run Playwright would fetch the base commit from GitHub for its report,
  // an outbound attempt of the harness's own that the blocked-egress gate then counts on Linux.
  captureGitInfo: { commit: false, diff: false },
});
