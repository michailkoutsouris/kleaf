// Changes the ticked rows of a list at once: the toolbar's button, and the
// dialog each such list wraps with its own prices and pickers.
import { useId, useState, type ComponentType, type ReactNode } from "react";
import type { Table } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldHint, FieldLabel, FieldRow } from "@/components/ui/field";
import { Figure } from "@/components/ui/figure";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { InsetList, ListRow } from "@/components/ui/list";
import { MoneyInput } from "@/components/ui/money-input";
import { PercentInput } from "@/components/ui/percent-input";
import { PencilIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { errorToast } from "@/lib/errors";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { ACTIVE_STATUS } from "@/lib/vocabulary";
import { bulkPatch, type PriceChange } from "@/shared/bulk-change";
import { MONEY_MAX } from "@/shared/currency";
import { PRICE_LIST_MAX } from "@/shared/field-limits";
import { IMPORT_LIMITS } from "@/shared/import-limits";
import type { ActiveStatus } from "@/shared/vocabularies";

/** How many prices the dialog shows before saving, old and new. */
const PRICES_SHOWN = 5;

export interface BulkDialogProps<Row> {
  /** The ticked rows the filters leave, as the list holds them now. */
  rows: Row[];
  onClose: () => void;
  onSaved: () => void;
}

/** "Change 12 selected", in a table's toolbar while such rows are ticked (selectColumn). A row a filter hides is not among them. */
export function BulkChangeButton<Row>({ table, dialog: Dialog }: { table: Table<Row>; dialog: ComponentType<BulkDialogProps<Row>> }) {
  const [open, setOpen] = useState(false);
  const rows = table.getFilteredSelectedRowModel().rows.map((row) => row.original);
  return (
    <>
      {rows.length > 0 ? (
        // Saving clears the ticks and takes this button away: focus then goes to the head's box.
        <Button variant="outline" data-return-focus="[data-select-all]" onClick={() => setOpen(true)}>
          <PencilIcon />
          {t("Change {{count}} selected", { count: rows.length })}
        </Button>
      ) : null}
      {open ? <Dialog rows={rows} onClose={() => setOpen(false)} onSaved={() => table.resetRowSelection()} /> : null}
    </>
  );
}

interface BulkChangeDialogProps<Row, Price extends string, Fields> extends BulkDialogProps<Row> {
  /** How the list of new prices names a row. */
  name: (row: Row) => string;
  /** The prices one of which can change, by the row's field. */
  prices: ReadonlyArray<{ value: Price; label: string }>;
  priceHint?: string;
  /** What `children` picked, by the row's field; undefined leaves a field as it is. */
  set: Fields;
  /** The list's own pickers, each starting at "Leave as it is". */
  children: ReactNode;
  quickAdd?: SidecarAction[];
  save: (change: { items: Array<{ id: string; expectedVersion: number }>; set: Fields; price?: PriceChange<Price> }) => Promise<{ changed: number }>;
}

export function BulkChangeDialog<Row extends { id: string; version: number }, Price extends string, Fields extends Record<string, unknown>>({
  rows,
  onClose,
  onSaved,
  name,
  prices,
  priceHint,
  set,
  children,
  quickAdd,
  save,
}: BulkChangeDialogProps<Row, Price, Fields>) {
  const uid = useId();
  const { currencyCode, formatAmount } = useBusinessCurrency();
  const [field, setField] = useState<Price | "">("");
  const [by, setBy] = useState<"percent" | "amount">("percent");
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);

  const bounds = by === "percent" ? PRICE_LIST_MAX.adjustment : { min: 0, max: MONEY_MAX };
  const figure = Number(typed);
  const refused = typed.trim() !== "" && !(figure >= bounds.min && figure <= bounds.max);
  const price: PriceChange<Price> | undefined =
    field && typed.trim() && !refused ? { field, ...(by === "percent" ? { percent: figure } : { amount: figure }) } : undefined;

  // The service works out each record the same way (bulkPatch): what shows here is what is saved.
  const changes = rows
    .map((row) => ({ row, patch: bulkPatch(row, { set, price }, currencyCode) }))
    .filter(({ patch }) => Object.keys(patch).length > 0);
  const repriced = changes.filter(({ patch }) => price && price.field in patch);
  const tooMany = changes.length > IMPORT_LIMITS.rows;

  const submit = async () => {
    setSaving(true);
    try {
      const { changed } = await save({ items: changes.map(({ row }) => ({ id: row.id, expectedVersion: row.version })), set, price });
      toast({
        title: t("Changes saved"),
        description: t("Items changed: {{count}}. You can undo this from History.", { count: changed }),
        actions: [toastLinks.history()],
      });
      onSaved();
      onClose();
    } catch (error) {
      errorToast(t("Couldn't change the items"), error);
    } finally {
      setSaving(false);
    }
  };

  const priceInput = {
    ...bounds,
    id: `${uid}-price`,
    value: typed,
    onChange: (event: { target: { value: string } }) => setTyped(event.target.value),
    "aria-invalid": refused ? true : undefined,
    "aria-describedby": refused ? `${uid}-price-error` : undefined,
  };

  return (
    <FormDialogShell open onClose={onClose} showsMoney size="xl" quickAdd={quickAdd} title={t("Change selected items")}>
      <div className="space-y-4">
        <FieldRow columns={3}>
          <Field>
            <FieldLabel>{t("Price")}</FieldLabel>
            <Select none={t("Leave as it is")} value={field} onValueChange={(value) => setField(value as Price | "")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectOptions options={prices} /></SelectContent>
            </Select>
          </Field>
          {field ? (
            <>
              <Field>
                <FieldLabel>{t("How it changes")}</FieldLabel>
                <Select
                  value={by}
                  onValueChange={(value) => {
                    setBy(value as typeof by);
                    setTyped("");
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectOptions options={[{ value: "percent", label: t("By a percent") }, { value: "amount", label: t("To an amount") }]} />
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-price`}>{by === "percent" ? t("Percent") : t("New price")}</FieldLabel>
                {by === "percent" ? <PercentInput {...priceInput} /> : <MoneyInput {...priceInput} />}
                {refused ? (
                  <FieldError id={`${uid}-price-error`}>
                    {t("Enter a number from {{min}} to {{max}}.", { min: formatNumber(bounds.min), max: formatNumber(bounds.max) })}
                  </FieldError>
                ) : null}
              </Field>
            </>
          ) : null}
        </FieldRow>
        {field && priceHint ? <FieldHint>{priceHint}</FieldHint> : null}
        {children}

        <p role="status" className="text-control font-medium">
          {t("Items that change: {{count}} of {{total}}", { count: changes.length, total: formatNumber(rows.length) })}
        </p>
        {tooMany ? <FieldError>{t("Change at most {{max}} items at once.", { max: formatNumber(IMPORT_LIMITS.rows) })}</FieldError> : null}
        {price && "percent" in price && rows.some((row) => !(row as Record<string, unknown>)[price.field]) ? (
          <FieldHint>{t("An item without this price stays without one.")}</FieldHint>
        ) : null}
        {price && repriced.length > 0 ? (
          <InsetList aria-label={t("New prices")}>
            {repriced.slice(0, PRICES_SHOWN).map(({ row, patch }) => {
              const was = (row as Record<string, unknown>)[price.field] as number | null | undefined;
              return (
                <ListRow
                  key={row.id}
                  title={name(row)}
                  trailing={
                    <span className="flex shrink-0 items-baseline gap-1.5 pr-2">
                      <Figure className="text-muted-foreground line-through">{was == null ? "—" : formatAmount(was)}</Figure>
                      <span className="text-muted-foreground" aria-hidden="true">→</span>
                      <Figure>{formatAmount(patch[price.field] as number)}</Figure>
                    </span>
                  }
                />
              );
            })}
            {repriced.length > PRICES_SHOWN ? (
              <li className="px-3 py-1.5 text-xs text-muted-foreground">{t("and {{count}} more", { count: repriced.length - PRICES_SHOWN })}</li>
            ) : null}
          </InsetList>
        ) : null}
      </div>
      <FormDialogFooter cancel="Cancel" busy={saving}>
        {/* A price picked with no figure yet would be left out without a word. */}
        <SaveButton onClick={() => void submit()} loading={saving} disabled={changes.length === 0 || tooMany || (field !== "" && !price)}>
          {t("Save changes")}
        </SaveButton>
      </FormDialogFooter>
    </FormDialogShell>
  );
}

/** Active or inactive on every row, "" to leave it. */
export function BulkStatusField({ value, onChange }: { value: ActiveStatus | ""; onChange: (value: ActiveStatus | "") => void }) {
  return (
    <Field>
      <FieldLabel>{t("Status")}</FieldLabel>
      <Select none={t("Leave as it is")} value={value} onValueChange={(next) => onChange(next as ActiveStatus | "")}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent><SelectOptions options={ACTIVE_STATUS.options()} /></SelectContent>
      </Select>
    </Field>
  );
}
