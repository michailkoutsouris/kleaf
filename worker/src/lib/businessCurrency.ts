// The business currency for the handlers still on Postgres: the one currency a
// record that names none is saved in. There is no default currency.
import { eq } from "drizzle-orm";

import type { Db } from "../db/client";
import { settings } from "../db/schema";
import { normalizeCurrencyCode } from "./normalize";

/** The business currency (ISO 4217), or null while none is chosen. */
export async function businessCurrency(db: Db, organizationId: string): Promise<string | null> {
  const [row] = await db
    .select({ currency: settings.currency })
    .from(settings)
    .where(eq(settings.organizationId, organizationId))
    .limit(1);
  return normalizeCurrencyCode(row?.currency);
}
