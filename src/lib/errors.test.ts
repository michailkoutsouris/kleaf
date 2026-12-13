import { describe, expect, it } from "vitest";

import { dependentText, errorText } from "@/lib/errors";
import { formatNumber } from "@/lib/formats";
import { setLanguage } from "@/lib/i18n";
import { RpcError } from "@/lib/rpc-client";
import type { ErrorBodyFor, ErrorCode } from "@/shared/errors";

const rpcError = <C extends ErrorCode>(
  code: C,
  message: string,
  extra: Partial<Omit<ErrorBodyFor<C>, "code" | "message" | "status">> = {},
) => new RpcError({ status: 400, code, message, ...extra });

describe("errorText", () => {
  it("translates the service's message", () => {
    setLanguage("el");
    expect(errorText(rpcError("HTTP_ERROR", "Title is required."))).toBe("Ο τίτλος είναι υποχρεωτικός.");
  });

  it("translates a message with slots by its template, then fills them", () => {
    setLanguage("el");
    const error = rpcError("DELETE_BLOCKED", "Still used by 2 × Sales. Remove or reassign those first.", {
      key: "Still used by {{records}}. Remove or reassign those first.",
      params: { records: "2 × Sales" },
    });
    expect(errorText(error)).toBe("Χρησιμοποιείται ακόμη από: 2 × Sales. Αφαιρέστε ή αλλάξτε πρώτα αυτές τις εγγραφές.");
  });

  it("words a code the window has its own text for, the desktop shell's replies included", () => {
    expect(errorText({ status: 401, code: "WRONG_PASSPHRASE", message: "The passphrase is not correct." })).toBe(
      "The passphrase is not correct. Check it and try again.",
    );
    expect(errorText(rpcError("SERVICE_UNREACHABLE", "The local service did not answer."))).toBe(
      "kleaf's local service did not answer. Please try again.",
    );
  });

  it("names what still uses a record whose delete was refused", () => {
    const error = rpcError("DELETE_BLOCKED", "Delete blocked", { details: { blockers: [{ label: "Sales", count: 2 }], manual: [] } });
    expect(errorText(error)).toBe("Still used by 2 × Sales. Remove or reassign those first.");
  });

  it("formats a dependent count like every other number", () => {
    expect(dependentText({ label: "Sales", count: 1200 })).toBe(`${formatNumber(1200)} × Sales`);
  });

  it("gives the caller's fallback for an internal error or something that is no error", () => {
    expect(errorText(rpcError("INTERNAL_ERROR", "Something went wrong. Please try again."), "Failed to delete")).toBe("Failed to delete");
    expect(errorText(undefined, "Failed to delete")).toBe("Failed to delete");
    expect(errorText(null)).toBe("Something went wrong. Please try again.");
  });

  it("translates a plain error's message", () => {
    setLanguage("el");
    expect(errorText(new Error("Invalid email format"))).toBe("Μη έγκυρη μορφή email");
  });
});
