import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CustomerDialog from "@/components/customers/CustomerDialog";

const saveCustomerMock = vi.fn();
const updateCustomerMock = vi.fn();
const toastMock = vi.fn();

vi.mock("@/components/ui/address-autocomplete", () => ({
  AddressAutocomplete: () => <input aria-label="Address" />,
}));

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

  it("saves an edit on the version the dialog opened with", async () => {
    const user = userEvent.setup();
    updateCustomerMock.mockResolvedValue(undefined);

    render(
      <CustomerDialog
        open
        onClose={vi.fn()}
        onUpdate={vi.fn()}
        customer={{
          id: "CUS-EDIT1",
          store_id: 0,
          customer_type: "individual",
          full_name: "Opened At Version Two",
          country: "GRC",
          customer_since: "2026-01-01T00:00:00.000Z",
          total_purchases: 0,
          total_visits: 0,
          average_purchase_value: 0,
          customer_segment: "new",
          preferred_contact_method: "email",
          marketing_consent: false,
          is_active: true,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-01-01T00:00:00.000Z",
          created_by: 0,
          version: 2,
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: /update customer/i }));

    await waitFor(() =>
      expect(updateCustomerMock).toHaveBeenCalledWith(
        "CUS-EDIT1",
        expect.objectContaining({ full_name: "Opened At Version Two", version: 2 }),
      ),
    );
  });
});
