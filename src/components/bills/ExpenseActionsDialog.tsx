import { useEffect, useRef, useState, type ComponentType } from "react";

import {
  ACTION_TONES,
  ActionsDialog,
} from "@/components/ui/actions-dialog";
import { Badge } from "@/components/ui/badge";
import { MoneyInput } from "@/components/ui/money-input";
import { Slider } from "@/components/ui/slider";
import { CheckCircle2, CircleOff, Save, Wallet } from "@/components/ui/phosphor-icons";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { savePayment, type Bill, type PurchaseOrder } from "@/lib/storage";
import { formatMoney } from "@/shared/currency";

type BillStatus = Bill["status"];

/** How a payment status reads everywhere an expense shows it: one label and one tone each. */
export const BILL_STATUS: Record<
  BillStatus,
  { label: string; variant: "success" | "warning" | "destructive" }
> = {
  unpaid: { label: "Unpaid", variant: "destructive" },
  partially_paid: { label: "Partially paid", variant: "warning" },
  paid: { label: "Paid", variant: "success" },
};

export const BillStatusBadge = ({ status }: { status: BillStatus }) => (
  <Badge variant={BILL_STATUS[status].variant}>{t(BILL_STATUS[status].label)}</Badge>
);

const OPTIONS: Array<{
  value: BillStatus;
  icon: ComponentType<{ className?: string }>;
  accent: string;
  title: string;
  description: string;
}> = [
  {
    value: "unpaid",
    icon: CircleOff,
    accent: ACTION_TONES.danger,
    title: "Mark as unpaid",
    description: "Nothing has been paid yet.",
  },
  {
    value: "partially_paid",
    icon: Wallet,
    accent: ACTION_TONES.warning,
    title: "Mark as partially paid",
    description: "Record the amount paid so far.",
  },
  {
    value: "paid",
    icon: CheckCircle2,
    accent: ACTION_TONES.success,
    title: "Mark as paid",
    description: "The expense is fully paid.",
  },
];

/**
 * Adapt a purchase order into the minimal `Bill` shape the payment dialog reads
 * (id / status / paidAmount / amount). Lets the Orders tab reuse this dialog —
 * `savePayment` only touches the payment fields, so nothing else is affected.
 */
export function billFromOrder(order: PurchaseOrder): Bill {
  return {
    id: order.id,
    supplierId: order.supplierId,
    name: order.id,
    amount: order.total,
    status:
      order.paymentStatus === "paid"
        ? "paid"
        : order.paymentStatus === "partial"
          ? "partially_paid"
          : "unpaid",
    paidAmount: order.paidAmount ?? 0,
    date: order.orderDate,
    hasItemLines: (order.itemCount ?? order.items?.length ?? 0) > 0,
    orderStatus: order.status,
  };
}

interface ExpenseActionsDialogProps {
  open: boolean;
  onClose: () => void;
  /** Freshest list row — its status seeds the selection. */
  bill: Bill | null;
  /** Called after a successful save with the new payment state, so a host that
   *  keeps payment in local state (e.g. the order edit dialog's Payment tab) can
   *  reflect it without a re-fetch. A plain `() => void` is also accepted. */
  onSaved?: (result: { status: BillStatus; paidAmount: number }) => void;
}

export function ExpenseActionsDialog({
  open,
  onClose,
  bill: currentBill,
  onSaved,
}: ExpenseActionsDialogProps) {
  const { currencyCode } = useOrganizationCurrency();
  const { toast } = useToast();
  const [selected, setSelected] = useState<BillStatus>("unpaid");
  const [amount, setAmount] = useState("0");
  const [saving, setSaving] = useState(false);

  // The expense stays on screen while the dialog closes (its host clears `bill` as it shuts).
  const lastBill = useRef(currentBill);
  if (currentBill) lastBill.current = currentBill;
  const bill = lastBill.current;

  // Seed the form when the dialog opens for a (different) expense.
  useEffect(() => {
    if (open && bill) {
      setSelected(bill.status);
      setAmount(String(bill.paidAmount ?? 0));
    }
  }, [open, bill?.id, bill?.status]);

  const money = (value: number) => formatMoney(value, currencyCode);
  const max = bill?.amount ?? 0;
  const paid = Math.max(0, Math.min(max, Number(amount) || 0));

  const submit = async () => {
    if (!bill) return;
    const status = selected;
    const paidAmount = status === "unpaid" ? 0 : status === "paid" ? max : paid;
    setSaving(true);
    try {
      // Payment-only update: leaves the order's status, items, totals, shipping
      // and discount untouched. The server clamps partial and derives paid/unpaid.
      await savePayment(bill.id, status, paidAmount);
      toast({
        title: t("Changes saved"),
        description: t("Payment status updated successfully"),
        actions: [toastLinks.expenses()],
      });
      onSaved?.({ status, paidAmount });
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error
            ? error.message
            : t("Failed to update payment status. Please try again."),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ActionsDialog
      open={open}
      onClose={onClose}
      loading={!bill}
      busy={saving}
      title={t("Manage payment")}
      badge={
        bill
          ? {
              label: t(BILL_STATUS[bill.status].label),
              variant: BILL_STATUS[bill.status].variant,
            }
          : undefined
      }
      description={bill ? bill.name || String(bill.id) : undefined}
      aria-label={t("Payment")}
      sections={[
        {
          key: "payment",
          options: OPTIONS.map((opt) => ({
            key: opt.value,
            icon: opt.icon,
            accent: opt.accent,
            title: t(opt.title),
            description: t(opt.description),
            children:
              opt.value === "partially_paid" ? (
                // Slider + input live INSIDE the partial option, shown only
                // while it is the selected one (ActionsDialog gates children).
                <div className="space-y-3 border-t border-border px-3 pb-3 pt-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">
                      {t("Full price")}
                    </span>
                    <span className="font-medium tabular-nums">
                      {money(max)}
                    </span>
                  </div>
                  <Slider
                    value={[paid]}
                    onValueChange={([v]) => setAmount(String(v))}
                    min={0}
                    max={max}
                    step={0.01}
                    aria-label={t("Amount paid")}
                  />
                  <MoneyInput
                    currencyCode={currencyCode}
                    min="0"
                    max={String(max)}
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    disabled={saving}
                    aria-label={t("Amount paid")}
                  />
                </div>
              ) : undefined,
          })),
        },
      ]}
      selectedKey={selected}
      onSelect={(key) => setSelected(key as BillStatus)}
      onSubmit={submit}
      submitLabel={t("Save changes")}
      submitIcon={<Save />}
    />
  );
}
