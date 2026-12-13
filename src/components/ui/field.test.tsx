import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { Field, FieldLabel, NotesDisplay, useFormFill } from "@/components/ui/field";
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
        <FieldLabel>Customer type</FieldLabel>
        <CustomerType />
      </Field>,
    );

    expect(screen.getByRole("combobox", { name: "Customer type" })).toBeInTheDocument();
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

describe("useFormFill", () => {
  const Form = ({ open, record }: { open: boolean; record?: { name: string } }) => {
    const [name, setName] = useState("typed");
    useFormFill(open, [record], () => setName(record?.name ?? ""));
    return <input aria-label="Name" value={name} onChange={(event) => setName(event.target.value)} />;
  };

  it("fills on opening and on a new record, and leaves what is typed alone in between", () => {
    const { rerender } = render(<Form open={false} />);
    // Closed: nothing is filled.
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("typed");

    const first = { name: "Alpha" };
    rerender(<Form open record={first} />);
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Alpha");

    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Alpha 2" } });
    rerender(<Form open record={first} />);
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Alpha 2");

    rerender(<Form open record={{ name: "Beta" }} />);
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Beta");

    // Closing and opening again on the same record fills it afresh.
    const beta = { name: "Gamma" };
    rerender(<Form open record={beta} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "edited" } });
    rerender(<Form open={false} record={beta} />);
    rerender(<Form open record={beta} />);
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Gamma");
  });
});

describe("NotesDisplay", () => {
  it("shows a record's notes under their heading, and nothing without notes", () => {
    const { container, rerender } = render(<NotesDisplay notes={"Call first.\nBack door."} />);
    expect(screen.getByText("Notes")).toBeInTheDocument();
    expect(screen.getByText(/Call first\./)).toHaveClass("whitespace-pre-wrap");
    rerender(<NotesDisplay notes={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
