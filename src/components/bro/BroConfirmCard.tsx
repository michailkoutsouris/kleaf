import { Button } from "@/components/ui/button";
import { CheckCircle2, X, Pencil, Plus } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import type { BroProposedAction } from "@/lib/bro-client";

// Human labels + verb for each write tool (mirrors worker/src/bro/tools.ts).
const WRITE_LABELS: Record<string, { create: string; update: string }> = {
  save_customer: { create: "Create customer", update: "Update customer" },
  save_supplier: { create: "Create supplier", update: "Update supplier" },
  save_inventory_item: { create: "Create inventory item", update: "Update inventory item" },
  record_stock_movement: { create: "Record stock movement", update: "Record stock movement" },
  save_product_or_service: { create: "Add product / service", update: "Update product / service" },
  save_expense_bill: { create: "Record expense bill", update: "Update expense bill" },
};

// Fields worth surfacing per tool, in display order.
const KEY_FIELDS: Record<string, string[]> = {
  save_customer: ["fullName", "customerType", "taxId", "email", "phone", "city"],
  save_supplier: ["name", "taxId", "email", "phone", "city"],
  save_inventory_item: ["sku", "name", "sellingPrice", "currentStock", "barcode"],
  record_stock_movement: ["itemId", "movementType", "quantity"],
  save_product_or_service: ["customName", "itemType", "defaultPrice", "vatRate"],
  save_expense_bill: ["supplierId", "amount", "status", "date"],
};

const FIELD_LABELS: Record<string, string> = {
  fullName: "Name", customerType: "Type", taxId: "VAT", email: "Email", phone: "Phone",
  city: "City", name: "Name", sku: "SKU", sellingPrice: "Price", currentStock: "Stock",
  barcode: "Barcode", itemId: "Item", movementType: "Movement", quantity: "Quantity",
  customName: "Name", itemType: "Type", defaultPrice: "Price", vatRate: "VAT",
  supplierId: "Supplier", amount: "Amount", status: "Status", date: "Date",
};

interface BroConfirmCardProps {
  actions: BroProposedAction[];
  decided: boolean;
  onDecision: (decisions: Record<string, boolean>) => void;
}

export function BroConfirmCard({ actions, decided, onDecision }: BroConfirmCardProps) {
  const approveAll = () =>
    onDecision(Object.fromEntries(actions.map((a) => [a.id, true])));
  const declineAll = () =>
    onDecision(Object.fromEntries(actions.map((a) => [a.id, false])));

  return (
    <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
      <p className="text-xs font-medium text-foreground">
        {actions.length === 1
          ? t("B.R.O. wants to make this change:")
          : t("B.R.O. wants to make these changes:")}
      </p>
      <div className="space-y-2">
        {actions.map((action) => {
          const label = WRITE_LABELS[action.name];
          const isUpdate = Boolean(action.input.id);
          const title = label
            ? t(isUpdate ? label.update : label.create)
            : action.name;
          const fields = (KEY_FIELDS[action.name] ?? Object.keys(action.input))
            .filter((k) => action.input[k] != null && action.input[k] !== "")
            .slice(0, 6);
          return (
            <div key={action.id} className="rounded-md border border-border bg-card px-3 py-2">
              <div className="flex items-center gap-1.5 text-sm font-medium">
                {isUpdate ? (
                  <Pencil className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <Plus className="h-3.5 w-3.5 text-primary" />
                )}
                {title}
              </div>
              {fields.length > 0 ? (
                <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                  {fields.map((k) => (
                    <div key={k} className="contents">
                      <dt className="text-muted-foreground">
                        {t(FIELD_LABELS[k] ?? k)}
                      </dt>
                      <dd className="truncate text-foreground">
                        {String(action.input[k])}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
          );
        })}
      </div>
      {decided ? (
        <p className="text-xs text-muted-foreground">{t("Decision recorded.")}</p>
      ) : (
        <div className="flex gap-2 pt-1">
          <Button type="button" size="sm" className="flex-1" onClick={approveAll}>
            <CheckCircle2 className="h-4 w-4" />
            {actions.length === 1 ? t("Approve") : t("Approve all")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="flex-1"
            onClick={declineAll}
          >
            <X className="h-4 w-4" />
            {t("Decline")}
          </Button>
        </div>
      )}
    </div>
  );
}
