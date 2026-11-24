import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  // Parse allowed hosts from environment variable or use defaults
  const defaultAllowedHosts = [
    process.env.VITE_ALLOWED_HOSTS,
  ].filter((host): host is string => Boolean(host));
  const envAllowedHosts = env.VITE_ALLOWED_HOSTS
    ? env.VITE_ALLOWED_HOSTS.split(",").map((h) => h.trim())
    : [];
  const allowedHosts = [...new Set([...defaultAllowedHosts, ...envAllowedHosts])];

  const port = parseInt(env.VITE_DEV_PORT || env.FRONTEND_PORT || "8080", 10);
  // Dev: proxy /api → the local service's dev HTTP adapter (`bun run dev:local`).
  const backendTarget =
    env.VITE_API_PROXY_TARGET ||
    process.env.VITE_API_PROXY_TARGET ||
    "http://127.0.0.1:8787";

  // APP_VERSION from .env — the single canonical version source.
  // process.env covers Docker builds (ARG→ENV); loadEnv covers local dev (.env file).
  const appVersion = process.env.APP_VERSION || env.APP_VERSION || "dev";

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    server: {
      middlewareMode: false,
      host: "0.0.0.0",
      strictPort: true,
      allowedHosts,
      port,
      watch: {
        usePolling: env.CHOKIDAR_USEPOLLING === "true",
      },
      proxy: {
        "/api": {
          target: backendTarget,
          changeOrigin: true,
          secure: false,
        },
      },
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
