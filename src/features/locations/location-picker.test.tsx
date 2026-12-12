import { QueryClientProvider } from "@tanstack/react-query";
import { render as renderUi, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useLocationPicker } from "./location-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { queryClient } from "@/lib/query-client";

/** The local service: it lists `locations`, and a location save answers a new one. */
let locations: Array<Record<string, unknown>> = [];
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) =>
      url.endsWith("/locations.listLocations")
        ? Response.json(locations)
        : Response.json({ publicId: "LOC-NEWW0003", name: JSON.parse(String(init.body)).name, code: null, isDefault: false }),
    ),
  );
});
afterEach(() => queryClient.clear());

const render = (ui: ReactElement) => renderUi(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);

const location = (publicId: string, name: string, isDefault: boolean) => ({ publicId, name, code: null, isDefault });

interface HarnessProps {
  value: string;
  onChange: (id: string) => void;
  excludeId?: string;
  /** Opens the quick-add pane, which is modal and hides the picker. */
  quickAdd?: boolean;
}

function Harness({ value, onChange, excludeId, quickAdd }: HarnessProps) {
  const picker = useLocationPicker({ value, onChange, excludeId });
  return (
    <>
      <EntityPicker {...picker.picker} aria-label="Location" />
      <output aria-label="Default location">{picker.defaultId ?? "none"}</output>
      {quickAdd && picker.quickAdd.render?.({ close: () => {} })}
    </>
  );
}

// `hidden`: an open picker list is modal and hides the rest of the page from the accessibility tree.
const defaultShown = () => screen.getByRole("status", { name: "Default location", hidden: true });

describe("useLocationPicker", () => {
  it("shows the default location without choosing it", async () => {
    locations = [location("LOC-AAAA0001", "Central Warehouse", false), location("LOC-BBBB0002", "Downtown Store", true)];
    const onChange = vi.fn();

    render(<Harness value="" onChange={onChange} />);

    await waitFor(() => expect(screen.getByRole("combobox", { name: "Location" })).toHaveTextContent("Downtown Store"));
    expect(defaultShown()).toHaveTextContent("LOC-BBBB0002");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("neither offers nor defaults to the location it is told to leave out (a transfer's own source)", async () => {
    const user = userEvent.setup();
    locations = [location("LOC-AAAA0001", "Central Warehouse", false), location("LOC-BBBB0002", "Downtown Store", true)];

    render(<Harness value="" onChange={vi.fn()} excludeId="LOC-BBBB0002" />);

    await user.click(screen.getByRole("combobox", { name: "Location" }));
    expect(await screen.findByRole("option", { name: /Central Warehouse/ })).toBeInTheDocument();
    expect(defaultShown()).toHaveTextContent("none");
    expect(screen.queryByRole("option", { name: /Downtown Store/ })).not.toBeInTheDocument();
  });

  it("picks a location it quick-adds", async () => {
    const user = userEvent.setup();
    locations = [location("LOC-AAAA0001", "Central Warehouse", true)];
    const onChange = vi.fn();

    render(<Harness value="LOC-AAAA0001" onChange={onChange} quickAdd />);
    await user.type(screen.getByRole("textbox", { name: /name/i }), "North Depot");
    await user.click(screen.getByRole("button", { name: /create location/i }));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("LOC-NEWW0003", expect.objectContaining({ name: "North Depot" })));
  });
});
