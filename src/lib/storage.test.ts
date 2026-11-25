import { describe, expect, it } from "vitest";
import {
  mapSaleItemResponse,
  mapCatalogResponse,
  mapConvexPersonnel,
  mapTemplateResponse,
} from "./storage";

describe("storage mapping helpers", () => {
  describe("mapSaleItemResponse", () => {
    it("maps snake_case payloads and coerces numbers", () => {
      const raw = {
        id: 42,
        store_product_service_id: "PSV-AAAABBBB",
        template_id: "TPL-AAAABBBB",
        quantity: "2",
        unit_price: "15.5",
        discount_amount: "1.5",
        vat_rate: "24",
        line_total: "29.5",
        notes: "Special handling",
        custom_name: "Premium Cleaning",
        unit_label: "τεμ.",
        category_code: "Y123",
        category_label: "Services",
      };

      expect(mapSaleItemResponse(raw)).toEqual({
        id: "42",
        catalogItemId: "PSV-AAAABBBB",
        templateId: "TPL-AAAABBBB",
        quantity: 2,
        unitPrice: 15.5,
        discountAmount: 1.5,
        vatRate: 24,
        lineTotal: 29.5,
        notes: "Special handling",
        name: "Premium Cleaning",
        unitLabel: "τεμ.",
        categoryCode: "Y123",
        categoryLabel: "Services",
      });
    });

    it("falls back to defaults when values are missing", () => {
      const raw = {
        id: null,
        catalogItemId: undefined,
        quantity: undefined,
        unitPrice: undefined,
        discountAmount: undefined,
        vatRate: undefined,
        lineTotal: undefined,
      };

      const result = mapSaleItemResponse(raw);
      expect(result.catalogItemId).toBe("");
      expect(result.quantity).toBe(0);
      expect(result.unitPrice).toBe(0);
      expect(result.discountAmount).toBe(0);
      expect(result.vatRate).toBe(0);
      expect(result.lineTotal).toBe(0);
      expect(result.name).toBeNull();
    });
  });

  describe("mapCatalogResponse", () => {
    it("normalizes catalog item rows", () => {
      const row = {
        id: "7",
        template_id: "9",
        custom_name: "Express Shipping",
        default_price: "5.25",
        vat_rate: "13",
        item_type: "service",
        unit_label: "pkg",
        is_active: "0",
        notes: null,
        category_code: "F11",
        category_label: "Logistics",
        template_name: "Shipping",
      };

      expect(mapCatalogResponse(row)).toEqual({
        id: "7",
        templateId: "9",
        customName: "Express Shipping",
        defaultPrice: 5.25,
        vatRate: 13,
        taxGroupId: null,
        itemType: "service",
        unitLabel: "pkg",
        isActive: false,
        isPotentialSale: true,
        appointmentDurationMinutes: null,
        bookableOnline: false,
        notes: null,
        createdAt: undefined,
        updatedAt: undefined,
        categoryCode: "F11",
        categoryLabel: "Logistics",
        templateName: "Shipping",
        managedFromInventory: false,
        linkedInventoryItemId: null,
        linkedInventoryItemName: null,
        isMadeInHouse: false,
        supplierCount: 0,
        compositionType: "none",
        componentCount: 0,
      });
    });
  });

  describe("mapTemplateResponse", () => {
    it("maps template rows and fills defaults", () => {
      const row = {
        id: "3",
        category_code: "K21",
        category_label: "Consulting",
        template_name: "Advisory Session",
        item_type: "service",
        vat_rate: "24",
        unit_label: undefined,
      };

      expect(mapTemplateResponse(row)).toEqual({
        id: "3",
        categoryCode: "K21",
        categoryLabel: "Consulting",
        templateName: "Advisory Session",
        itemType: "service",
        vatRate: 24,
        // A unit code the UI shows in its language, never a hard-wired Greek label.
        unitLabel: "pcs",
        description: undefined,
      });
    });
  });

  describe("mapConvexPersonnel", () => {
    it("preserves staff appointment topics, overrides and availability", () => {
      const personnel = mapConvexPersonnel({
        publicId: "PER-AAAABBBB",
        firstName: "Alex",
        lastName: "Professional",
        fullName: "Alex Professional",
        officialTitleUri: "urn:test:professional",
        officialTitleCode: "professional",
        officialTitleLabelEn: "Professional",
        officialTitleLabelEl: "Επαγγελματίας",
        iscoCode: "5142",
        employmentType: "full_time",
        employmentStatus: "active",
        workingHours: {
          "1": { enabled: true, start: "09:00", end: "17:00" },
        },
        bookableServiceIds: ["PSV-AAAABBBB"],
        bookableServiceOverrides: {
          "PSV-AAAABBBB": { durationMinutes: 75, price: 85 },
        },
        calendarColor: "#7c3aed",
        createdAt: Date.UTC(2026, 6, 15),
      });

      expect(personnel.bookableServiceIds).toEqual(["PSV-AAAABBBB"]);
      expect(personnel.bookableServiceOverrides).toEqual({
        "PSV-AAAABBBB": { durationMinutes: 75, price: 85 },
      });
      expect(personnel.workingHours?.["1"]?.start).toBe("09:00");
      expect(personnel.calendarColor).toBe("#7c3aed");
    });
  });
});
