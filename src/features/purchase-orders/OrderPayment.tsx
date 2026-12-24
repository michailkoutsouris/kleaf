import { useState, type ComponentType, type FormEvent, type ReactElement, useId } from "react";

import { ActionsMenu, type ActionsMenuSection } from "@/components/ui/actions-menu";
import { VocabularyBadge } from "@/components/ui/badge";
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { Field, FieldLabel, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { MoneyInput } from "@/components/ui/money-input";
import { Slider } from "@/components/ui/slider";
import { CheckCircleIcon, ProhibitIcon, WalletIcon } from "@/components/ui/phosphor-icons";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { recordSavedToast } from "@/lib/record-toasts";
import { t } from "@/lib/i18n";
import { savePayment, type Bill, type PurchaseOrder } from "./purchase-orders-storage";
import { formatMoney } from "@/lib/formats";
import { moneyStep } from "@/shared/rounding";
import { PAYMENT_STATUS } from "@/lib/payment-vocabularies";
import { errorToast } from "@/lib/errors";

type BillStatus = Bill["status"];

export const BillStatusBadge = ({ status }: { status: BillStatus }) => (
  <VocabularyBadge vocabulary={PAYMENT_STATUS} value={status} />
);

const OPTIONS: Array<{
  value: BillStatus;
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
}> = [
  {
    value: "unpaid",
    icon: ProhibitIcon,
    title: "Mark as unpaid",
    description: "Nothing has been paid yet.",
  },
  {
    value: "partial",
    icon: WalletIcon,
    title: "Mark as partially paid",
    description: "Record the amount paid so far.",
  },
  {
    value: "paid",
    icon: CheckCircleIcon,
    title: "Mark as paid",
    description: "The expense is fully paid.",
  },
];

/** What the payment actions read from an expense or order. */
export type PaymentTarget = Pick<Bill, "id" | "name" | "status" | "paidAmount" | "amount" | "version"> & { currency?: string | null };

/** What the bill form edits and its payment menu reads: a bill as the Expenses tab lists it, or a purchase order seen as one. */
export type BillTarget = PaymentTarget & Pick<Bill, "supplierId" | "date" | "kind">;

/** A purchase order seen as a bill: an expense's title is its notes, an order has none. */
export function billFromOrder(order: PurchaseOrder): BillTarget {
  return {
    id: order.id,
    name: order.kind === "expense" ? order.notes || null : null,
    amount: order.total,
    currency: order.currency,
    status: order.paymentStatus,
    paidAmount: order.paidAmount ?? 0,
    supplierId: order.supplierId,
    date: order.orderDate,
    kind: order.kind,
    version: order.version,
  };
}

/**
 * An expense's payment as menu actions: unpaid and paid save at once; partially paid
 * asks for the amount first (`openPartial`). The status it already has is greyed,
 * except partially paid, which can take a new amount.
 *
 * `bill` comes back as this menu last saved it: a dialog that keeps the record
 * it opened with then shows the new payment, and saves the rest at its version.
 */
export function usePaymentActions<T extends PaymentTarget>(opened: T | null) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Pick<Bill, "id" | "version" | "status" | "paidAmount"> | null>(null);
  const bill = opened && saved?.id === opened.id && saved.version > opened.version ? { ...opened, ...saved } : opened;

  const save = async (status: BillStatus, paidAmount: number) => {
    if (!bill) return false;
    setSaving(true);
    try {
      // Payment-only update: leaves the order's status, items, totals, shipping
      // and discount untouched. The server clamps partial and derives paid/unpaid.
      const order = await savePayment(bill, status, paidAmount);
      setSaved({ id: order.id, version: order.version, status: order.paymentStatus, paidAmount: order.paidAmount });
      recordSavedToast("purchase_order", { isNew: false, name: bill.name || bill.id, link: { to: "expenses" } });
      return true;
    } catch (error) {
      errorToast(t("Couldn't save changes"), error);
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
        tone: PAYMENT_STATUS.tone(option.value) ?? "neutral",
        title: t(option.title),
        description: t(option.description),
        enabled: option.value === "partial" || option.value !== bill?.status,
      })),
    },
  ];

  const onAction = (key: string, openPartial: () => void) => {
    if (!bill) return;
    if (key === "partial") openPartial();
    else if (key === "paid" || key === "unpaid") void save(key, key === "paid" ? bill.amount : 0);
  };

  return { bill, sections, saving, save, onAction };
}

type PaymentActions = ReturnType<typeof usePaymentActions>;

/** The sidecar Manage payment button of a saved expense's dialog (none for a new one): the payment menu, and the amount pane for a part payment. */
export function paymentSidecarAction(payment: PaymentActions): SidecarAction[] {
  const { bill } = payment;
  if (!bill) return [];
  return [{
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
  }];
}

/** A table row's payment button: the payment menu under the row's own trigger. */
export function PaymentMenu({ bill, trigger }: { bill: PaymentTarget; trigger: ReactElement }) {
  const payment = usePaymentActions(bill);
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
        bill={payment.bill ?? bill}
        busy={payment.saving}
        onSave={payment.save}
      />
    </>
  );
}

interface PartPaymentDialogProps {
  open: boolean;
  onClose: () => void;
  bill: PaymentTarget;
  busy: boolean;
  onSave: (status: BillStatus, paidAmount: number) => Promise<boolean>;
}

/** The amount paid so far on an expense, out of its full price. */
function PartPaymentDialog({ open, onClose, bill, busy, onSave }: PartPaymentDialogProps) {
  const uid = useId();
  const { currencyCode } = useBusinessCurrency();
  const billCurrency = bill.currency ?? currencyCode;
  const [amount, setAmount] = useState("0");

  useFormFill(open, [bill.id, bill.paidAmount], () => {
    setAmount(String(bill.paidAmount ?? 0));
  });

  const max = bill.amount;
  const paid = Math.max(0, Math.min(max, Number(amount) || 0));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await onSave("partial", paid)) onClose();
  };

  return (
    <FormDialogShell showsMoney
      open={open}
      onClose={onClose}
      title={t("Mark as partially paid")}
      description={bill.name || bill.id}
      size="md"
    >
      <div>
        <div className="space-y-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{t("Full price")}</span>
            <span className="font-medium tabular-nums">{formatMoney(max, billCurrency)}</span>
          </div>
          <Slider
            value={[paid]}
            onValueChange={([value]) => setAmount(String(value))}
            min={0}
            max={max}
            step={moneyStep(billCurrency)}
            aria-label={t("Amount paid")}
          />
          <Field>
            <FieldLabel htmlFor={`${uid}-part-payment-amount`}>{t("Amount paid")}</FieldLabel>
            <MoneyInput
              id={`${uid}-part-payment-amount`}
              currencyCode={billCurrency}
              max={String(max)}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              disabled={busy}
            />
          </Field>
        </div>
        <FormDialogFooter cancel="Cancel" busy={busy}>
          <SaveButton onClick={submit} loading={busy}>
            {t("Save changes")}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
}
