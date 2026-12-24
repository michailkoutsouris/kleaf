import { useId, useState, type FormEvent } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Button } from "@/components/ui/button";
import { DataTableRowActions } from "@/components/ui/data-table-actions";
import { DataTableAmountText, DataTableDateText, DataTablePlaceholder, DataTableSecondaryText } from "@/components/ui/data-table-content";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Field, FieldError, FieldHint, FieldLabel, FieldRow, FieldSection, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { Input, NumberInput } from "@/components/ui/input";
import { LineItemList, LineItemRow, LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { CheckboxRow } from "@/components/ui/list";
import { ArrowCounterClockwiseIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyLine, ErrorState } from "@/components/ui/state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBusiness } from "@/context/BusinessContext";
import { createCreditNote } from "@/features/invoicing/invoices-storage";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useSave } from "@/hooks/use-save";
import { errorToast } from "@/lib/errors";
import { afterBusinessToday, businessToday, formatDate, formatMoney, formatNumber } from "@/lib/formats";
import { t, useLanguage } from "@/lib/i18n";
import { PAYMENT_METHOD } from "@/lib/payment-vocabularies";
import { recordSavedToast } from "@/lib/record-toasts";
import { RECORD_WORDING } from "@/lib/record-wording";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { maxLengths } from "@/lib/validation";
import { documentWording, lineName } from "@/shared/document-wording";
import { QUANTITY_INPUT, roundMoney, roundQuantity } from "@/shared/rounding";
import { refundFor, returnedFigures } from "@/shared/sale-returns";
import type { PaymentMethod } from "@/shared/vocabularies";
import { returnSchema } from "./form-schemas";
import { chosenUnits, isChosen, NO_UNITS, ReturnUnits, unitChoices, type UnitEntry } from "./ReturnUnits";
import { deleteReturn, recordReturn, type CustomerSaleRecord, type ReturnOptions, type SaleReturn } from "./sales-storage";

const MAX = maxLengths(returnSchema);

type ReturnableLine = ReturnOptions["lines"][number];

/** What is entered for one line: how many came back, which units, and whether they can be sold again. */
type Entry = { quantity: string; damaged: boolean; units: Record<string, UnitEntry> };
const NOTHING: Entry = { quantity: "", damaged: false, units: {} };

const backAlready = (line: ReturnableLine) => roundQuantity(line.returned.reduce((sum, part) => sum + part.quantity, 0));
const leftOf = (line: ReturnableLine) => roundQuantity(line.quantity - backAlready(line));

interface ReturnsDialogProps {
  open: boolean;
  onClose: () => void;
  sale: CustomerSaleRecord;
}

