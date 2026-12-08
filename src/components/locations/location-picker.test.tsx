import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { useLocationPicker } from "@/components/locations/location-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import type { LocationRecord } from "@/lib/locations-storage";

const locations = vi.hoisted(() => ({ list: [] as Array<Record<string, unknown>> }));

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: () => ({ data: locations.list }),
}));

// The quick-add pane is the real LocationDialog; here it only reports a saved location.
vi.mock("@/components/locations/LocationDialog", () => ({
  LocationDialog: ({ onSaved }: { onSaved: (location: LocationRecord) => void }) => (
    <button
      type="button"
      onClick={() => onSaved({ publicId: "LOC-NEWW0003", name: "North Depot", code: null, isDefault: false } as LocationRecord)}
    >
      Save new location
    </button>
  ),
}));

const location = (publicId: string, name: string, isDefault: boolean) => ({ publicId, name, code: null, isDefault });

function Harness({ value, onChange, excludeId }: { value: string; onChange: (id: string) => void; excludeId?: string }) {
  const picker = useLocationPicker({ value, onChange, excludeId });
  return (
    <>
      <EntityPicker {...picker.picker} aria-label="Location" />
      <output data-testid="default">{picker.defaultId ?? "none"}</output>
      {picker.quickAdd.render?.({ close: () => {} })}
    </>
  );
}

describe("useLocationPicker", () => {
  it("shows the default location without choosing it", () => {
    locations.list = [location("LOC-AAAA0001", "Central Warehouse", false), location("LOC-BBBB0002", "Downtown Store", true)];
    const onChange = vi.fn();

    render(<Harness value="" onChange={onChange} />);

    expect(screen.getByRole("combobox", { name: "Location" })).toHaveTextContent("Downtown Store");
    expect(screen.getByTestId("default")).toHaveTextContent("LOC-BBBB0002");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("neither offers nor defaults to the location it is told to leave out (a transfer's own source)", async () => {
    const user = userEvent.setup();
    locations.list = [location("LOC-AAAA0001", "Central Warehouse", false), location("LOC-BBBB0002", "Downtown Store", true)];

    render(<Harness value="" onChange={vi.fn()} excludeId="LOC-BBBB0002" />);

    expect(screen.getByTestId("default")).toHaveTextContent("none");
    await user.click(screen.getByRole("combobox", { name: "Location" }));
    expect(screen.getByRole("option", { name: /Central Warehouse/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Downtown Store/ })).not.toBeInTheDocument();
  });

  it("picks a location it quick-adds", async () => {
    const user = userEvent.setup();
    locations.list = [location("LOC-AAAA0001", "Central Warehouse", true)];
    const onChange = vi.fn();

    render(<Harness value="LOC-AAAA0001" onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "Save new location" }));

    expect(onChange).toHaveBeenCalledWith("LOC-NEWW0003", expect.objectContaining({ name: "North Depot" }));
  });
});
