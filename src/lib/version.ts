/**
 * Canonical app version, injected at build time from package.json via vite.config.ts.
 *
 * Usage:
 *   import { APP_VERSION } from "@/lib/version";
 */
declare const __APP_VERSION__: string;

export const APP_VERSION: string = __APP_VERSION__;