/** What a customer brought back of a sale: what is recorded, and the form for the next return. */
export function ReturnsDialog({ open, onClose, sale }: ReturnsDialogProps) {
  const uid = useId();
  const language = useLanguage();
  const { timeZone, currencyCode } = useBusiness();
  const currency = sale.currency ?? currencyCode;
  const money = (value: number) => formatMoney(value, currency);
  const form = useFormErrors<"date" | "lines">();
  const { errors } = form;
  const { saving, save, conflictDialog } = useSave();
  const optionsRead = useRpcQuery(api.customerSales.getReturnOptions, { id: sale.id }, { enabled: open });
  const options = optionsRead.data;
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [date, setDate] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [notes, setNotes] = useState("");
  const [credits, setCredits] = useState(true);

  const start = () => {
    setEntries({});
    setDate(businessToday(timeZone));
    setMethod(sale.paymentMethod);
    setNotes("");
    setCredits(true);
    form.reset();
  };
  useFormFill(open, [sale.id], start);

  const nameOf = (line: { name: string | null }) => lineName([line.name], documentWording(language), sale.sourceType);
  const entryOf = (id: string) => entries[id] ?? NOTHING;
  const enter = (id: string, change: Partial<Entry>) => {
    setEntries((current) => ({ ...current, [id]: { ...(current[id] ?? NOTHING), ...change } }));
    form.clear("lines");
  };

  const lines = options?.lines ?? [];
  const returnable = lines.filter((line) => leftOf(line) > 0);
  const coming = returnable.flatMap((line) => {
    const entry = entryOf(line.id);
    const quantity = roundQuantity(Number(entry.quantity) || 0);
    return quantity > 0 ? [{ line, entry, quantity }] : [];
  });
  /** What this return takes of a stock item on its other lines. */
  const elsewhere = (lineId: string) => (itemId: string) =>
    coming.flatMap(({ line, entry }) => (line.id === lineId ? [] : line.stock.filter((stock) => stock.itemId === itemId && entry.units[itemId]).map((stock) => chosenUnits({ stock }, entry.units[itemId]!))));
  const choicesOf = (line: ReturnableLine, quantity: number) => unitChoices(line, quantity, elsewhere(line.id));
  const amount = roundMoney(coming.reduce((sum, { line, quantity }) => sum + returnedFigures(line, line.returned, Math.min(quantity, leftOf(line)), currency).lineTotal, 0), currency);
  const refund = refundFor(sale, amount, currency);
  const invoice = options?.document ?? null;

  /** What stands in the way of recording it, where the schema cannot say. */
  const problem = () => {
    const over = coming.find(({ line, quantity }) => quantity > leftOf(line));
    if (over) return t('Of "{{item}}", at most {{quantity}} can still come back', { quantity: formatNumber(leftOf(over.line)), item: nameOf(over.line) });
    // A quantity that comes to nothing (below zero, or below the smallest there is) is a slip, not "none of it".
    if (returnable.some((line) => { const typed = Number(entryOf(line.id).quantity); return typed !== 0 && roundQuantity(typed) <= 0; })) return t("Quantity must be greater than zero");
    const unpicked = coming.find(({ line, entry, quantity }) => choicesOf(line, quantity).some((choice) => !isChosen(choice, entry.units[choice.stock.itemId] ?? NO_UNITS)));
    return unpicked ? t("Choose which units of {{item}} came back", { item: nameOf(unpicked.line) }) : undefined;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const data = form.check(
      returnSchema,
      {
        date,
        refundMethod: refund > 0 ? method : undefined,
        notes: notes.trim() || undefined,
        lines: coming.map(({ line, entry, quantity }) => {
          const items = choicesOf(line, quantity).map((choice) => chosenUnits(choice, entry.units[choice.stock.itemId] ?? NO_UNITS));
          return { id: line.id, quantity, ...(entry.damaged ? { damaged: true } : {}), ...(items.length ? { items } : {}) };
        }),
      },
      { also: { lines: problem() }, name: (path) => path.replace(/^lines\..*/, "lines") },
    );
    if (!data) return;
    await save(
      async (atVersion) => {
        const { returnId } = await recordReturn({ id: sale.id, version: atVersion ?? sale.version }, data);
        recordSavedToast("sale_return", { isNew: true, name: money(amount) });
        start();
        if (invoice && credits) await issueCreditNote(invoice.id, returnId);
      },
      { silent: true, onReload: onClose },
    );
  };

  /** Issued on its own, so that a return stands when its document cannot be issued (a business profile left unfinished). */
  const issueCreditNote = async (documentId: string, returnId: string) => {
    try {
      const { documentNumber } = await createCreditNote(documentId, { returnId });
      recordSavedToast("invoice", { isNew: true, name: documentNumber });
    } catch (error) {
      errorToast(t("The return is recorded, but its credit note was not issued"), error);
    }
  };

  const removal = useRowDelete(null, (one: SaleReturn) => deleteReturn(sale, one.id), {
    kind: "sale_return",
    rowId: (one) => one.id,
    name: (one) => `${formatDate(one.date)}, ${money(one.amount)}`,
  });

  return (
    <>
      <FormDialogShell showsMoney fields={form.fields} open={open} onClose={onClose} title={t("Returns")} description={sale.customerName || sale.id} size="2xl">
        {optionsRead.isError && !options ? (
          <ErrorState onRetry={() => void optionsRead.refetch()} />
        ) : !options ? (
          <LinesSkeleton count={2} />
        ) : (
          <div>
            {sale.returns.length > 0 ? (
              <FieldSection title={t("Recorded")} stacked>
                <ReturnList
                  sale={sale}
                  nameOf={(id) => nameOf(lines.find((line) => line.id === id) ?? { name: null })}
                  money={money}
                  onCredit={invoice ? (one) => void issueCreditNote(invoice.id, one.id) : undefined}
                  onDelete={removal.ask}
                />
              </FieldSection>
            ) : null}

            <FieldSection title={t("What came back")} stacked>
              {returnable.length === 0 ? (
                <EmptyLine>{t("All of this sale came back.")}</EmptyLine>
              ) : (
                <Field name="lines" className="gap-4">
                  <LineItemList>
                    {returnable.map((line) => {
                      const entry = entryOf(line.id);
                      const quantity = Number(entry.quantity) || 0;
                      const field = `${uid}-return-${line.id}`;
                      return (
                        <LineItemRow key={line.id}>
                          <div className="flex items-center justify-between gap-3">
                            <label htmlFor={field} className="min-w-0">
                              <span className="block truncate text-control font-medium">{nameOf(line)}</span>
                              <FieldHint>{t("Can come back: {{left}} of {{sold}}", { left: formatNumber(leftOf(line)), sold: formatNumber(line.quantity) })}</FieldHint>
                            </label>
                            <NumberInput
                              id={field}
                              className="w-24"
                              {...QUANTITY_INPUT}
                              min={0}
                              max={leftOf(line)}
                              value={entry.quantity}
                              placeholder="0"
                              onChange={(event) => enter(line.id, { quantity: event.target.value })}
                              aria-invalid={errors.lines ? true : undefined}
                              aria-describedby={errors.lines ? `${uid}-return-lines-error` : undefined}
                            />
                          </div>
                          {choicesOf(line, roundQuantity(quantity)).map((choice) => (
                            <ReturnUnits
                              key={choice.stock.itemId}
                              id={`${uid}-return-${line.id}-${choice.stock.itemId}`}
                              choice={choice}
                              entry={entry.units[choice.stock.itemId] ?? NO_UNITS}
                              onChange={(units) => enter(line.id, { units: { ...entry.units, [choice.stock.itemId]: units } })}
                            />
                          ))}
                          {quantity > 0 && line.stock.length > 0 ? (
                            <CheckboxRow checked={entry.damaged} onCheckedChange={(damaged) => enter(line.id, { damaged })}>
                              {t("Damaged: do not put it back in stock")}
                              <span className="sr-only"> {nameOf(line)}</span>
                            </CheckboxRow>
                          ) : null}
                        </LineItemRow>
                      );
                    })}
                  </LineItemList>
                  {errors.lines ? <FieldError id={`${uid}-return-lines-error`}>{errors.lines}</FieldError> : null}
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEntries((current) => Object.fromEntries(returnable.map((line) => [line.id, { ...(current[line.id] ?? NOTHING), quantity: String(leftOf(line)) }])));
                        form.clear("lines");
                      }}
                    >
                      <ArrowCounterClockwiseIcon />
                      {t("Everything came back")}
                    </Button>
                    <LineItemTotals>
                      <LineItemTotalRow label={t("Returned goods")} value={money(amount)} />
                      {amount > refund ? <LineItemTotalRow label={t("Lowers what is owed")} value={money(roundMoney(amount - refund, currency))} /> : null}
                      <LineItemTotalRow total label={t("To pay back")} value={money(refund)} />
                    </LineItemTotals>
                  </div>
                </Field>
              )}
            </FieldSection>

            {returnable.length > 0 ? (
              <FieldSection title={t("Return")} stacked>
                <FieldRow>
                  <DatePickerField
                    name="date"
                    label={t("Date")}
                    required
                    error={errors.date}
                    value={date}
                    onChange={(value) => {
                      setDate(value);
                      form.clear("date");
                    }}
                    disabledDates={(day) => day < new Date(`${sale.date}T00:00:00`) || afterBusinessToday(timeZone)(day)}
                  />
                  {refund > 0 ? (
                    <Field>
                      <FieldLabel htmlFor={`${uid}-return-method`}>{t("Paid back by")}</FieldLabel>
                      <Select value={method} onValueChange={(value) => setMethod(value as PaymentMethod)}>
                        <SelectTrigger id={`${uid}-return-method`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectOptions options={PAYMENT_METHOD.options()} />
                        </SelectContent>
                      </Select>
                    </Field>
                  ) : null}
                </FieldRow>
                <Field>
                  <FieldLabel htmlFor={`${uid}-return-notes`}>{t("Notes")}</FieldLabel>
                  <Input id={`${uid}-return-notes`} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={MAX.notes} placeholder={t("e.g. wrong size")} />
                </Field>
                {invoice ? (
                  <CheckboxRow checked={credits} onCheckedChange={setCredits}>
                    {t("Issue a credit note for {{document}}", { document: invoice.number ?? invoice.id })}
                  </CheckboxRow>
                ) : null}
              </FieldSection>
            ) : null}

            <FormDialogFooter cancel="Close" onCancel={onClose} busy={saving}>
              {returnable.length > 0 ? (
                <SaveButton isNew onClick={submit} loading={saving}>
                  {t(RECORD_WORDING.sale_return.add)}
                </SaveButton>
              ) : null}
            </FormDialogFooter>
          </div>
        )}
        <DeleteConfirmDialog
          title={t(RECORD_WORDING.sale_return.delete)}
          description={t("The goods leave stock again, and what was paid back counts as paid.")}
          {...removal.dialogProps}
        />
      </FormDialogShell>
      {conflictDialog}
    </>
  );
}

