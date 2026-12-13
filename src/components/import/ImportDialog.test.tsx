import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CATALOG_IMPORT } from "@/features/products-services/catalog-import";
import { CUSTOMER_IMPORT } from "@/features/customers/customer-import";
import { ImportDialog } from "@/components/import/ImportDialog";
import { OPENING_STOCK_IMPORT } from "@/features/inventory/opening-stock-import";
import { SUPPLIER_IMPORT } from "@/features/suppliers/supplier-import";
import type { RpcName } from "@/lib/rpc-api";
import { renderInApp as render } from "@/test/render";
import { refusal, serveRpc } from "@/test/service";

const toast = vi.fn();
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

/** The local service: each test gives its answers; `sentTo` reads what was sent, without the clientMutationId. */
let service: ReturnType<typeof serveRpc>;
const sentTo = (rpc: RpcName) => service.sent(rpc).map(({ clientMutationId: _, ...args }) => args);

beforeEach(() => {
  service = serveRpc();
});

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
  it("previews only once the required fields have columns, then imports the previewed rows", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    service.answer({
      "customers.getImportPreview": {
        records: [{ row: 2, fullName: "Anna Konstantinou", email: "anna@example.com", country: "GRC" }],
        errors: [],
      },
    });
    service.answer({ "customers.importCustomers": { imported: 1, publicIds: ["CUS-1"] } });
    render(<ImportDialog definition={CUSTOMER_IMPORT} open onClose={onClose} />);

    await user.upload(screen.getByLabelText("File"), FILE);
    // A column named like a field is matched to it; the others wait for a choice.
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Email" })).toHaveTextContent("Email"));
    expect(screen.getByRole("combobox", { name: "Full name *" })).toHaveTextContent("Not imported");
    // The step is checked when it is left: each required field without a column says so.
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getAllByText("Choose a column.")).toHaveLength(2);
    expect(screen.getByRole("combobox", { name: "Full name *" })).toHaveAttribute("aria-invalid", "true");
    expect(service.calls()).toEqual([]);

    await chooseColumn(user, "Full name *", "Name");
    await chooseColumn(user, "Country *", "Land");
    await user.click(screen.getByRole("button", { name: "Preview" }));

    expect(await screen.findByText("Customers to import: 1")).toBeInTheDocument();
    expect(sentTo("customers.getImportPreview")).toEqual([REQUEST]);
    expect(screen.getByRole("cell", { name: "Anna Konstantinou" })).toBeInTheDocument();
    expect(sentTo("customers.importCustomers")).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(sentTo("customers.importCustomers")).toEqual([REQUEST]));
    // A write goes with its own idempotency key.
    expect(service.sent("customers.importCustomers")[0].clientMutationId).toEqual(expect.any(String));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Customers imported" }));
  });

  it("says which step it is on, and Back keeps the file and the columns matched", async () => {
    const user = userEvent.setup();
    render(<ImportDialog definition={CUSTOMER_IMPORT} open onClose={vi.fn()} />);

    expect(screen.getByText("Step 1 of 3")).toBeInTheDocument();
    // Leaving the first step without a file says so under the field.
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a file to continue.");

    await user.upload(screen.getByLabelText("File"), FILE);
    expect(await screen.findByText("Step 2 of 3")).toBeInTheDocument();
    await chooseColumn(user, "Full name *", "Name");

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("Step 1 of 3")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("combobox", { name: "Full name *" })).toHaveTextContent("Name");
  });

  it("lists the rows that fail the customer form's checks with row, field and reason, and offers no import", async () => {
    const user = userEvent.setup();
    service.answer({
      "customers.getImportPreview": {
        records: [{ row: 2, fullName: "Anna Konstantinou", email: "not-an-email", country: "GRC" }],
        errors: [{ row: 3, field: "country", message: "Customer country is invalid" }],
      },
    });
    render(<ImportDialog definition={CUSTOMER_IMPORT} open onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText("File"), FILE);
    await chooseColumn(user, "Full name *", "Name");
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
    service.answer({
      "customers.getImportPreview": {
        records: [{ row: 2, fullName: "Anna Konstantinou", email: "anna@example.com", country: "GRC" }],
        errors: [],
      },
    });
    service.answer({
      "customers.importCustomers": refusal("IMPORT_FAILED", "Row 2 couldn't be saved, so nothing was imported.", 422, {
        details: { errors: [{ row: 2, field: null, message: "This row couldn't be saved." }] },
      }),
    });
    render(<ImportDialog definition={CUSTOMER_IMPORT} open onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText("File"), FILE);
    await chooseColumn(user, "Full name *", "Name");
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
    render(<ImportDialog definition={CUSTOMER_IMPORT} open onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText("File"), new File(["x"], "clients.xls"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Couldn't read the file", description: "Choose a CSV or Excel (.xlsx) file." }),
      ),
    );
    expect(screen.queryByRole("combobox", { name: "Full name *" })).not.toBeInTheDocument();
  });
});

