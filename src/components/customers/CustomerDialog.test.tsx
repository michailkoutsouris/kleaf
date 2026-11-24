import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CustomerDialog from "@/components/customers/CustomerDialog";

const saveCustomerMock = vi.fn();
const updateCustomerMock = vi.fn();
const toastMock = vi.fn();

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastMock }),
}));

vi.mock("@/lib/storage", () => ({
  saveCustomer: (...args: unknown[]) => saveCustomerMock(...args),
  updateCustomer: (...args: unknown[]) => updateCustomerMock(...args),
}));

describe("CustomerDialog local-first submit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("closes after the local save promise resolves", async () => {
    const user = userEvent.setup();
    let resolveLocalCommit: (value: unknown) => void = () => {};
    saveCustomerMock.mockReturnValue(
      new Promise((resolve) => {
        resolveLocalCommit = resolve;
      }),
    );
    const onClose = vi.fn();

    render(
      <CustomerDialog
        open
        onClose={onClose}
        onUpdate={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText(/full name/i), "Instant Customer");
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    expect(saveCustomerMock).toHaveBeenCalledWith(
      expect.objectContaining({
        full_name: "Instant Customer",
      }),
    );
    expect(screen.getByRole("button", { name: /saving/i })).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();

    resolveLocalCommit({
      id: "CUS-INSTANT1",
      full_name: "Instant Customer",
    });

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("saves an address typed by hand exactly as typed, with no suggestions", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(new Response("[]"));
    vi.stubGlobal("fetch", fetchMock);
    saveCustomerMock.mockResolvedValue({ id: "CUS-TYPED001" });

    render(<CustomerDialog open onClose={vi.fn()} onUpdate={vi.fn()} />);

    await user.type(screen.getByLabelText(/full name/i), "Maria Example");
    await user.click(screen.getByRole("tab", { name: /contact details/i }));
    await user.type(screen.getByRole("textbox", { name: "Address" }), "Odos Ermou 42, 2nd floor");
    await user.type(screen.getByRole("textbox", { name: "City" }), "Athens");
    await user.type(screen.getByRole("textbox", { name: "Postal Code" }), "105 63");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    expect(saveCustomerMock).toHaveBeenCalledWith(
      expect.objectContaining({
        address: "Odos Ermou 42, 2nd floor",
        city: "Athens",
        postal_code: "105 63",
        country: "GRC",
      }),
    );
    // Only the app's own RPC calls (the price lists); nothing looks the address up.
    for (const [url] of fetchMock.mock.calls) expect(String(url)).toMatch(/^\/api\/rpc\//);
  });
});
