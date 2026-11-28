import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { LocationSelect } from "@/components/locations/LocationSelect";

const saveLocationMock = vi.hoisted(() => vi.fn());
const locations = vi.hoisted(() => ({ list: [] as Array<Record<string, unknown>> }));

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: () => ({ data: locations.list }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/lib/locations-storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/locations-storage")>()),
  saveLocation: (...args: unknown[]) => saveLocationMock(...args),
}));

const location = (publicId: string, name: string, isDefault: boolean) => ({ publicId, name, code: null, isDefault });

describe("LocationSelect", () => {
  it("pre-selects the default location when there are several", async () => {
    locations.list = [location("LOC-AAAA0001", "Central Warehouse", false), location("LOC-BBBB0002", "Downtown Store", true)];
    const onChange = vi.fn();

    render(<LocationSelect value="" onChange={onChange} />);

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("LOC-BBBB0002"));
  });

  it("leaves a location already chosen as it is", () => {
    locations.list = [location("LOC-AAAA0001", "Central Warehouse", false), location("LOC-BBBB0002", "Downtown Store", true)];
    const onChange = vi.fn();

    render(<LocationSelect value="LOC-AAAA0001" onChange={onChange} />);

    expect(onChange).not.toHaveBeenCalled();
  });

  it("never pre-selects or offers the location it is told to leave out (a transfer's own source)", async () => {
    locations.list = [location("LOC-AAAA0001", "Central Warehouse", false), location("LOC-BBBB0002", "Downtown Store", true)];
    const onChange = vi.fn();

    render(<LocationSelect value="" onChange={onChange} excludeId="LOC-BBBB0002" />);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("quick-adds a new location inline and selects it", async () => {
    const user = userEvent.setup();
    locations.list = [location("LOC-AAAA0001", "Central Warehouse", true)];
    saveLocationMock.mockResolvedValue({ publicId: "LOC-NEWW0003", name: "North Depot" });
    const onChange = vi.fn();

    render(<LocationSelect value="LOC-AAAA0001" onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "New location" }));
    await user.type(screen.getByRole("textbox", { name: /name/i }), "North Depot");
    await user.click(screen.getByRole("button", { name: /create location/i }));

    expect(saveLocationMock).toHaveBeenCalledWith(expect.objectContaining({ name: "North Depot" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("LOC-NEWW0003"));
  });
});
