import { useEffect } from "react";

import { setBusinessTimeZone, useBusinessTimeZone } from "@/lib/formats";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

/**
 * Keeps the app's business time zone (src/lib/formats.ts) on the business
 * file's setting, and re-renders the tree when it changes, so every "today"
 * follows it: a change in Settings, or from another window, applies at once.
 */
export function useBusinessTimeZoneSync() {
  const { data } = useRpcQuery<{ timeZone?: string }>(api.settings.getSettings, {});
  useEffect(() => {
    if (data?.timeZone) setBusinessTimeZone(data.timeZone);
  }, [data?.timeZone]);
  useBusinessTimeZone();
}
