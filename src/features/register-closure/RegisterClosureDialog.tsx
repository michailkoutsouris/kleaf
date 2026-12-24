import { useEffect, useMemo, useState, useId } from "react";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { LabelValue } from "@/components/ui/label-value";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, NotesSection, useFormFill } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import {
  ReconciliationHint,
  VarianceStatusBadge,
} from "@/components/ui/reconciliation-row";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { afterBusinessToday, businessToday, dateValueOf, formatDate, formatMoney, parseDateValue } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { useLocationPicker } from "@/features/locations/location-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { saveRegisterClosure } from "./register-closures-storage";
import {
  computeClosureWarnings,
  reconcilesBusinessWide,
  type ExpectedDaySales,
} from "@/shared/register-closure";
import { registerClosureSchema } from "./form-schemas";
import { Figure } from "@/components/ui/figure";
import { MONEY_MAX } from "@/shared/currency";
import { roundMoney } from "@/shared/rounding";
import { useSave } from "@/hooks/use-save";
import type { RpcResult } from "@/lib/rpc-api";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

/** A closure as the register page reads it. */
export type RegisterClosureRecord = RpcResult<"pageData.getRegisterClosurePageData">["closures"][number];

/** Per-date reconciliation context the host page derives from data it already
 *  holds (closures[].expected* + suggestions) — keyed by date because the
 *  user can change the date inside the dialog. */
export interface RegisterClosureReconciliationData {
  expectedByDate: Record<string, ExpectedDaySales>;
  closuresByDate: Record<
    string,
    Array<{ id: string; totalSales: number; cardSales: number }>
  >;
}

interface RegisterClosureDialogProps {
  open: boolean;
  onClose: () => void;
  closure?: RegisterClosureRecord;
  baseRegisterAmount?: number;
  reconciliation?: RegisterClosureReconciliationData;
}

// Form state is all strings: MoneyInput feeds strings, the schema's
// preprocessors turn them into numbers when the save checks them.
type FormShape = {
  date: string;
  locationId: string;
  openingCash: string;
  cashSales: string;
  cardSales: string;
  totalSales: string;
  closingCash: string;
  notes: string;
};

const emptyForm: FormShape = {
  date: "",
  locationId: "",
  openingCash: "",
  cashSales: "",
  cardSales: "",
  totalSales: "",
  closingCash: "",
  notes: "",
};

const NO_EXPECTED: ExpectedDaySales = {
  totalSales: 0,
  cashSales: 0,
  cardSales: 0,
};

