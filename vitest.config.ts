import type { UserConfig } from "vite";
import { defineConfig } from "vitest/config";

import viteConfig from "./vite.config";

// The app's own define (__APP_VERSION__) and alias (@), so a test builds the code as the app does.
export default defineConfig((env) => {
  // vite.config.ts returns its config directly, never a promise.
  const vite = viteConfig(env) as UserConfig;
  return {
    define: vite.define,
    resolve: vite.resolve,
    test: {
      clearMocks: true,
      restoreMocks: true,
      unstubGlobals: true,
      projects: [
        {
          extends: true,
          test: {
            name: "window",
            include: ["src/**/*.test.{ts,tsx}"],
            environment: "jsdom",
            setupFiles: ["./src/test/setup.ts"],
          },
        },
        {
          extends: true,
          test: {
            name: "node",
            include: ["tools/**/*.test.ts", "desktop/**/*.test.ts"],
            exclude: ["desktop/e2e/**"],
            environment: "node",
          },
        },
      ],
    },
  };
});
