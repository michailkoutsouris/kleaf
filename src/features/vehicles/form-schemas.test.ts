import { describe, expect, it } from "vitest";

import { validationIssues } from "@/lib/validation";
import { rentalAgreementSchema } from "./form-schemas";

describe("rentalAgreementSchema", () => {
  it("checks the return against the pickup only when both are set", () => {
    const issues = validationIssues(rentalAgreementSchema, {
      vehicleId: "VEH-1",
      customerId: "CUS-1",
      pickupAt: "",
      expectedReturnAt: "2026-07-20T10:00",
      dailyRate: 50,
      paymentStatus: "unpaid",
      agreementStatus: "reserved",
    });

    expect(issues.map((issue) => issue.field)).toContain("pickupAt");
    expect(issues.map((issue) => issue.field)).not.toContain("expectedReturnAt");
  });
});
