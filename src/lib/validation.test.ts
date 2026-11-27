import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "./i18n";
import { en } from "./translations/en";

import {
  billSchema,
  bookingSchema,
  customerSchema,
  customerSaleSchema,
  inventoryCategorySchema,
  inventorySupplierProfileSchema,
  personnelSchema,
  purchaseOrderStatusUpdateSchema,
  serviceAppointmentSchema,
  supplierSchema,
  userPreferencesPatchSchema,
  validateInput,
  validationIssues,
} from "@/lib/validation";

describe("validation messages", () => {
  afterEach(() => setLanguage("en"));

  // Every message a schema here can show is a translation key, so all six languages carry it.
  it("are all keys of the translation files", () => {
    const source = readFileSync("src/lib/validation.ts", "utf8");
    const messages = [...source.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
      .map(([, text]) => JSON.parse(`"${text}"`) as string)
      .filter((text) => /^[A-Z].* /.test(text));

    expect([...new Set(messages)].filter((message) => !(message in en))).toEqual([]);
  });

  it("show in the interface language", () => {
    setLanguage("de");
    const issues = validationIssues(customerSchema, {
      customer_type: "individual",
      full_name: "Anna Konstantinou",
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
});

describe("personnelSchema", () => {
  const staffMember = { firstName: "Nikos", lastName: "Mastoras", employmentType: "full_time", employmentStatus: "active" };

  it("accepts a staff member without a job title", () => {
    const result = validateInput(personnelSchema, staffMember);

    expect(result.success).toBe(true);
    expect(result.data?.officialTitleUri).toBeUndefined();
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
    expect(validateInput(personnelSchema, { ...staffMember, ...title, officialTitleUri: "http://example.com/job" }).success).toBe(false);
  });
});

describe("supplierSchema", () => {
  it("normalizes tax id and email while keeping valid values", () => {
    const parsed = supplierSchema.parse({
      name: "Acme Supplies",
      taxId: "el 123-456-789",
      phone: "2101234567",
      email: "  Sales@Acme.Example  ",
    });

    expect(parsed.taxId).toBe("EL123456789");
    expect(parsed.email).toBe("sales@acme.example");
    expect(parsed.phone).toBe("+302101234567");
  });
});

describe("customerSchema", () => {
  it("stores customer phones as E.164 using the selected country", () => {
    const parsed = customerSchema.parse({
      customer_type: "individual",
      full_name: "Alice Doe",
      phone: "6971234567",
      country: "Ελλάδα",
      preferred_contact_method: "phone",
      marketing_consent: true,
    });

    expect(parsed.country).toBe("GRC");
    expect(parsed.phone).toBe("+306971234567");
  });
});

describe("billSchema", () => {
  it("rejects partially paid bills when paidAmount is not between 0 and amount", () => {
    expect(() =>
      billSchema.parse({
        supplierId: 1,
        date: "2026-03-01",
        amount: 100,
        paidAmount: 100,
        status: "partially_paid",
      }),
    ).toThrow("Invalid amount for selected status");
  });

  it("accepts paid bills only when paidAmount equals amount", () => {
    const parsed = billSchema.parse({
      supplierId: 1,
      date: "2026-03-01",
      amount: 100,
      paidAmount: 100,
      status: "paid",
    });

    expect(parsed.status).toBe("paid");
  });

  it("accepts canonical string supplier publicId (SUP-XXXX) without coercion", () => {
    const parsed = billSchema.parse({
      supplierId: "SUP-MIKE12345",
      date: "2026-05-15",
      amount: 42.28,
      paidAmount: 0,
      status: "unpaid",
    });

    expect(parsed.supplierId).toBe("SUP-MIKE12345");
    expect(parsed.amount).toBe(42.28);
  });

  it("rejects an empty supplier id", () => {
    expect(() =>
      billSchema.parse({
        supplierId: "",
        date: "2026-05-15",
        amount: 10,
        paidAmount: 0,
        status: "unpaid",
      }),
    ).toThrow();
  });
});

describe("bookingSchema", () => {
  it("rejects bookings where check-out precedes check-in", () => {
    expect(() =>
      bookingSchema.parse({
        platform: "airbnb",
        guest_name: "Guest",
        check_in_date: "2026-03-10",
        check_out_date: "2026-03-09",
        num_nights: 1,
        num_guests: 2,
        total_price: 150,
        currency: "EUR",
        tourist_tax: 8,
      }),
    ).toThrow("Check-out date must be after check-in date");
  });

  it("treats calling-code-only guest phones as empty optional values", () => {
    const parsed = bookingSchema.parse({
      platform: "airbnb",
      guest_name: "Guest",
      guest_phone: "+30",
      guest_country: "GRC",
      check_in_date: "2026-03-10",
      check_out_date: "2026-03-12",
      num_nights: 2,
      num_guests: 2,
      total_price: 150,
      currency: "EUR",
      tourist_tax: 8,
    });

    expect(parsed.guest_phone).toBeUndefined();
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

describe("userPreferencesPatchSchema", () => {
  it("rejects empty preference patches", () => {
    expect(() => userPreferencesPatchSchema.parse({})).toThrow(
      "At least one preference must be provided",
    );
  });
});

describe("purchaseOrderStatusUpdateSchema", () => {
  it("rejects unsupported purchase order statuses", () => {
    expect(() =>
      purchaseOrderStatusUpdateSchema.parse({
        id: "POR-AAAABBBB",
        status: "archived",
      }),
    ).toThrow();
  });
});

describe("validateInput", () => {
  it("returns validation error messages in Greek for a Greek UI and in English otherwise", () => {
    const input = { name: "A", taxId: "123456789", phone: "21012" };

    setLanguage("el");
    try {
      const result = validateInput(supplierSchema, input);
      expect(result.success).toBe(false);
      expect(result.error).toBe(
        "Το όνομα προμηθευτή πρέπει να είναι τουλάχιστον 2 χαρακτήρες",
      );
    } finally {
      setLanguage("en");
    }
    expect(validateInput(supplierSchema, input).error).toBe(
      "Supplier name must be at least 2 characters",
    );
  });
});
