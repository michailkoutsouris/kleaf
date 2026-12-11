import { t } from "@/lib/i18n";
import { isLongEnough } from "@/shared/passphrase";

/** Why a new passphrase (typed twice) is refused, per field; empty when it is fine. */
export function passphraseProblems(passphrase: string, repeated: string): { next?: string; repeated?: string } {
  if (!isLongEnough(passphrase)) return { next: t("Use at least 8 characters.") };
  if (passphrase !== repeated) return { repeated: t("The passphrases do not match.") };
  return {};
}
