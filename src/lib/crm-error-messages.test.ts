import { afterEach, describe, expect, it } from "vitest";

import {
  toCrmMutationErrorDescription,
  type CrmMutationAction,
} from "@/lib/crm-error-messages";
import { setLanguage } from "@/lib/i18n";
import { RpcError } from "@/lib/rpc-client";

describe("CRM mutation error messages", () => {
  afterEach(() => setLanguage("en"));

  it("localizes a lead deleted by another session without exposing server text", () => {
    setLanguage("el");

    expect(
      toCrmMutationErrorDescription(
        new RpcError({
          status: 404,
          code: "RPC_ERROR",
          message: "Lead not found",
        }),
        "save",
      ),
    ).toBe(
      "Αυτή η ευκαιρία διαγράφηκε από άλλη συνεδρία. Κλείστε την επεξεργασία και χρησιμοποιήστε την ενημερωμένη διοχέτευση.",
    );
  });

  it.each<[CrmMutationAction, string]>([
    [
      "save",
      "Δεν ήταν δυνατή η αποθήκευση αυτής της ευκαιρίας. Ελέγξτε τα στοιχεία και δοκιμάστε ξανά.",
    ],
    [
      "update",
      "Δεν ήταν δυνατή η ενημέρωση αυτής της ευκαιρίας. Επαναφορτώστε τη διοχέτευση και δοκιμάστε ξανά.",
    ],
    [
      "delete",
      "Δεν ήταν δυνατή η διαγραφή αυτής της ευκαιρίας. Επαναφορτώστε τη διοχέτευση και δοκιμάστε ξανά.",
    ],
    [
      "activity",
      "Δεν ήταν δυνατή η καταγραφή αυτής της δραστηριότητας. Επαναφορτώστε την ευκαιρία και δοκιμάστε ξανά.",
    ],
  ])("uses a localized %s fallback for unknown failures", (action, expected) => {
    setLanguage("el");
    expect(toCrmMutationErrorDescription(new Error("Internal detail"), action)).toBe(
      expected,
    );
  });

  it("maps common RPC failure categories to actionable localized copy", () => {
    setLanguage("el");

    const cases = [
      [
        new RpcError({
          status: 409,
          code: "VERSION_CONFLICT",
          message: "The record changed since it was loaded.",
        }),
        "Αυτή η ευκαιρία άλλαξε από άλλη συνεδρία. Επαναφορτώστε τη σελίδα CRM και δοκιμάστε ξανά.",
      ],
      [
        new RpcError({
          status: 409,
          code: "ORG_CONTEXT_CHANGED",
          message: "Organization changed",
        }),
        "Ο ενεργός οργανισμός σας άλλαξε. Επιστρέψτε στη σελίδα CRM και δοκιμάστε ξανά.",
      ],
      [
        new RpcError({
          status: 0,
          code: "NETWORK_UNAVAILABLE",
          message: "Network request failed",
        }),
        "Είστε εκτός σύνδεσης. Συνδεθείτε ξανά πριν αλλάξετε ευκαιρίες στο CRM.",
      ],
      [
        new RpcError({ status: 403, code: "FORBIDDEN", message: "Forbidden" }),
        "Δεν έχετε δικαίωμα να αλλάξετε ευκαιρίες στο CRM.",
      ],
      [
        new RpcError({ status: 429, code: "RPC_ERROR", message: "Too many requests" }),
        "Το CRM δέχεται πάρα πολλά αιτήματα. Περιμένετε λίγο και δοκιμάστε ξανά.",
      ],
    ] as const;

    for (const [error, expected] of cases) {
      expect(toCrmMutationErrorDescription(error, "update")).toBe(expected);
    }
  });

  it("translates known CRM validation responses", () => {
    setLanguage("el");

    expect(
      toCrmMutationErrorDescription(
        new RpcError({
          status: 400,
          code: "RPC_ERROR",
          message: "The activity needs a description",
        }),
        "activity",
      ),
    ).toBe("Η δραστηριότητα χρειάζεται περιγραφή");
  });
});
