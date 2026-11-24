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
});
