// Development only (scripts/dev-local.ts): which business files the dev HTTP
// adapter may serve. It has no sign-in or pairing, so only files whose
// passphrase is public, and so hold no real records, are opened for it.
import { isRpcError } from "../lib/rpc-error";
import { SAMPLE_PASSPHRASE } from "./sample-passphrase";
import type { LocalService } from "./service";

/** The development business file's passphrase: public, like the sample's. */
export const DEV_PASSPHRASE = "development only";

/**
 * Unlocks the selected business file with a public passphrase (the
 * development or the sample one) and refuses any other: a business file with
 * its own passphrase holds real records, which only the desktop app opens.
 */
export async function unlockForDev(service: LocalService) {
  for (const passphrase of [DEV_PASSPHRASE, SAMPLE_PASSPHRASE]) {
    try {
      await service.unlock({ passphrase });
      return;
    } catch (error) {
      if (!isRpcError(error) || error.code !== "WRONG_PASSPHRASE") throw error;
    }
  }
  throw new Error(
    "The dev server serves only business files with the development or the sample passphrase. Open a business file with its own passphrase in the desktop app.",
  );
}
