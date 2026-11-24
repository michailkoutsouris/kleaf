// B.R.O. tool registry. Each tool is a thin, declarative wrapper over an
// EXISTING RPC handler, invoked in-process with the caller's real OrgSession —
// so org-scoping, role gates, zod validation, idempotency, and activity logging
// all apply exactly as they do for the UI. Phase 2 ships READ-ONLY tools only.
import type Anthropic from "@anthropic-ai/sdk";

export interface BroToolDef {
  name: string;
  description: string;
  /** JSON Schema for the tool input (Anthropic tool format). */
  input_schema: Anthropic.Tool.InputSchema;
  /** The RPC handler this tool proxies to (must exist in rpcHandlers). */
  rpc: string;
  /** Map the model-supplied args to the handler's arg shape. */
  buildArgs?: (input: Record<string, unknown>) => Record<string, unknown>;
  /** True for write tools — gated behind confirmation in later phases. */
  mutates?: boolean;
}

const limitArg = (input: Record<string, unknown>, fallback = 50) => {
  const n = Number(input.limit);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.trunc(n), 200) : fallback;
};

const optionalLimit: Anthropic.Tool.InputSchema = {
  type: "object",
  properties: {
    limit: { type: "number", description: "Max rows to return (default 50, max 200)." },
  },
};

// ── Read-only tool set (Phase 2) ────────────────────────────────────────────
export const BRO_TOOLS: BroToolDef[] = [
  {
    name: "list_customers",
    description:
      "List the organization's customers (individuals and companies) with their contact details, totals, and segment.",
    input_schema: optionalLimit,
    rpc: "customers.listCustomers",
    buildArgs: (i) => ({ limit: limitArg(i) }),
  },
  {
    name: "list_products_and_services",
    description:
      "List the catalog of sellable products and services (name, price, VAT rate, type, linked inventory).",
    input_schema: optionalLimit,
    rpc: "catalog.listCatalogItems",
    buildArgs: (i) => ({ limit: limitArg(i) }),
  },
  {
    name: "list_inventory_items",
    description:
      "List stock items with current stock levels, cost/selling price, SKU and barcode.",
    input_schema: optionalLimit,
    rpc: "inventory.listInventoryItems",
    buildArgs: (i) => ({ limit: limitArg(i) }),
  },
  {
    name: "list_low_stock_items",
    description: "List inventory items at or below their reorder point (need restocking).",
    input_schema: optionalLimit,
    rpc: "inventory.listLowStockItems",
    buildArgs: (i) => ({ limit: limitArg(i) }),
  },
  {
    name: "list_suppliers",
    description: "List suppliers/vendors with contact and tax details.",
    input_schema: optionalLimit,
    rpc: "inventory.listInventorySuppliers",
    buildArgs: (i) => ({ limit: limitArg(i) }),
  },
  {
    name: "list_purchase_orders",
    description:
      "List purchase orders / supplier orders (supplier, status, totals, dates). Includes the Expenses/Bills.",
    input_schema: optionalLimit,
    rpc: "purchaseOrders.listPurchaseOrders",
    buildArgs: (i) => ({ limit: limitArg(i) }),
  },
  {
    name: "list_sales",
    description: "List customer sales (POS/retail) with items, totals, payment method, and date.",
    input_schema: optionalLimit,
    rpc: "customerSales.listCustomerSales",
    buildArgs: (i) => ({ limit: limitArg(i) }),
  },
  {
    name: "list_invoices",
    description:
      "List issued invoices / receipts (document number, source, customer, totals, cancelled status).",
    input_schema: optionalLimit,
    rpc: "invoices.listInvoices",
    buildArgs: (i) => ({ limit: limitArg(i) }),
  },
  {
    name: "list_vehicles",
    description: "List vehicles in the workshop/fleet (make, model, plate, owner).",
    input_schema: optionalLimit,
    rpc: "vehicles.listVehicles",
    buildArgs: (i) => ({ limit: limitArg(i) }),
  },
  {
    name: "list_repair_orders",
    description: "List repair orders (vehicle, customer, status, line items, totals).",
    input_schema: optionalLimit,
    rpc: "repairOrders.listRepairOrders",
    buildArgs: (i) => ({ limit: limitArg(i) }),
  },
  {
    name: "list_appointments",
    description: "List service appointments (customer, vehicle, date/time, status).",
    input_schema: optionalLimit,
    rpc: "serviceAppointments.listServiceAppointments",
    buildArgs: (i) => ({ limit: limitArg(i) }),
  },
  {
    name: "list_recent_activity",
    description:
      "List recent actions taken in the organization (the History/audit log): creates, updates, deletes, reversals.",
    input_schema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max entries (default 30, max 200)." },
      },
    },
    rpc: "activity.list",
    buildArgs: (i) => ({ limit: limitArg(i, 30) }),
  },
];

