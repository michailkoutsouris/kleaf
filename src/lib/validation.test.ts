import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { setLanguage } from "./i18n";
import { en } from "./translations/en";

import {
  billSchema,
  bookingSchema,
  closureSchema,
  customerSchema,
  customerSaleSchema,
  inventoryCategorySchema,
  inventorySupplierProfileSchema,
  personnelSchema,
  rentalAgreementSchema,
  serviceAppointmentSchema,
  validationIssues,
} from "@/lib/validation";

describe("validation messages", () => {
  // Every message a form can show is a translation key, so all six languages carry it;
  // forms pick their fields from the argument schemas, so those messages count too.
  it("are all keys of the translation files", () => {
    const schemas = readdirSync("src/shared/rpc-schemas").map((file) => `src/shared/rpc-schemas/${file}`);
    const source = ["src/lib/validation.ts", "src/shared/country-presets.ts", ...schemas].map((file) => readFileSync(file, "utf8")).join("\n");
    const messages = [...source.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
      .map(([, text]) => JSON.parse(`"${text}"`) as string)
      .filter((text) => /^[A-Z].* /.test(text));

    expect([...new Set(messages)].filter((message) => !(message in en))).toEqual([]);
  });

  it("show in the interface language", () => {
    setLanguage("de");
    const issues = validationIssues(customerSchema, {
      customerType: "individual",
      fullName: "Anna Konstantinou",
      email: "not-an-email",
      country: "GRC",
    });

    expect(issues).toContainEqual({ field: "email", message: "Ungültiges E-Mail-Format" });
  });
});

describe("serviceAppointmentSchema", () => {
  it("accepts a universal service and staff booking without a vehicle", () => {
    const parsed = serviceAppointmentSchema.parse({
      vehicleId: null,
      customerId: "CUS-UNIVERSAL",
      personnelId: "PER-UNIVERSAL",
      serviceId: "PSV-UNIVERSAL",
      scheduledStart: "2026-07-20T09:00",
      scheduledEnd: "2026-07-20T10:00",
      status: "scheduled",
      appointmentType: "service",
    });

    expect(parsed.vehicleId).toBeNull();
    expect(parsed.personnelId).toBe("PER-UNIVERSAL");
    expect(parsed.serviceId).toBe("PSV-UNIVERSAL");
  });

  it("shows only the required message when the start is cleared and an end is set", () => {
    const issues = validationIssues(serviceAppointmentSchema, {
      scheduledStart: "",
      scheduledEnd: "2026-07-20T10:00",
      status: "scheduled",
      appointmentType: "service",
    });

    expect(issues[0]).toEqual({ field: "scheduledStart", message: "Pick a start time for the appointment." });
    expect(issues.map((issue) => issue.field)).not.toContain("scheduledEnd");
  });
});

describe("closureSchema", () => {
  const entry = { personnelIds: ["PER-1"], startDate: "2026-07-20", endDate: "2026-07-20", startTime: "09:00", endTime: "17:00", allDay: false };

  it("shows every refusal at once: the staff member, and an end before the start", () => {
    const issues = validationIssues(closureSchema, { ...entry, personnelIds: [], endTime: "08:00" });

    expect(issues).toEqual([
      { field: "personnelIds", message: "Choose a staff member before saving the closure." },
      { field: "end", message: "End time must be after start time" },
    ]);
  });

  it("asks for the times unless the entry is all day", () => {
    expect(validationIssues(closureSchema, { ...entry, startTime: "", endTime: "" }).map((issue) => issue.field)).toEqual(["start", "end"]);
    expect(validationIssues(closureSchema, { ...entry, startTime: "", endTime: "", allDay: true })).toEqual([]);
  });
});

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

describe("personnelSchema", () => {
  const staffMember = { firstName: "Nikos", lastName: "Mastoras", employmentType: "full_time", employmentStatus: "active" };

  it("accepts a staff member without a job title", () => {
    const result = personnelSchema.safeParse(staffMember);

    expect(result.success).toBe(true);
    expect(result.success ? result.data.officialTitleUri : "refused").toBeUndefined();
  });

  it("keeps a job title picked from ESCO, and refuses one from elsewhere", () => {
    const title = {
      officialTitleUri: "http://data.europa.eu/esco/occupation/f2b15a0e-e65a-438a-affb-29b9d50b77d1",
      officialTitleCode: "7231.1",
      officialTitleLabelEn: "automotive mechanic",
      officialTitleLabelEl: "μηχανικός αυτοκινήτων",
      iscoCode: "7231",
    };

    expect(personnelSchema.parse({ ...staffMember, ...title })).toMatchObject(title);
    expect(personnelSchema.safeParse({ ...staffMember, ...title, officialTitleUri: "http://example.com/job" }).success).toBe(false);
  });
});

describe("inventorySupplierProfileSchema phones", () => {
  const supplier = { name: "Berlin Teile", supplierType: "wholesaler", paymentTerms: "net_30", paymentMethod: "bank_transfer", contacts: [] } as const;

  it("reads a phone typed without its code in the business country", () => {
    expect(inventorySupplierProfileSchema.parse({ ...supplier, businessCountry: "DE", phone: "030 12345678" }).phone).toBe("+493012345678");
  });

  it("keeps a phone typed without its code as typed when the business has no country", () => {
    expect(inventorySupplierProfileSchema.parse({ ...supplier, phone: "030 12345678" }).phone).toBe("030 12345678");
  });

  it("says a missing name is required before it says how short it is", () => {
    expect(validationIssues(inventorySupplierProfileSchema, { ...supplier, name: "  " })[0]).toEqual({
      field: "name",
      message: "Supplier name is required",
    });
  });
});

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

describe("billSchema", () => {
  it("reads the typed amount and keeps a supplier publicId as it is", () => {
    const parsed = billSchema.parse({ supplierId: "SUP-MIKE12345", date: "2026-05-15", amount: "42.28" });

    expect(parsed).toEqual({ supplierId: "SUP-MIKE12345", date: "2026-05-15", amount: 42.28 });
  });

  it("says which field is missing", () => {
    const result = billSchema.safeParse({ supplierId: "", date: "", amount: "" });

    expect(result.success).toBe(false);
    expect(result.success ? [] : result.error.issues.map((issue) => [issue.path[0], issue.message])).toEqual([
      ["supplierId", "Supplier is required"],
      ["date", "Bill date is required"],
      ["amount", "Amount is required"],
    ]);
  });

  it("refuses a zero amount", () => {
    expect(() => billSchema.parse({ supplierId: "SUP-1", date: "2026-05-15", amount: "0" })).toThrow("Amount must be greater than 0");
  });
});

describe("bookingSchema", () => {
  it("rejects bookings where check-out precedes check-in", () => {
    expect(() =>
      bookingSchema.parse({
        platform: "airbnb",
        guestName: "Guest",
        checkInDate: "2026-03-10",
        checkOutDate: "2026-03-09",
        numNights: 1,
        numGuests: 2,
        totalPrice: 150,
        currency: "EUR",
        touristTax: 8,
      }),
    ).toThrow("Check-out date must be after check-in date");
  });

  it("treats calling-code-only guest phones as empty optional values", () => {
    const parsed = bookingSchema.parse({
      platform: "airbnb",
      guestName: "Guest",
      guestPhone: "+30",
      guestCountry: "GRC",
      checkInDate: "2026-03-10",
      checkOutDate: "2026-03-12",
      numNights: 2,
      numGuests: 2,
      totalPrice: 150,
      currency: "EUR",
      touristTax: 8,
    });

    expect(parsed.guestPhone).toBeUndefined();
  });
});

describe("inventorySupplierProfileSchema", () => {
  it("normalizes supplier and contact phones with country context", () => {
    const parsed = inventorySupplierProfileSchema.parse({
      name: "Warehouse Partner",
      supplierType: "distributor",
      paymentTerms: "net_30",
      paymentMethod: "bank_transfer",
      currency: "EUR",
      country: "GRC",
      phone: "2273012345",
      mobile: "6971234567",
      contacts: [
        {
          name: "Maria",
          phone: "2273098765",
          mobile: "6941234567",
        },
      ],
    });

    expect(parsed.phone).toBe("+302273012345");
    expect(parsed.mobile).toBe("+306971234567");
    expect(parsed.contacts).toEqual([
      expect.objectContaining({
        phone: "+302273098765",
        mobile: "+306941234567",
      }),
    ]);
  });
});

describe("inventoryCategorySchema", () => {
  it("trims valid category inputs", () => {
    const parsed = inventoryCategorySchema.parse({
      name: "  Pantry  ",
      description: "  Dry goods  ",
      sortOrder: 4,
    });

    expect(parsed).toEqual({
      name: "Pantry",
      description: "Dry goods",
      sortOrder: 4,
    });
  });
});

describe("customerSaleSchema", () => {
  it("rejects line items when discount exceeds line total", () => {
    expect(() =>
      customerSaleSchema.parse({
        customerId: "CUS-AAAABBBB",
        date: "2026-03-15",
        paymentMethod: "cash",
        items: [
          {
            catalogItemId: "PSV-AAAABBBB",
            quantity: 1,
            unitPrice: 20,
            discountAmount: 21,
          },
        ],
      }),
    ).toThrow("Discount cannot exceed line total");
  });
});

describe("validationIssues", () => {
  it("returns validation error messages in Greek for a Greek UI and in English otherwise", () => {
    const input = { name: " ", supplierType: "wholesaler", paymentTerms: "net_30", paymentMethod: "bank_transfer", contacts: [] };

    setLanguage("el");
    expect(validationIssues(inventorySupplierProfileSchema, input)).toEqual([
      { field: "name", message: "Το όνομα προμηθευτή είναι υποχρεωτικό" },
    ]);
    setLanguage("en");
    expect(validationIssues(inventorySupplierProfileSchema, input)).toEqual([
      { field: "name", message: "Supplier name is required" },
    ]);
  });

  it("names a too-long text's limit from the schema, in the interface language", () => {
    const input = { name: "x".repeat(101), supplierType: "wholesaler", paymentTerms: "net_30", paymentMethod: "bank_transfer", contacts: [] };
    expect(validationIssues(inventorySupplierProfileSchema, input)).toEqual([{ field: "name", message: "Use at most 100 characters." }]);
    setLanguage("el");
    expect(validationIssues(inventorySupplierProfileSchema, input)).toEqual([{ field: "name", message: "Έως 100 χαρακτήρες." }]);
  });
});
