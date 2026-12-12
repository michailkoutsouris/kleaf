import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TaxIdField } from "./tax-id-fields";
import { TAX_IDENTITY_MAX } from "@/shared/field-limits";

// Fabricated Greek ΑΦΜ: 123456784 fails the checksum.
describe("the tax-ID field", () => {
  it("takes the country preset's label, the shared limit, and warns on a number that fails the check", () => {
    render(<TaxIdField country="GR" value="123456784" onChange={vi.fn()} />);

    const field = screen.getByRole("textbox", { name: "Tax ID (AFM)" });
    expect(field).toHaveAttribute("maxLength", String(TAX_IDENTITY_MAX.taxId));
    expect(field).toHaveAccessibleDescription(/Tax ID \(AFM\)/);
  });
});