// ── Write tool set (Phase 3) — every call requires in-chat user approval ────
// Wrappers over the same mutation handlers the UI uses: idempotent via
// clientMutationId (frozen per approval), org-scoped, logged in the History
// page, and reversible there. EDITOR_ROLES enforced at execution time.
const str = { type: "string" } as const;
const num = { type: "number" } as const;
const bool = { type: "boolean" } as const;

export const BRO_WRITE_TOOLS: BroToolDef[] = [
  {
    name: "save_customer",
    description:
      "Create a customer, or update one when `id` (CUS-…) is given. Look the customer up first to avoid duplicates.",
    input_schema: {
      type: "object",
      properties: {
        id: { ...str, description: "Existing customer public id (CUS-…) to update; omit to create." },
        fullName: { ...str, description: "Full name (individuals) or contact person (companies). Required." },
        customerType: { ...str, enum: ["individual", "business"] },
        companyName: str,
        taxId: { ...str, description: "Greek VAT (ΑΦΜ) if known." },
        email: str,
        phone: str,
        address: str,
        city: str,
        postalCode: str,
        country: { ...str, description: 'ISO country, e.g. "GR".' },
        notes: str,
      },
      required: ["fullName"],
    },
    rpc: "customers.upsertCustomer",
    mutates: true,
  },
  {
    name: "save_supplier",
    description:
      "Create a supplier/vendor, or update one when `id` (SUP-…) is given. ALWAYS list suppliers first and reuse an existing one instead of creating a near-duplicate.",
    input_schema: {
      type: "object",
      properties: {
        id: { ...str, description: "Existing supplier public id (SUP-…) to update; omit to create." },
        name: { ...str, description: "Display/trade name. Required." },
        legalName: str,
        taxId: { ...str, description: "Greek VAT (ΑΦΜ) if known." },
        taxOffice: str,
        email: str,
        phone: str,
        address: str,
        city: str,
        postalCode: str,
        country: str,
        notes: str,
      },
      required: ["name"],
    },
    rpc: "inventory.upsertInventorySupplier",
    mutates: true,
  },
  {
    name: "save_inventory_item",
    description:
      "Create a stock/inventory item, or update one when `id` (ITM-…) is given. SKU and name are required; check for an existing item with the same SKU/barcode first.",
    input_schema: {
      type: "object",
      properties: {
        id: { ...str, description: "Existing item public id (ITM-…) to update; omit to create." },
        sku: { ...str, description: "Unique SKU code. Required." },
        name: { ...str, description: "Item name. Required." },
        barcode: str,
        description: str,
        unit: { ...str, description: 'Unit label, e.g. "pcs".' },
        costPrice: num,
        sellingPrice: num,
        currentStock: { ...num, description: "Initial stock when creating. Do NOT use to adjust stock later — use record_stock_movement." },
        minimumStock: num,
        trackStock: bool,
        notes: str,
      },
      required: ["sku", "name"],
    },
    rpc: "inventory.upsertInventoryItem",
    mutates: true,
  },
  {
    name: "record_stock_movement",
    description:
      "Adjust an existing inventory item's stock by recording a movement (goods received, correction, damage…). Positive quantities; the type decides direction.",
    input_schema: {
      type: "object",
      properties: {
        itemId: { ...str, description: "Inventory item public id (ITM-…). Required." },
        movementType: {
          ...str,
          enum: ["in", "out", "return", "damaged", "expired", "initial"],
          description: '"in"/"return"/"initial" add stock; "out"/"damaged"/"expired" remove it.',
        },
        quantity: { ...num, description: "Positive quantity. Required." },
        unitCost: num,
        notes: str,
      },
      required: ["itemId", "movementType", "quantity"],
    },
    rpc: "inventory.createStockMovement",
    mutates: true,
  },
  {
    name: "save_product_or_service",
    description:
      "Add a sellable product or service to the catalog (what appears on sales/invoices). For a physical product already tracked in inventory, mention the inventory item in notes — linking is done in the app.",
    input_schema: {
      type: "object",
      properties: {
        id: { ...str, description: "Existing catalog public id (PSV-…) to update; omit to create." },
        customName: { ...str, description: "Display name on sales/invoices. Required." },
        defaultPrice: { ...num, description: "Gross selling price. Required for new items." },
        itemType: { ...str, enum: ["product", "service"] },
        vatRate: { ...num, description: "VAT percent, e.g. 24." },
        categoryLabel: { ...str, description: 'Business category label, e.g. "Ανταλλακτικά".' },
        notes: str,
      },
      required: ["customName"],
    },
    rpc: "catalog.upsertCatalogItem",
    buildArgs: (i) => {
      const isService = i.itemType === "service";
      // The NACE category code is authoritative for product-vs-service (server
      // classifier), so pick a code in the matching division: 47 (retail goods)
      // for products, 95 (repair services) for services.
      const categoryCode = isService ? "95.00" : "47.00";
      const label = String(i.categoryLabel ?? (isService ? "Υπηρεσίες" : "Προϊόντα"));
      return {
        id: i.id,
        customName: i.customName,
        defaultPrice: i.defaultPrice ?? 0,
        vatRate: i.vatRate ?? 24,
        notes: i.notes,
        manualTemplate: {
          categoryCode,
          categoryLabel: label,
          templateName: String(i.customName ?? ""),
          itemType: isService ? "service" : "product",
          vatRate: i.vatRate ?? 24,
        },
      };
    },
    mutates: true,
  },
  {
    name: "save_expense_bill",
    description:
      "Record a supplier expense/bill (header-only purchase order in the Expenses tab). The supplier must exist — look it up (or create it) first and pass its SUP-… id.",
    input_schema: {
      type: "object",
      properties: {
        id: { ...str, description: "Existing order public id (POR-…) to update; omit to create." },
        supplierId: { ...str, description: "Supplier public id (SUP-…). Required." },
        amount: { ...num, description: "Total amount. Required." },
        status: { ...str, enum: ["unpaid", "partial", "paid"], description: "Payment status." },
        date: { ...str, description: "Bill date YYYY-MM-DD. Required." },
        paidAmount: { ...num, description: 'Amount already paid (with status "partial").' },
      },
      required: ["supplierId", "amount", "date"],
    },
    rpc: "purchaseOrders.upsertCoreSupplierOrder",
    buildArgs: (i) => ({ ...i, status: i.status ?? "unpaid" }),
    mutates: true,
  },
];

export const BRO_TOOLS_BY_NAME = new Map(
  [...BRO_TOOLS, ...BRO_WRITE_TOOLS].map((t) => [t.name, t]),
);

// Roles that get the write toolset (mirrors EDITOR_ROLES; viewers chat
// read-only). Execution re-checks the role — this only shapes the tool list.
export const toolsForRole = (role: string): BroToolDef[] =>
  ["owner", "admin", "editor"].includes(role)
    ? [...BRO_TOOLS, ...BRO_WRITE_TOOLS]
    : BRO_TOOLS;

/** The Anthropic-format tool array passed to the model. */
export const anthropicToolSpecs = (tools: BroToolDef[]): Anthropic.Tool[] =>
  tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.input_schema,
  }));
