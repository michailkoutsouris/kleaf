import { SonnerToaster } from "@/components/ui/sonner";

/**
 * App-wide toast viewport.
 *
 * Toast rendering moved from the Radix-based stack to `sonner`. This shim is
 * kept so `App.tsx` (and any other callers that import `Toaster`) doesn't need
 * to change — it simply mounts the configured `SonnerToaster`.
 */
export function Toaster() {
  return <SonnerToaster />;
}