const RegisterClosureDialog = ({
  open,
  onClose,
  closure,
  baseRegisterAmount,
  reconciliation,
}: RegisterClosureDialogProps) => {
  const { timeZone } = useBusiness();
  const uid = useId();
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const { saving: loading, save, conflictDialog } = useSave();
  // Optional shortcut: the day's measured income (Z total + unregistered
  // cash). Pure client math — autofills Closing Cash, nothing is stored.
  const [measuredIncomeInput, setMeasuredIncomeInput] = useState("");

  const [values, setValues] = useState<FormShape>(emptyForm);
  const form = useFormErrors<keyof FormShape>();
  const setValue = (name: keyof FormShape, value: string) => setValues((current) => ({ ...current, [name]: value }));
  const { date, locationId, openingCash, cashSales, cardSales, totalSales, closingCash, notes } = values;
  const location = useLocationPicker({ value: locationId, onChange: (id) => change("locationId", id) });
  const locationCount = location.records.length;

  const isEdit = Boolean(closure);

  useFormFill(open, [closure, baseRegisterAmount], () => {
    form.reset();
    if (closure) {
      setValues({
        date: closure.date,
        locationId: closure.locationId ?? "",
        // `!= null` (not truthiness): a stored opening float of 0 is a value.
        openingCash:
          closure.openingCash != null ? String(closure.openingCash) : "",
        cashSales: String(closure.cashSales),
        cardSales: String(closure.cardSales),
        totalSales: String(closure.totalSales),
        closingCash: String(closure.closingCash),
        notes: closure.notes ?? "",
      });
    } else {
      setValues({
        ...emptyForm,
        date: businessToday(timeZone),
        openingCash:
          baseRegisterAmount != null ? String(baseRegisterAmount) : "",
      });
    }
    setMeasuredIncomeInput("");
  });

  const hasCash = cashSales.trim() !== "";
  const hasCard = cardSales.trim() !== "";
  const hasTotal = totalSales.trim() !== "";
  const hasClosing = closingCash.trim() !== "";

  const declaredCash = Number.parseFloat(cashSales) || 0;
  const declaredCard = Number.parseFloat(cardSales) || 0;
  const declaredTotal = Number.parseFloat(totalSales) || 0;
  const declaredOpening = Number.parseFloat(openingCash) || 0;
  const declaredClosing = Number.parseFloat(closingCash) || 0;

  const closureCurrency = closure?.currency ?? businessCurrency;
  const computedTotal = useMemo(
    () => roundMoney(declaredCash + declaredCard, closureCurrency),
    [declaredCash, declaredCard, closureCurrency],
  );

  // Keep totalSales tracking cash + card while both are known. All three Z
  // fields stay editable: a direct total edit stands until cash/card change
  // again (a lasting mismatch is caught by the schema's reconcile refine).
  useEffect(() => {
    if (hasCash && hasCard) {
      setValue("totalSales", String(computedTotal));
    }
  }, [hasCash, hasCard, computedTotal]);

  // Typing the total first back-derives whichever of cash/card is missing.
  const handleTotalBlur = () => {
    if (!hasTotal) return;
    if (hasCash && !hasCard) {
      const derived = roundMoney(declaredTotal - declaredCash, closureCurrency);
      setValue("cardSales", String(derived));
    } else if (!hasCash && hasCard) {
      const derived = roundMoney(declaredTotal - declaredCard, closureCurrency);
      setValue("cashSales", String(derived));
    }
  };

  // Measured income → counted drawer cash: everything the register took in
  // except card stayed in the drawer, so closing = opening + measured − card.
  // (Worked example: opening 100, Z cash 31, card 39, measured 89 → the 19
  // of unregistered cash is included and closing autofills to 150.) The field
  // keeps its value and re-derives closing whenever it, the opening float, or
  // the card sales change; a manual closing edit stands until they do.
  const measuredIncome = Number.parseFloat(measuredIncomeInput) || 0;
  useEffect(() => {
    if (measuredIncome <= 0 || !hasCard) return;
    const derived = Math.max(0, roundMoney(declaredOpening + measuredIncome - declaredCard, closureCurrency));
    setValue("closingCash", String(derived));
  }, [measuredIncome, hasCard, declaredOpening, declaredCard, closureCurrency]);

  // Live reconciliation: the same rules as the server's post-save warnings.
  const expectedDay = reconciliation?.expectedByDate[date] ?? NO_EXPECTED;
  const otherClosuresOnDate = useMemo(
    () =>
      (reconciliation?.closuresByDate[date] ?? []).filter(
        (row) => row.id !== closure?.id,
      ),
    [reconciliation, date, closure?.id],
  );

  // Drawer arithmetic is per-register: expected = opening float + declared
  // cash sales. (The saved warning additionally checks against business-wide
  // expected cash on single-closure days — computeClosureWarnings covers it.)
  const expectedDrawer = roundMoney(declaredOpening + declaredCash, closureCurrency);
  const drawerVariance = hasClosing ? roundMoney(declaredClosing - expectedDrawer, closureCurrency) : null;
  const toBank = roundMoney(declaredClosing - declaredOpening, closureCurrency);

  const liveWarnings = useMemo(() => {
    if (!hasCash || !hasCard || !hasClosing) return [];
    return computeClosureWarnings(
      {
        openingCash: declaredOpening,
        cashSales: declaredCash,
        cardSales: declaredCard,
        totalSales: declaredTotal,
        closingCash: declaredClosing,
      },
      expectedDay,
      otherClosuresOnDate,
      locationCount,
      closureCurrency,
    );
  }, [
    locationCount,
    closureCurrency,
    hasCash,
    hasCard,
    hasClosing,
    declaredOpening,
    declaredCash,
    declaredCard,
    declaredTotal,
    declaredClosing,
    expectedDay,
    otherClosuresOnDate,
  ]);

  const submit = async () => {
    // The picker only shows the default location; the form must send it.
    const filled = { ...values, locationId: locationId || location.defaultId || "" };
    if (filled.locationId !== locationId) setValues(filled);
    const data = form.check(registerClosureSchema, filled);
    if (!data) return;
    await save(
      async (atVersion) => {
        await saveRegisterClosure({
          id: closure?.id,
          version: atVersion ?? closure?.version,
          date: data.date,
          openingCash: data.openingCash,
          cashSales: data.cashSales,
          cardSales: data.cardSales,
          totalSales: data.totalSales,
          closingCash: data.closingCash,
          notes: data.notes,
          locationId: data.locationId,
        });
        recordSavedToast("register_closure", { isNew: !closure, name: formatDate(parseDateValue(dateValueOf(data.date))) });
      },
      {
        silent: true,
        errorTitle: t("Couldn't save"),
        onSaved: onClose,
        onReload: onClose,
      },
    );
  };

  /** A field's value changed: the reason it was refused for no longer stands. */
  const change = (name: keyof FormShape, value: string) => {
    setValue(name, value);
    form.clear(name);
    // The total and the note are checked against the amounts, so they are asked again too.
    if (name !== "notes" && name !== "locationId" && name !== "date") {
      form.clear("totalSales");
      form.clear("notes");
    }
  };
  const reasonFor = (name: keyof FormShape) => form.errors[name];
  /** A control's error wiring: the red edge and the reason's id. */
  const invalid = (name: keyof FormShape) => ({
    "aria-invalid": reasonFor(name) ? (true as const) : undefined,
    "aria-describedby": reasonFor(name) ? `${uid}-register-closure-${name}-error` : undefined,
  });
  const reason = (name: keyof FormShape) =>
    reasonFor(name) ? <FieldError id={`${uid}-register-closure-${name}-error`}>{reasonFor(name)}</FieldError> : null;

  // The day's expected sales are the whole business's: shown only once this
  // closure completes the day (always, with one location).
  const showExpectedSales = reconcilesBusinessWide(locationCount, otherClosuresOnDate.length + 1);

  const sidecarActions: SidecarAction[] = [
    location.quickAdd,
  ];

  return (
    <>
    <FormDialogShell showsMoney fields={form.fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      title={dialogWording("register_closure", !isEdit).title}
      // Narrow enough that its Add location button still fits beside it in a 1024px window.
      size="3xl"
    >
      <div>
        <FieldSection title={t("Day")}>
          <FieldRow>
            <DatePickerField
              label={t("Date")}
              value={date}
              onChange={(next) => change("date", next ?? "")}
              required
              disabledDates={afterBusinessToday(timeZone)}
            />

            <EntityPicker
              {...location.picker}
              id={`${uid}-register-closure-location`}
              name="locationId"
              label={t("Location")}
              required
              error={reasonFor("locationId")}
            />
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Takings")}>
          <FieldRow>
            <Field name="cashSales">
              <FieldLabel htmlFor={`${uid}-register-closure-cash-sales`} required>
                {t("Cash takings")}
              </FieldLabel>
              <MoneyInput
                id={`${uid}-register-closure-cash-sales`}
                currencyCode={closureCurrency}
                // Below zero on a day that paid back more than it took in.
                min={-MONEY_MAX}
                placeholder={t("Cash received in the day")}
                value={cashSales}
                onChange={(e) => change("cashSales", e.target.value)}
                aria-required="true"
                {...invalid("cashSales")}
              />
              {reason("cashSales")}
              {showExpectedSales ? (
                <ReconciliationHint
                  expected={expectedDay.cashSales}
                  variance={
                    hasCash ? roundMoney(declaredCash - expectedDay.cashSales, closureCurrency) : null
                  }
                  currencyCode={closureCurrency}
                />
              ) : null}
            </Field>

            <Field name="cardSales">
              <FieldLabel htmlFor={`${uid}-register-closure-card-sales`} required>
                {t("Card takings")}
              </FieldLabel>
              <MoneyInput
                id={`${uid}-register-closure-card-sales`}
                currencyCode={closureCurrency}
                min={-MONEY_MAX}
                placeholder={t("Card payments received in the day")}
                value={cardSales}
                onChange={(e) => change("cardSales", e.target.value)}
                aria-required="true"
                {...invalid("cardSales")}
              />
              {reason("cardSales")}
              {showExpectedSales ? (
                <ReconciliationHint
                  expected={expectedDay.cardSales}
                  variance={
                    hasCard ? roundMoney(declaredCard - expectedDay.cardSales, closureCurrency) : null
                  }
                  currencyCode={closureCurrency}
                />
              ) : null}
            </Field>

            <Field name="totalSales">
              <FieldLabel htmlFor={`${uid}-register-closure-total-sales`}>
                {t("Total takings")}
              </FieldLabel>
              <MoneyInput
                id={`${uid}-register-closure-total-sales`}
                currencyCode={closureCurrency}
                min={-MONEY_MAX}
                placeholder={t("Enter total to auto-fill the other")}
                value={totalSales}
                onChange={(e) => change("totalSales", e.target.value)}
                onBlur={handleTotalBlur}
                {...invalid("totalSales")}
              />
              {reason("totalSales")}
              {showExpectedSales ? (
                <ReconciliationHint
                  expected={expectedDay.totalSales}
                  variance={
                    hasTotal ? roundMoney(declaredTotal - expectedDay.totalSales, closureCurrency) : null
                  }
                  currencyCode={closureCurrency}
                />
              ) : null}
            </Field>
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Register")}>
          <FieldRow>
            <Field name="openingCash">
              <FieldLabel htmlFor={`${uid}-register-closure-opening-cash`}>
                {t("Opening cash")}
              </FieldLabel>
              <MoneyInput
                id={`${uid}-register-closure-opening-cash`}
                currencyCode={closureCurrency}
                placeholder={t("Opening cash at start of day")}
                value={openingCash}
                onChange={(e) => change("openingCash", e.target.value)}
                {...invalid("openingCash")}
              />
              {reason("openingCash")}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-register-closure-measured-income`}>
                {t("Measured daily income")}
              </FieldLabel>
              <MoneyInput
                id={`${uid}-register-closure-measured-income`}
                currencyCode={closureCurrency}
                placeholder={t("Z total + unregistered cash")}
                value={measuredIncomeInput}
                onChange={(e) => setMeasuredIncomeInput(e.target.value)}
              />
            </Field>
          </FieldRow>

          <Field name="closingCash">
            <FieldLabel htmlFor={`${uid}-register-closure-closing-cash`} required>
              {t("Closing cash")}
            </FieldLabel>
            <MoneyInput
              id={`${uid}-register-closure-closing-cash`}
              currencyCode={closureCurrency}
              placeholder={t("Counted cash in register at end of day")}
              value={closingCash}
              onChange={(e) => change("closingCash", e.target.value)}
              aria-required="true"
              {...invalid("closingCash")}
            />
            {reason("closingCash")}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ReconciliationHint
                expected={expectedDrawer}
                variance={drawerVariance}
                currencyCode={closureCurrency}
              />
              {hasClosing ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">
                    <LabelValue label={t("To bank")}>
                      <Figure>{formatMoney(toBank, closureCurrency)}</Figure>
                    </LabelValue>
                  </span>
                  <VarianceStatusBadge variance={drawerVariance ?? 0} currencyCode={closureCurrency} />
                </div>
              ) : null}
            </div>
          </Field>
        </FieldSection>

        <NotesSection
          name="notes"
          placeholder={t("Optional notes about this closure")}
          value={notes}
          onChange={(value) => change("notes", value)}
          {...invalid("notes")}
          error={reason("notes")}
        >
          {liveWarnings.length > 0 ? (
            <Alert tone="warning" role="note">
              <AlertDescription>
                {t("Saving will record {{count}} reconciliation warnings", { count: liveWarnings.length })}
              </AlertDescription>
            </Alert>
          ) : null}
        </NotesSection>

        <FormDialogFooter cancel="Cancel" busy={loading}>
          <SaveButton isNew={!isEdit} onClick={() => void submit()} loading={loading} disabled={!date}>
            {dialogWording("register_closure", !isEdit).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default RegisterClosureDialog;
