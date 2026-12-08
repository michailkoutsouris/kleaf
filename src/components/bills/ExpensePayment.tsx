import { useEffect, useState, type ComponentType, type FormEvent, type ReactElement } from "react";

import { ACTION_TONES, ActionsMenu, type ActionsMenuSection } from "@/components/ui/actions-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { MoneyInput } from "@/components/ui/money-input";
import { Slider } from "@/components/ui/slider";
import { CheckCircleIcon, ProhibitIcon, FloppyDiskIcon, WalletIcon, XIcon } from "@/components/ui/phosphor-icons";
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
    icon: ProhibitIcon,
    accent: ACTION_TONES.danger,
    title: "Mark as unpaid",
    description: "Nothing has been paid yet.",
  },
  {
    value: "partially_paid",
    icon: WalletIcon,
    accent: ACTION_TONES.warning,
    title: "Mark as partially paid",
    description: "Record the amount paid so far.",
  },
  {
    value: "paid",
    icon: CheckCircleIcon,
    accent: ACTION_TONES.success,
    title: "Mark as paid",
    description: "The expense is fully paid.",
  },
];

/**
 * Adapt a purchase order into the minimal `Bill` shape the payment actions read
 * (id / status / paidAmount / amount). `savePayment` only touches the payment
 * fields, so nothing else on the order is affected.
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

/** Told the new payment state after a save, so a host that keeps it locally can show it. */
type OnPaymentSaved = (result: { status: BillStatus; paidAmount: number }) => void;

/**
 * An expense's payment as menu actions: unpaid and paid save at once; partially paid
 * asks for the amount first (`openPartial`). The status it already has is greyed,
 * except partially paid, which can take a new amount.
 */
export function usePaymentActions(bill: Bill | null, onSaved?: OnPaymentSaved) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);

  const save = async (status: BillStatus, paidAmount: number) => {
    if (!bill) return false;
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
      return true;
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error ? error.message : t("Failed to update payment status. Please try again."),
        variant: "destructive",
      });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const sections: ActionsMenuSection[] = [
    {
      key: "payment",
      title: t("Payment"),
      options: OPTIONS.map((option) => ({
        key: option.value,
        icon: option.icon,
        accent: option.accent,
        title: t(option.title),
        description: t(option.description),
        enabled: option.value === "partially_paid" || option.value !== bill?.status,
      })),
    },
  ];

  const onAction = (key: string, openPartial: () => void) => {
    if (!bill) return;
    if (key === "partially_paid") openPartial();
    else if (key === "paid" || key === "unpaid") void save(key, key === "paid" ? bill.amount : 0);
  };

  return { sections, saving, save, onAction };
}

type PaymentActions = ReturnType<typeof usePaymentActions>;

/** The sidecar Manage payment button of an expense's dialog: the payment menu, and the amount pane for a part payment. */
export function paymentSidecarAction(bill: Bill, payment: PaymentActions): SidecarAction {
  return {
    id: "payment",
    label: t("Manage payment"),
    icon: WalletIcon,
    menu: {
      sections: payment.sections,
      disabled: payment.saving,
      onAction: (key, { openPane }) => payment.onAction(key, openPane),
    },
    render: ({ close }) => (
      <PartPaymentDialog open onClose={close} bill={bill} busy={payment.saving} onSave={payment.save} />
    ),
  };
}

/** A table row's payment button: the payment menu under the row's own trigger. */
export function PaymentMenu({ bill, onSaved, trigger }: { bill: Bill; onSaved?: OnPaymentSaved; trigger: ReactElement }) {
  const payment = usePaymentActions(bill, onSaved);
  const [partialOpen, setPartialOpen] = useState(false);
  return (
    <>
      <ActionsMenu
        trigger={trigger}
        sections={payment.sections}
        disabled={payment.saving}
        onAction={(key) => payment.onAction(key, () => setPartialOpen(true))}
      />
      <PartPaymentDialog
        open={partialOpen}
        onClose={() => setPartialOpen(false)}
        bill={bill}
        busy={payment.saving}
        onSave={payment.save}
      />
    </>
  );
}

interface PartPaymentDialogProps {
  open: boolean;
  onClose: () => void;
  bill: Bill;
  busy: boolean;
  onSave: (status: BillStatus, paidAmount: number) => Promise<boolean>;
}

/** The amount paid so far on an expense, out of its full price. */
function PartPaymentDialog({ open, onClose, bill, busy, onSave }: PartPaymentDialogProps) {
  const { currencyCode } = useOrganizationCurrency();
  const [amount, setAmount] = useState("0");

  useEffect(() => {
    if (open) setAmount(String(bill.paidAmount ?? 0));
  }, [open, bill.id, bill.paidAmount]);

  const max = bill.amount;
  const paid = Math.max(0, Math.min(max, Number(amount) || 0));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await onSave("partially_paid", paid)) onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <FormDialogShell
        title={t("Mark as partially paid")}
        description={bill.name || String(bill.id)}
        contentClassName="sm:max-w-md"
      >
        <form onSubmit={submit} noValidate>
          <div className="space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{t("Full price")}</span>
              <span className="font-medium tabular-nums">{formatMoney(max, currencyCode)}</span>
            </div>
            <Slider
              value={[paid]}
              onValueChange={([value]) => setAmount(String(value))}
              min={0}
              max={max}
              step={0.01}
              aria-label={t("Amount paid")}
            />
            <Field>
              <FieldLabel htmlFor="part-payment-amount">{t("Amount paid")}</FieldLabel>
              <MoneyInput
                id="part-payment-amount"
                currencyCode={currencyCode}
                min="0"
                max={String(max)}
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                disabled={busy}
              />
            </Field>
          </div>
          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={busy}>
              <FloppyDiskIcon />
              {t("Save changes")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
}