interface ReturnListProps {
  sale: CustomerSaleRecord;
  /** A sale line's name, by its id. */
  nameOf: (lineId: string) => string;
  money: (value: number) => string;
  /** Issues the credit note a return is still without; none when the sale has no document to credit. */
  onCredit?: (one: SaleReturn) => void;
  onDelete: (one: SaleReturn) => void;
}

/** The returns of a sale, by date: what came back, what it was worth, what was paid back. */
function ReturnList({ sale, nameOf, money, onCredit, onDelete }: ReturnListProps) {
  return (
    <div className="kleaf-inset-list overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("Date")}</TableHead>
            <TableHead>{t("Items")}</TableHead>
            <TableHead align="right">{t("Amount")}</TableHead>
            <TableHead align="right">{t("Paid back")}</TableHead>
            <TableHead>
              <span className="sr-only">{t("Actions")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sale.returns.map((one) => (
            <TableRow key={one.id}>
              <TableCell>
                <DataTableDateText>{formatDate(one.date)}</DataTableDateText>
              </TableCell>
              <TableCell>
                {one.items.map((item) => `${formatNumber(item.quantity)} × ${nameOf(item.saleItemId)}${item.damaged ? ` (${t("Damaged")})` : ""}`).join(", ")}
                {one.creditNote || one.notes ? <DataTableSecondaryText>{[one.creditNote?.number, one.notes].filter(Boolean).join(" · ")}</DataTableSecondaryText> : null}
              </TableCell>
              <TableCell align="right">
                <DataTableAmountText>{money(one.amount)}</DataTableAmountText>
              </TableCell>
              <TableCell align="right">
                {one.refundAmount > 0 ? (
                  <>
                    <DataTableAmountText>{money(one.refundAmount)}</DataTableAmountText>
                    {one.refundMethod ? <DataTableSecondaryText>{PAYMENT_METHOD.label(one.refundMethod)}</DataTableSecondaryText> : null}
                  </>
                ) : (
                  <DataTablePlaceholder />
                )}
              </TableCell>
              <TableCell align="right">
                <DataTableRowActions>
                  {onCredit && !one.creditNote ? (
                    <IconActionButton type="button" aria-label={t("Issue credit note")} onClick={() => onCredit(one)}>
                      <ArrowCounterClockwiseIcon />
                    </IconActionButton>
                  ) : null}
                  <IconActionButton type="button" tone="danger" aria-label={t(RECORD_WORDING.sale_return.delete)} onClick={() => onDelete(one)}>
                    <TrashIcon />
                  </IconActionButton>
                </DataTableRowActions>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
