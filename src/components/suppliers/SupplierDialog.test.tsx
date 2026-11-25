import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import SupplierDialog from "@/components/suppliers/SupplierDialog";

const saveInventorySupplierMock = vi.fn();

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/lib/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage")>()),
  saveInventorySupplier: (...args: unknown[]) => saveInventorySupplierMock(...args),
}));

describe("SupplierDialog", () => {
  it("saves an address typed by hand exactly as typed, with no suggestions", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    saveInventorySupplierMock.mockResolvedValue({ id: "SUP-TYPED001" });

    render(<SupplierDialog open onClose={vi.fn()} onUpdate={vi.fn()} />);

    await user.type(screen.getByLabelText(/supplier name/i), "Example Wholesale");
    await user.click(screen.getByRole("tab", { name: /^contact$/i }));
    await user.type(screen.getByRole("textbox", { name: "Address" }), "Industrial Area, Block 7");
    await user.type(screen.getByRole("textbox", { name: "City" }), "Thessaloniki");
    await user.type(screen.getByRole("textbox", { name: "Postal Code" }), "570 22");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /add supplier/i }));

    expect(saveInventorySupplierMock).toHaveBeenCalledWith(
      expect.objectContaining({
        address: "Industrial Area, Block 7",
        city: "Thessaloniki",
        postalCode: "570 22",
        country: "GRC",
      }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
