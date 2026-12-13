// What the window tells the person about a failure, in one place. A coded
// failure (the local service's or the desktop shell's, src/shared/errors.ts)
// is worded by its code where the window has its own words for it, else by the
// service's message: a translation key, its slots filled from `params`. Any
// other error by its message. Display code never reads `error.message` itself.
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import {
  isErrorCode,
  messageText,
  type DeleteBlockedDetails,
  type Dependent,
  type ErrorBody,
  type ErrorCode,
} from "@/shared/errors";

export type { Dependent };

const GENERIC = "Something went wrong. Please try again.";

/** The window's own words for a code, where the service's message is not what the person should read. */
const CODE_TEXT: Partial<Record<ErrorCode, string>> = {
  WRONG_PASSPHRASE: "The passphrase is not correct. Check it and try again.",
  SERVICE_UNREACHABLE: "kleaf's local service did not answer. Please try again.",
  RECORD_NOT_FOUND: "This record no longer exists. Close it and reload the list.",
  VERSION_CONFLICT: "This record changed elsewhere. Your unsaved changes were kept for review.",
};

type CodedError<C extends ErrorCode = ErrorCode> = C extends ErrorCode
  ? Partial<Omit<ErrorBody<C>, "code">> & { code: C }
  : never;

/** A failure with a known code: the transport's RpcError or a desktop shell reply's body, narrowed by `code`. */
export function codedError(error: unknown): CodedError | null;
export function codedError<C extends ErrorCode>(error: unknown, code: C): CodedError<C> | null;
export function codedError(error: unknown, code?: ErrorCode): CodedError | null {
  if (typeof error !== "object" || error === null || !("code" in error) || !isErrorCode(error.code)) return null;
  if (code !== undefined && error.code !== code) return null;
  return error as CodedError;
}

/** One group of dependents in words, "3 × Repair orders": the count formatted, the label translated. */
export const dependentText = ({ label, count }: Dependent) => `${formatNumber(count)} × ${t(label)}`;

/** A refused delete names what still uses the record (its DELETE_BLOCKED analysis); a refused cascade only what can't go with it. */
function blockedText(details: DeleteBlockedDetails | undefined) {
  const { blockers = [], manual = [] } = details ?? {};
  const rows = manual.length ? manual : blockers;
  if (!rows.length) return null;
  const records = rows.map(dependentText).join(", ");
  return t("Still used by {{records}}. Remove or reassign those first.", { records });
}

/**
 * What to tell the person about `error`, translated. `fallback` (an English
 * key) words a failure that carries no reason of its own: an internal error,
 * or something that is not an error at all.
 */
export function errorText(error: unknown, fallback: string = GENERIC): string {
  const coded = codedError(error);
  if (coded) {
    if (coded.code === "DELETE_BLOCKED") {
      const blocked = blockedText(coded.details);
      if (blocked) return blocked;
    }
    const own = CODE_TEXT[coded.code];
    if (own) return t(own);
    if (coded.code === "INTERNAL_ERROR" || !coded.message) return t(fallback);
    return messageText(coded, t);
  }
  // eslint-disable-next-line no-restricted-syntax -- the one place a plain error's message is read
  return t(error instanceof Error && error.message ? error.message : fallback);
}

/** The destructive toast of a failed action: its title, and why. */
export const errorToast = (title: string, error: unknown, fallback?: string) =>
  toast({ title, description: errorText(error, fallback), variant: "destructive" });
