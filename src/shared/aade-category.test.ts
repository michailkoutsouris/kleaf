import { describe, expect, it } from "vitest";

import { inferItemTypeFromAadeCategoryCode } from "@/shared/aade-category";

describe("inferItemTypeFromAadeCategoryCode", () => {
  it("returns null for empty / undefined / non-numeric codes", () => {
    expect(inferItemTypeFromAadeCategoryCode(undefined)).toBeNull();
    expect(inferItemTypeFromAadeCategoryCode("")).toBeNull();
    expect(inferItemTypeFromAadeCategoryCode("abc")).toBeNull();
  });

  it("classifies LM Korvin accommodation codes (5510 / 5520 / 5610 / 5630) as service", () => {
    // Hotels and similar accommodation, division 55 — every existing
    // LM12 DEVELOPMENT catalog row uses these codes.
    expect(inferItemTypeFromAadeCategoryCode("5510")).toBe("service");
    expect(inferItemTypeFromAadeCategoryCode("5520")).toBe("service");
    expect(inferItemTypeFromAadeCategoryCode("5610")).toBe("service");
    expect(inferItemTypeFromAadeCategoryCode("5630")).toBe("service");
  });

  it("classifies the synthetic LFST 9999 test code as service (division 99)", () => {
    // Division 99 = "Activities of extraterritorial organisations" — service.
    expect(inferItemTypeFromAadeCategoryCode("9999")).toBe("service");
  });

  it("classifies manufacturing / agriculture / retail codes as product", () => {
    // Division 01 (crop and animal production) → product.
    expect(inferItemTypeFromAadeCategoryCode("0111")).toBe("product");
    // Division 10 (manufacture of food products) → product.
    expect(inferItemTypeFromAadeCategoryCode("1071")).toBe("product");
    // Division 47 (retail trade) → product.
    expect(inferItemTypeFromAadeCategoryCode("4711")).toBe("product");
  });

  it("classifies transport / accommodation / IT / professional services / public admin as service", () => {
    expect(inferItemTypeFromAadeCategoryCode("4910")).toBe("service"); // 49 Land transport
    expect(inferItemTypeFromAadeCategoryCode("5811")).toBe("service"); // 58 Publishing
    expect(inferItemTypeFromAadeCategoryCode("6201")).toBe("service"); // 62 Computer programming
    expect(inferItemTypeFromAadeCategoryCode("7022")).toBe("service"); // 70 Business consulting
    expect(inferItemTypeFromAadeCategoryCode("8411")).toBe("service"); // 84 Public admin
    expect(inferItemTypeFromAadeCategoryCode("8621")).toBe("service"); // 86 Human health
    expect(inferItemTypeFromAadeCategoryCode("9311")).toBe("service"); // 93 Sports activities
  });

  it("handles boundary divisions correctly (54 and 67 stay product; 53 and 66 stay service)", () => {
    expect(inferItemTypeFromAadeCategoryCode("5401")).toBe("product");
    expect(inferItemTypeFromAadeCategoryCode("6701")).toBe("product");
    expect(inferItemTypeFromAadeCategoryCode("5310")).toBe("service");
    expect(inferItemTypeFromAadeCategoryCode("6601")).toBe("service");
  });

  it("matches the server-side classifier policy", () => {
    // Boundary mirror of `convex/lib/naceSectors.ts SERVICE_DIVISION_RANGES`.
    // If this ever drifts, the catalog manual-template UI will surface the
    // wrong hint. The Convex unit suite + this test pin the two implementations.
    const expectedService = [
      "4910", "5010", "5110", "5210", "5310",
      "5510", "5610",
      "5810", "6010", "6210", "6310", "6410", "6510", "6610",
      "6810", "7010", "7110", "7210", "7310", "7410", "7510",
      "7710", "7810", "7910", "8010", "8110", "8210",
      "8410", "8510",
      "8610", "8710", "8810",
      "9010", "9110", "9210", "9310", "9410", "9510", "9610",
      "9710", "9810", "9910",
    ];
    for (const code of expectedService) {
      expect(inferItemTypeFromAadeCategoryCode(code)).toBe("service");
    }
  });
});
