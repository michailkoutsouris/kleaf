import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const CustomerType = ({ triggerLabel }: { triggerLabel?: string }) => (
  <Select value="individual">
    <SelectTrigger aria-label={triggerLabel}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value="individual">Individual</SelectItem>
    </SelectContent>
  </Select>
);

describe("Field", () => {
  it("names a select by the field's visible label", () => {
    render(
      <Field>
        <FieldLabel>Customer Type</FieldLabel>
        <CustomerType />
      </Field>,
    );

    expect(screen.getByRole("combobox", { name: "Customer Type" })).toBeInTheDocument();
  });

  it("leaves a select's own name alone, and a label pointing at another control to that control", () => {
    render(
      <>
        <Field>
          <FieldLabel>Type</FieldLabel>
          <CustomerType triggerLabel="Customer type" />
        </Field>
        <Field>
          <FieldLabel htmlFor="phone">Phone</FieldLabel>
          <CustomerType />
          <input id="phone" />
        </Field>
      </>,
    );

    expect(screen.getByRole("combobox", { name: "Customer type" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Phone" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Phone" })).not.toBeInTheDocument();
  });
});
