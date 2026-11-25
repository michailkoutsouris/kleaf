import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { CustomerImportDialog } from "@/components/customers/CustomerImportDialog";

// jsdom lacks the pointer-capture methods Radix Select calls.
beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    scrollIntoView: () => {},
  });
});

const toast = vi.fn();
const previewCustomerImport = vi.fn();
const importCustomers = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/lib/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage")>()),
  previewCustomerImport: (...args: unknown[]) => previewCustomerImport(...args),
  importCustomers: (...args: unknown[]) => importCustomers(...args),
}));

const FILE = new File(["Name;Email;Land\nAnna Konstantinou;anna@example.com;GR\n"], "clients.csv", { type: "text/csv" });
const REQUEST = {
  rows: [["Anna Konstantinou", "anna@example.com", "GR"]],
  mapping: { fullName: 0, email: 1, country: 2 },
  fileName: "clients.csv",
};

async function chooseColumn(user: ReturnType<typeof userEvent.setup>, field: string, column: string) {
  await user.click(screen.getByRole("combobox", { name: field }));
  await user.click(screen.getByRole("option", { name: column }));
}

/** The "rows that can't be imported" table, as [row, field, reason]. */
const problemRows = () =>
  within(screen.getByRole("table", { name: "Rows that can't be imported" }))
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));

describe("customer import wizard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("previews only once the required fields have columns, then imports the previewed rows", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    previewCustomerImport.mockResolvedValue({
      customers: [{ row: 2, fullName: "Anna Konstantinou", email: "anna@example.com", country: "GRC" }],
      errors: [],
    });
    importCustomers.mockResolvedValue({ imported: 1, publicIds: ["CUS-1"] });
    render(<CustomerImportDialog open onClose={onClose} />);

    await user.upload(screen.getByLabelText("File"), FILE);
    // A column named like a field is matched to it; the others wait for a choice.
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Email" })).toHaveTextContent("Email"));
    expect(screen.getByRole("combobox", { name: "Full Name *" })).toHaveTextContent("Not imported");
    expect(screen.getByRole("button", { name: "Preview" })).toBeDisabled();
    expect(screen.getByText("Choose a column for every field marked *.")).toBeInTheDocument();

    await chooseColumn(user, "Full Name *", "Name");
    await chooseColumn(user, "Country *", "Land");
    await user.click(screen.getByRole("button", { name: "Preview" }));

    expect(previewCustomerImport).toHaveBeenCalledWith(REQUEST);
    expect(await screen.findByText("Customers to import: 1")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Anna Konstantinou" })).toBeInTheDocument();
    expect(importCustomers).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Import" }));
    expect(importCustomers).toHaveBeenCalledWith(REQUEST);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Customers imported" }));
  });

  it("lists the rows that fail the customer form's checks with row, field and reason, and offers no import", async () => {
    const user = userEvent.setup();
    previewCustomerImport.mockResolvedValue({
      customers: [{ row: 2, fullName: "Anna Konstantinou", email: "not-an-email", country: "GRC" }],
      errors: [{ row: 3, field: "country", message: "Customer country is invalid" }],
    });
    render(<CustomerImportDialog open onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText("File"), FILE);
    await chooseColumn(user, "Full Name *", "Name");
    await chooseColumn(user, "Country *", "Land");
    await user.click(screen.getByRole("button", { name: "Preview" }));

    await waitFor(() =>
      expect(problemRows()).toEqual([
        ["2", "Email", "Invalid email format"],
        ["3", "Country", "Customer country is invalid"],
      ]),
    );
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
  });

  it("reports the rows that failed while the import was written", async () => {
    const user = userEvent.setup();
    previewCustomerImport.mockResolvedValue({
      customers: [{ row: 2, fullName: "Anna Konstantinou", email: "anna@example.com", country: "GRC" }],
      errors: [],
    });
    importCustomers.mockRejectedValue(
      Object.assign(new Error("Row 2 couldn't be saved, so nothing was imported."), {
        code: "IMPORT_FAILED",
        details: { errors: [{ row: 2, field: null, message: "This row couldn't be saved." }] },
      }),
    );
    render(<CustomerImportDialog open onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText("File"), FILE);
    await chooseColumn(user, "Full Name *", "Name");
    await chooseColumn(user, "Country *", "Land");
    await user.click(screen.getByRole("button", { name: "Preview" }));
    await user.click(await screen.findByRole("button", { name: "Import" }));

    await waitFor(() => expect(problemRows()).toEqual([["2", "—", "This row couldn't be saved."]]));
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Couldn't import customers", variant: "destructive" }),
    );
  });

  it("refuses a file it can't use with the reader's message", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<CustomerImportDialog open onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText("File"), new File(["x"], "clients.xls"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Couldn't read the file", description: "Choose a CSV or Excel (.xlsx) file." }),
      ),
    );
    expect(screen.queryByRole("combobox", { name: "Full Name *" })).not.toBeInTheDocument();
  });
});
