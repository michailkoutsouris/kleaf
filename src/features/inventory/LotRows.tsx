import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Field, FieldHint, FieldLabel } from "@/components/ui/field";
import { Input, NumberInput } from "@/components/ui/input";
import { PlusIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { Textarea } from "@/components/ui/textarea";
import { keyedLineRow, type LineRow } from "@/hooks/use-line-rows";
import { t } from "@/lib/i18n";
import { TRACKING_CODE_MAX } from "@/shared/field-limits";

/** A lot as typed: the quantity stays text until the save reads it, with a stable key per row. */
export type LotDraft = LineRow<{ lotNumber: string; quantity: string; expiryDate?: string }>;

/** The lots a save sends: named ones with a quantity above zero. */
export function lotsFromRows(rows: LotDraft[]): Array<{ lotNumber: string; quantity: number; expiryDate?: string }> {
  return rows
    .filter((row) => row.lotNumber.trim() && Number(row.quantity) > 0)
    .map((row) => ({ lotNumber: row.lotNumber.trim(), quantity: Number(row.quantity), ...(row.expiryDate ? { expiryDate: row.expiryDate } : {}) }));
}

/**
 * THE lot entry of a stock movement: a row per lot (number, quantity and,
 * with `expiry`, its expiry date for lots coming in), added and removed.
 */
export function LotRows({
  id,
  rows,
  onChange,
  newQuantity = "",
  expiry = false,
  required = false,
  hint,
}: {
  id: string;
  rows: LotDraft[];
  onChange: (rows: LotDraft[]) => void;
  /** The quantity a new row starts with (the line's own). */
  newQuantity?: string;
  expiry?: boolean;
  required?: boolean;
  hint?: ReactNode;
}) {
  const set = (index: number, patch: Partial<LotDraft>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return (
    <div className="space-y-2" role="group" aria-labelledby={`${id}-label`}>
      <FieldLabel id={`${id}-label`} required={required}>
        {t("Lot allocations")}
      </FieldLabel>
      {rows.map((row, index) => (
        <div key={row.key} className={expiry ? "grid grid-cols-[1fr_5.5rem_10rem_auto] items-center gap-2" : "grid grid-cols-[1fr_5.5rem_auto] items-center gap-2"}>
          <Input
            id={`${id}-number-${row.key}`}
            value={row.lotNumber}
            onChange={(e) => set(index, { lotNumber: e.target.value })}
            onKeyDown={(e) => {
              // A scanner ends the lot's code with Enter, which would save the whole movement half filled in.
              if (e.key === "Enter") e.preventDefault();
            }}
            placeholder={t("Lot number")}
            aria-label={t("Lot number")}
            maxLength={TRACKING_CODE_MAX}
          />
          <NumberInput
            id={`${id}-qty-${row.key}`}
            min={0}
            step="any"
            value={row.quantity}
            onChange={(e) => set(index, { quantity: e.target.value })}
            placeholder={t("Qty")}
            aria-label={t("Quantity")}
          />
          {expiry ? (
            <DatePickerField
              id={`${id}-expiry-${row.key}`}
              value={row.expiryDate ?? ""}
              onChange={(expiryDate) => set(index, { expiryDate })}
              aria-label={t("Expiry date")}
              placeholder={t("Expiry date")}
              displayFormat={{ dateStyle: "medium" }}
              clearable
            />
          ) : null}
          <IconActionButton type="button" tone="danger" onClick={() => onChange(rows.filter((_, i) => i !== index))} aria-label={t("Remove line")}>
            <TrashIcon />
          </IconActionButton>
        </div>
      ))}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, keyedLineRow({ lotNumber: "", quantity: newQuantity })])}>
          <PlusIcon />
          {t("Add lot")}
        </Button>
      </div>
      {hint ? <FieldHint>{hint}</FieldHint> : null}
    </div>
  );
}

/**
 * THE serial entry of a stock movement, beside LotRows: one serial per line
 * (parseSerials also takes commas, for a pasted list).
 */
export function SerialsField({
  id,
  value,
  onChange,
  required = false,
  hint,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  hint?: ReactNode;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id} required={required}>
        {t("Serial numbers")}
      </FieldLabel>
      <Textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("One serial per line, matching the quantity")}
        rows={3}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      {hint ? <FieldHint id={`${id}-hint`}>{hint}</FieldHint> : null}
    </Field>
  );
}
