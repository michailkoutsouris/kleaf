import path from "node:path";
import { defineConfig } from "vitest/config";

// The service's checks that need no business file. The ones that open one
// run under vitest.local.config.ts.
export default defineConfig({
  // The window's modules some tests compare against (field-limits.test.ts) import through "@".
  resolve: { alias: { "@": path.resolve(__dirname, "../src") } },
  test: {
    environment: "node",
    include: ["tests/*.test.ts"],
    restoreMocks: true,
  },
});
