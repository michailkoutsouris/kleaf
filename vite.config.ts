import { defineConfig, loadEnv, type Plugin } from "vite";
import { buildSync } from "esbuild";
import react from "@vitejs/plugin-react-swc";
import { readFileSync } from "node:fs";
import path from "path";
import { componentTagger } from "lovable-tagger";

// /boot.js, which index.html runs before the first paint, built from
// src/boot.ts so it shares the preference keys with the app. A classic script,
// not a module: a module runs after the page may already have painted.
function bootScript(): Plugin {
  const build = () =>
    buildSync({ entryPoints: ["src/boot.ts"], bundle: true, format: "iife", minify: true, target: "chrome120", write: false })
      .outputFiles[0].text;
  return {
    name: "kleaf-boot-script",
    configureServer(server) {
      server.middlewares.use("/boot.js", (_request, response) => {
        response.setHeader("Content-Type", "text/javascript");
        response.end(build());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "boot.js", source: build() });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  // The version is package.json's; APP_VERSION (the environment or a local .env file) overrides it
  // for builds that must claim another one (CI's older-version packages).
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  const appVersion = process.env.APP_VERSION || env.APP_VERSION || version;

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    // Dev only: the window on this computer, with /api proxied to the local
    // service's dev HTTP adapter (`bun run dev:local`).
    server: {
      host: "127.0.0.1",
      port: 8080,
      strictPort: true,
      proxy: { "/api": "http://127.0.0.1:8787" },
    },
    plugins: [
      react(),
      bootScript(),
      mode === "development" && componentTagger(),
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      chunkSizeWarningLimit: 3500,
      rollupOptions: {
        output: {
          entryFileNames: "assets/app-[hash].js",
          manualChunks: {
            "vendor-react": ["react", "react-dom", "react-router-dom"],
            "vendor-radix": [
              "@radix-ui/react-dialog",
              "@radix-ui/react-popover",
              "@radix-ui/react-select",
              "@radix-ui/react-tabs",
              "@radix-ui/react-tooltip",
              "@radix-ui/react-dropdown-menu",
              "@radix-ui/react-scroll-area",
            ],
            "vendor-recharts": ["recharts"],
          },
        },
      },
    },
  };
});
