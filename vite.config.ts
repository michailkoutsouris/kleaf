import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  // APP_VERSION: from the environment (a release build sets it), else a local .env file.
  const appVersion = process.env.APP_VERSION || env.APP_VERSION || "dev";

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
