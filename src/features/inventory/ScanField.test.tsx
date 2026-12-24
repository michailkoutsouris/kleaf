import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";
import { ScanField } from "./ScanField";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

const ITEMS = [
  { id: "ITM-BOLT", name: "Bolt", barcode: "5201234567890", locationId: "LOC-1", detail: "B-1" },
  { id: "ITM-NUT-1", name: "Nut", barcode: "036000291452", locationId: "LOC-1", detail: "N-1" },
  { id: "ITM-NUT-2", name: "Nut", barcode: "036000291452", locationId: "LOC-2", detail: "N-1" },
  { id: "ITM-PLAIN", name: "Washer", barcode: null },
  { id: "ITM-TEXT", name: "Hinge", barcode: "HNG-007" },
];

const onScan = vi.fn();
const save = vi.fn();
beforeEach(() => {
  onScan.mockClear();
  save.mockClear();
  toast.mockClear();
  serveRpc({ "locations.listLocations": [{ publicId: "LOC-1", name: "Warehouse" }, { publicId: "LOC-2", name: "Shop" }] });
});

/** The field in a dialog whose save Enter presses. */
const open = () => {
  renderInApp(
    <FormDialogShell open onClose={() => {}} title="Sale">
      <ScanField items={ITEMS} onScan={onScan} notFound={(code) => `Nothing has ${code}.`} />
      <FormDialogFooter>
        <Button type="submit" onClick={save}>Save</Button>
      </FormDialogFooter>
    </FormDialogShell>,
  );
  return { user: userEvent.setup(), field: screen.getByRole("textbox", { name: "Scan or type a barcode" }) };
};

describe("ScanField", () => {
  it("hands over the item with the code, stays ready for the next scan and never presses the dialog's save", async () => {
    const { user, field } = open();
    await user.type(field, "5201234567890{Enter}");
    expect(onScan.mock.calls).toEqual([["ITM-BOLT"]]);
    expect(field).toHaveValue("");
    expect(field).toHaveFocus();
    // An empty Enter does nothing either.
    await user.type(field, "{Enter}");
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("reads a code with a leading 0 more or less as the same one, and letters in either case", async () => {
    const { user, field } = open();
    await user.type(field, "05201234567890{Enter}");
    await user.type(field, "hng-007{Enter}");
    expect(onScan.mock.calls).toEqual([["ITM-BOLT"], ["ITM-TEXT"]]);
    // A part of a code is not the code.
    await user.type(field, "520123{Enter}");
    expect(onScan).toHaveBeenCalledTimes(2);
  });

  it("says so when nothing has the code, with what to check on the scanner", async () => {
    const { user, field } = open();
    await user.type(field, "999{Enter}");
    expect(onScan).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith({
      title: "Barcode not found",
      description: "Nothing has 999. If the code on the label reads differently, set the scanner to this computer's keyboard language.",
      variant: "destructive",
    });
    expect(field).toHaveValue("");
  });

  it("asks which one when several have the code, by location, and drops the question at the next scan", async () => {
    const { user, field } = open();
    await user.type(field, "36000291452{Enter}");
    expect(onScan).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Several items have this barcode. Choose one.");
    await user.click(await screen.findByRole("button", { name: "Choose: Nut · Shop · N-1" }));
    expect(onScan.mock.calls).toEqual([["ITM-NUT-2"]]);
    expect(field).toHaveFocus();
    expect(screen.queryByRole("button", { name: /^Choose/ })).not.toBeInTheDocument();

    await user.type(field, "036000291452{Enter}");
    expect(screen.getAllByRole("button", { name: /^Choose/ })).toHaveLength(2);
    await user.type(field, "5201234567890{Enter}");
    expect(onScan).toHaveBeenLastCalledWith("ITM-BOLT");
    expect(screen.queryByRole("button", { name: /^Choose/ })).not.toBeInTheDocument();
  });
});
