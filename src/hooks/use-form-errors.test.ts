import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as z from "zod";

import { useFormErrors } from "./use-form-errors";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast }));

const schema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  items: z.array(z.object({ quantity: z.number().min(1, "Quantity must be greater than zero") })),
});

describe("useFormErrors check", () => {
  it("returns the parsed values and clears earlier refusals", () => {
    const { result } = renderHook(() => useFormErrors());
    let parsed: unknown;
    act(() => {
      parsed = result.current.check(schema, { name: " Anna ", items: [{ quantity: 2 }] });
    });
    expect(parsed).toEqual({ name: "Anna", items: [{ quantity: 2 }] });
    expect(result.current.errors).toEqual({});
  });

  it("shows the form's own refusals together with the schema's, each under its field name", () => {
    const { result } = renderHook(() => useFormErrors());
    let parsed: unknown = "not checked";
    act(() => {
      parsed = result.current.check(
        schema,
        { name: "", items: [{ quantity: 0 }] },
        { also: { location: "Select location" }, name: (path) => path.replace("items.0.", "line-a.") },
      );
    });
    expect(parsed).toBeUndefined();
    expect(result.current.errors).toEqual({
      location: "Select location",
      name: "Name is required",
      "line-a.quantity": "Quantity must be greater than zero",
    });
    // No Field shows them here, so the first is said in a toast too.
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Select location", variant: "destructive" }));
  });

  it("refuses on the form's own refusal alone, even when the schema passes", () => {
    const { result } = renderHook(() => useFormErrors());
    let parsed: unknown = "not checked";
    act(() => {
      parsed = result.current.check(schema, { name: "Anna", items: [] }, { also: { staff: "Choose a staff member" } });
    });
    expect(parsed).toBeUndefined();
    expect(result.current.errors).toEqual({ staff: "Choose a staff member" });
  });
});
