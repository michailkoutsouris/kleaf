import { useEffect } from "react";

import { setBusinessCountry } from "@/lib/business-countries";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

/** Keeps the app's business country (src/lib/business-countries.ts) on the business file's setting. */
export function useBusinessCountrySync() {
  const { data } = useRpcQuery<{ country?: string | null }>(api.settings.getSettings, {});
  useEffect(() => setBusinessCountry(data?.country), [data?.country]);
}
