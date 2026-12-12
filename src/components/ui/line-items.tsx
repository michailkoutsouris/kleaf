import * as React from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Figure } from "@/components/ui/figure";
import { PlusIcon } from "@/components/ui/phosphor-icons";
import { formatMoney } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* The lines of a document being edited in a dialog (a sale, a quote): one
   bordered list with a hairline between lines, and the totals under it at the
   trailing edge. A line is a grid of Fields; what is rarely changed on a line
   goes in a CollapsibleRegion inside it. */

const LineItemList = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      role="list"
      className={cn("kleaf-frame divide-y divide-border", className)}
      {...props}
    />
  ),
);
LineItemList.displayName = "LineItemList";

const LineItemRow = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} role="listitem" className={cn("grid gap-3 p-3", className)} {...props} />
  ),
);
LineItemRow.displayName = "LineItemRow";

/**
 * A line's main fields on one row from a medium width: what it is, the
 * quantity, two amounts (price, discount), its total and its actions.
 * Cells align at the bottom, so what has no label (the name, the actions)
 * sits level with the controls under the labels.
 */
const LineItemFields = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("grid items-end gap-3 grid-cols-[minmax(0,1fr)_4.5rem_7rem_7rem_6rem_auto]", className)}
    {...props}
  />
);

/** The line's icon buttons, a control high, so a bottom-aligned row sets them level with its controls. */
const LineItemActions = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex h-[var(--control-h)] items-center gap-0.5", className)} {...props} />
);

/** A line's total: labelled like the fields beside it and set like a control, so it lines up with them. */
const LineItemTotal = ({ children }: { children: React.ReactNode }) => (
  <Field>
    <FieldLabel className="ml-auto">{t("Line total")}</FieldLabel>
    <div className="flex h-[var(--control-h)] items-center justify-end font-mono text-control font-medium tabular-nums">
      {children}
    </div>
  </Field>
);

/** The totals under the lines: `LineItemTotalRow`s, the last one `total`. */
const LineItemTotals = ({ className, ...props }: React.HTMLAttributes<HTMLDListElement>) => (
  <dl className={cn("ml-auto grid w-full max-w-xs gap-1.5 text-control", className)} {...props} />
);

const LineItemTotalRow = ({
  label,
  value,
  total = false,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  /** The figure the document comes to: heavier, over a hairline. */
  total?: boolean;
}) => (
  <div
    className={cn(
      "flex items-baseline justify-between gap-4",
      total && "mt-1 border-t border-border pt-2 text-sm font-semibold",
    )}
  >
    <dt className={total ? undefined : "text-muted-foreground"}>{label}</dt>
    <dd>
      <Figure>{value}</Figure>
    </dd>
  </div>
);

/**
 * A document's totals, in one order and wording everywhere: the subtotal,
 * the discount and shipping when there are any, the tax and the total, each
 * in `currency`. Dialogs pass figures only.
 */
function DocumentTotals({
  net,
  discount,
  shipping,
  tax,
  total,
  currency,
}: {
  net: number;
  discount?: number | null;
  shipping?: number | null;
  tax: number;
  total: number;
  currency: string | null | undefined;
}) {
  const money = (value: number) => formatMoney(value, currency);
  return (
    <LineItemTotals>
      <LineItemTotalRow label={t("Subtotal")} value={money(net)} />
      {discount ? <LineItemTotalRow label={t("Discount")} value={`−${money(discount)}`} /> : null}
      {shipping ? <LineItemTotalRow label={t("Shipping")} value={money(shipping)} /> : null}
      <LineItemTotalRow label={t("Tax")} value={money(tax)} />
      <LineItemTotalRow total label={t("Total")} value={money(total)} />
    </LineItemTotals>
  );
}

/**
 * What closes a document's line list in a dialog: the Add line button (with
 * any field beside it, `extra`) at the start and the totals (`children`) at
 * the end.
 */
function LineItemsFooter({
  onAdd,
  addDisabled,
  extra,
  children,
}: {
  onAdd: () => void;
  addDisabled?: boolean;
  extra?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Button type="button" variant="outline" onClick={onAdd} disabled={addDisabled}>
          <PlusIcon />
          {t("Add line")}
        </Button>
        {extra}
      </div>
      {children}
    </div>
  );
}

export {
  DocumentTotals,
  LineItemActions,
  LineItemFields,
  LineItemList,
  LineItemRow,
  LineItemsFooter,
  LineItemTotal,
  LineItemTotalRow,
  LineItemTotals,
};
