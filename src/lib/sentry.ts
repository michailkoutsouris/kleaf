// Sentry error + performance tracking for the SPA. Off unless a build sets
// VITE_SENTRY_DSN; the offline desktop app removes error reporting entirely.
import * as Sentry from "@sentry/react";
import { useEffect } from "react";
import {
  createRoutesFromChildren,
  matchRoutes,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { APP_VERSION } from "@/lib/version";

const SENTRY_DSN: string | undefined = import.meta.env.VITE_SENTRY_DSN;

export function initSentry(): void {
  Sentry.init({
    dsn: SENTRY_DSN,
    // Production builds only — `bun run dev` stays quiet.
    enabled: import.meta.env.PROD && Boolean(SENTRY_DSN),
    environment: import.meta.env.MODE,
    release: APP_VERSION,
    integrations: [
      // Route-aware page-load + navigation transactions (react-router v6).
      Sentry.reactRouterV6BrowserTracingIntegration({
        useEffect,
        useLocation,
        useNavigationType,
        createRoutesFromChildren,
        matchRoutes,
      }),
    ],
    // Structured logs + tracing; 100% sampling is fine at alpha traffic —
    // lower it when real usage makes full tracing noisy/expensive.
    enableLogs: true,
    tracesSampleRate: 1.0,
    // Only trace API calls to our own origin (never third parties).
    tracePropagationTargets: [/^\/api\//],
  });
}

export { Sentry };
