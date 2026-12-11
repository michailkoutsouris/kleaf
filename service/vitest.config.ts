import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The window's modules some tests compare against (field-limits.test.ts) import through "@".
  resolve: { alias: { "@": path.resolve(__dirname, "../src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "src/**/*.test.ts"],
    exclude: ["node_modules/**", "dist/**", "tests/local/**"],
    restoreMocks: true,
  },
});
