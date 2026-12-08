import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { LocationDialog } from "@/components/locations/LocationDialog";

const saveLocationMock = vi.fn();

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/lib/locations-storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/locations-storage")>()),
  saveLocation: (...args: unknown[]) => saveLocationMock(...args),
}));

describe("LocationDialog", () => {
  it("saves an address typed by hand exactly as typed, with no suggestions", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    saveLocationMock.mockResolvedValue({ publicId: "LOC-TYPED001", name: "North Depot" });

    render(<LocationDialog open onClose={vi.fn()} />);

    await user.type(screen.getByRole("textbox", { name: /name/i }), "North Depot");
    await user.type(screen.getByRole("textbox", { name: "Address" }), "Unit 3, Harbour Road");
    await user.type(screen.getByRole("textbox", { name: "City" }), "Patras");
    await user.type(screen.getByRole("textbox", { name: "Postal Code" }), "263 33");
    await user.type(screen.getByRole("textbox", { name: "Region" }), "Western Greece");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /create location/i }));

    expect(saveLocationMock).toHaveBeenCalledWith(
      expect.objectContaining({
        address: "Unit 3, Harbour Road",
        city: "Patras",
        postalCode: "263 33",
        region: "Western Greece",
        country: null,
      }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("makes a location the default, and shows the default as one that stays so until another is chosen", async () => {
    const user = userEvent.setup();
    saveLocationMock.mockReset().mockResolvedValue({ publicId: "LOC-STORE001", name: "Downtown Store" });
    const location = {
      id: "row-1",
      publicId: "LOC-STORE001",
      name: "Downtown Store",
      code: "STR-01",
      type: "store" as const,
      address: null,
      city: null,
      postalCode: null,
      region: null,
      country: null,
      phone: null,
      email: null,
      notes: null,
      isDefault: false,
      isActive: true,
      createdAt: 1,
      updatedAt: null,
    };

    const { rerender } = render(<LocationDialog open onClose={vi.fn()} location={location} />);
    const toggle = screen.getByRole("switch", { name: "Default location" });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    expect(saveLocationMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "LOC-STORE001", name: "Downtown Store", isDefault: true }),
    );

    rerender(<LocationDialog open onClose={vi.fn()} location={{ ...location, isDefault: true }} />);
    expect(screen.getByRole("switch", { name: "Default location" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Default location" })).toBeDisabled();
  });
});