describe("supplier import wizard", () => {
  it("adds the supplier form's own checks to the rows the local service previewed", async () => {
    const user = userEvent.setup();
    service.answer({
      "suppliers.getImportPreview": {
        records: [
          { row: 2, name: "Acme Parts", email: "orders@acme.example", country: "GRC" },
          { row: 3, name: " ", email: "not-an-email" },
        ],
        errors: [{ row: 4, field: "country", message: "Supplier country is invalid" }],
      },
    });
    render(<ImportDialog definition={SUPPLIER_IMPORT} open onClose={vi.fn()} />);

    await user.upload(
      screen.getByLabelText("File"),
      new File(["Name;Email;Country\nAcme Parts;orders@acme.example;GR\n"], "suppliers.csv", { type: "text/csv" }),
    );
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Name *" })).toHaveTextContent("Name"));
    await user.click(screen.getByRole("button", { name: "Preview" }));

    await waitFor(() =>
      expect(problemRows()).toEqual([
        ["3", "Name", "Supplier name is required"],
        ["3", "Email", "Invalid email format"],
        ["4", "Country", "Supplier country is invalid"],
      ]),
    );
    expect(screen.getByText("Suppliers to import: 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
    expect(sentTo("suppliers.getImportPreview")).toEqual([
      { rows: [["Acme Parts", "orders@acme.example", "GR"]], mapping: { name: 0, email: 1, country: 2 }, fileName: "suppliers.csv" },
    ]);
  });
});

describe("catalog import wizard", () => {
  const CATALOG_FILE = new File(["Name;Price\nBrake pads;35\n"], "catalog.csv", { type: "text/csv" });

  it("asks for one type for the whole file when no column holds it, and sends that choice", async () => {
    const user = userEvent.setup();
    service.answer({
      "catalog.getImportPreview": {
        records: [{ row: 2, name: "Brake pads", itemType: "service", defaultPrice: 35, locationName: "Central Warehouse" }],
        errors: [],
      },
    });
    service.answer({ "catalog.importCatalogItems": { imported: 1, publicIds: ["PSV-1"] } });
    render(<ImportDialog definition={CATALOG_IMPORT} open onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText("File"), CATALOG_FILE);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Selling price" })).toHaveTextContent("Price"));
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose product or service");
    expect(service.calls()).toEqual([]);

    await user.click(screen.getByRole("combobox", { name: "Type of every item *" }));
    await user.click(screen.getByRole("option", { name: "Service" }));
    await user.click(screen.getByRole("button", { name: "Preview" }));

    const request = { rows: [["Brake pads", "35"]], mapping: { name: 0, defaultPrice: 1 }, fileName: "catalog.csv", itemType: "service" };
    expect(await screen.findByRole("cell", { name: "Central Warehouse" })).toBeInTheDocument();
    expect(sentTo("catalog.getImportPreview")).toEqual([request]);
    expect(screen.getByRole("cell", { name: "Service" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(sentTo("catalog.importCatalogItems")).toEqual([request]));
  });

  it("takes each item's type from its column once one is mapped, and stops asking", async () => {
    const user = userEvent.setup();
    render(<ImportDialog definition={CATALOG_IMPORT} open onClose={vi.fn()} />);

    await user.upload(
      screen.getByLabelText("File"),
      new File(["Name;Item type\nBrake pads;product\n"], "catalog.csv", { type: "text/csv" }),
    );

    await waitFor(() => expect(screen.getByRole("combobox", { name: "Item type" })).toHaveTextContent("Item type"));
    expect(screen.queryByRole("combobox", { name: "Type of every item *" })).not.toBeInTheDocument();
  });
});

describe("opening stock import wizard", () => {
  it("needs a SKU and a quantity column, previews each item at its location and imports it", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    service.answer({
      "inventory.getOpeningStockImportPreview": {
        records: [{ row: 2, sku: "BOLT-1", name: "Bolt", quantity: 120, locationName: "Downtown Store" }],
        errors: [],
      },
    });
    service.answer({ "inventory.importOpeningStock": { imported: 1, publicIds: ["ITM-1"] } });
    render(<ImportDialog definition={OPENING_STOCK_IMPORT} open onClose={onClose} />);

    await user.upload(
      screen.getByLabelText("File"),
      new File(["SKU;Name;Qty\nBOLT-1;Bolt;120\n"], "stock.csv", { type: "text/csv" }),
    );
    await waitFor(() => expect(screen.getByRole("combobox", { name: "SKU *" })).toHaveTextContent("SKU"));
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByText("Choose a column.")).toBeInTheDocument();
    expect(service.calls()).toEqual([]);
    await chooseColumn(user, "Quantity *", "Qty");
    await user.click(screen.getByRole("button", { name: "Preview" }));

    expect(await screen.findByText("Stock levels to import: 1")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Downtown Store" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() =>
      expect(sentTo("inventory.importOpeningStock")).toEqual([
        { rows: [["BOLT-1", "Bolt", "120"]], mapping: { sku: 0, name: 1, quantity: 2 }, fileName: "stock.csv" },
      ]),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Opening stock imported" }));
  });
});
