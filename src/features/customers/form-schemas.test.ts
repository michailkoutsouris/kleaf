import { describe, expect, it } from "vitest";

import { customerSchema } from "./form-schemas";

describe("customerSchema", () => {
  it("stores customer phones as E.164 using the selected country", () => {
    const parsed = customerSchema.parse({
      customerType: "individual",
      fullName: "Alice Doe",
      phone: "6971234567",
      country: "Ελλάδα",
      preferredContactMethod: "phone",
      marketingConsent: true,
    });

    expect(parsed.country).toBe("GRC");
    expect(parsed.phone).toBe("+306971234567");
  });
});
