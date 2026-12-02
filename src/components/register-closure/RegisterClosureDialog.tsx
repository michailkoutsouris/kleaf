import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import {
  ReconciliationHint,
  VarianceStatusBadge,
} from "@/components/ui/reconciliation-row";
import { Textarea } from "@/components/ui/textarea";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { businessToday, formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { LocationDialog } from "@/components/locations/LocationDialog";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { AlertTriangle, X, Save, Plus } from "@/components/ui/phosphor-icons";
import { saveRegisterClosure } from "@/lib/storage";
import {
  computeClosureWarnings,
  type ExpectedDaySales,
} from "@/lib/register-closure-reconciliation";
import {
  getFirstErrorMessage,
  registerClosureSchema,
  type RegisterClosureInput,
} from "@/lib/validation";

export interface RegisterClosureRecord {
  id: string;
  date: string;
  openingCash: number;
  cashSales: number;
  cardSales: number;
  totalSales: number;
  closingCash: number;
  notes?: string;
  locationId?: string | null;
  expectedTotalSales: number;
  expectedCashSales: number;
  expectedCardSales: number;
  warnings: Array<{
    type:
      | "sales_total_mismatch"
      | "card_sales_mismatch"
      | "cash_total_mismatch";
    declared: number;
    expected: number;
    variance: number;
  }>;
  createdAt: number;
  updatedAt?: number;
}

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
  /** Recorded sales carry no location, so "expected" is org-wide per day.
   *  In a multi-location org that comparison is misleading beside one
   *  register's declaration — the host page sets this to hide it (drawer
   *  arithmetic stays, it is per-register). */
  isMultiLocation?: boolean;
}

// Form state is all strings: MoneyInput feeds strings, schema preprocessors
// coerce to numbers during zodResolver validation.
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

const r2 = (n: number) => Math.round(n * 100) / 100;

const RegisterClosureDialog = ({
  open,
  onClose,
  closure,
  baseRegisterAmount,
  reconciliation,
  isMultiLocation = false,
}: RegisterClosureDialogProps) => {
  const { toast } = useToast();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const [loading, setLoading] = useState(false);
  // Optional shortcut: the day's measured income (Z total + unregistered
  // cash). Pure client math — autofills Closing Cash, nothing is stored.
  const [measuredIncomeInput, setMeasuredIncomeInput] = useState("");

  const form = useForm<FormShape, unknown, RegisterClosureInput>({
    // @hookform/resolvers v3 types the resolver as returning the input shape;
    // at runtime zod returns the parsed output (string -> number). Narrow cast
    // until the resolvers package models transformed values (v5+).
    resolver: zodResolver(registerClosureSchema) as unknown as Resolver<
      FormShape,
      unknown,
      RegisterClosureInput
    >,
    defaultValues: emptyForm,
    mode: "onSubmit",
  });
  const { watch, setValue, handleSubmit, reset, formState, clearErrors } = form;
  const formRef = useRef<HTMLDivElement>(null);

  const date = watch("date");
  const locationId = watch("locationId");
  const openingCash = watch("openingCash");
  const cashSales = watch("cashSales");
  const cardSales = watch("cardSales");
  const totalSales = watch("totalSales");
  const closingCash = watch("closingCash");
  const notes = watch("notes");

  const isEdit = Boolean(closure);

  useEffect(() => {
    if (!open) return;
    if (closure) {
      reset({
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
      reset({
        ...emptyForm,
        date: businessToday(),
        openingCash:
          baseRegisterAmount != null ? String(baseRegisterAmount) : "",
      });
    }
    setMeasuredIncomeInput("");
  }, [open, closure, baseRegisterAmount, reset]);

  const hasCash = cashSales.trim() !== "";
  const hasCard = cardSales.trim() !== "";
  const hasTotal = totalSales.trim() !== "";
  const hasClosing = closingCash.trim() !== "";

  const declaredCash = Number.parseFloat(cashSales) || 0;
  const declaredCard = Number.parseFloat(cardSales) || 0;
  const declaredTotal = Number.parseFloat(totalSales) || 0;
  const declaredOpening = Number.parseFloat(openingCash) || 0;
  const declaredClosing = Number.parseFloat(closingCash) || 0;

  const computedTotal = useMemo(
    () => r2(declaredCash + declaredCard),
    [declaredCash, declaredCard],
  );

  // Keep totalSales tracking cash + card while both are known. All three Z
  // fields stay editable: a direct total edit stands until cash/card change
  // again (a lasting mismatch is caught by the schema's reconcile refine).
  useEffect(() => {
    if (hasCash && hasCard) {
      setValue("totalSales", String(computedTotal), { shouldValidate: false });
    }
  }, [hasCash, hasCard, computedTotal, setValue]);

  // Typing the total first back-derives whichever of cash/card is missing.
  const handleTotalBlur = () => {
    if (declaredTotal <= 0) return;
    if (hasCash && !hasCard) {
      const derived = Math.max(0, r2(declaredTotal - declaredCash));
      setValue("cardSales", String(derived), { shouldValidate: false });
    } else if (!hasCash && hasCard) {
      const derived = Math.max(0, r2(declaredTotal - declaredCard));
      setValue("cashSales", String(derived), { shouldValidate: false });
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
    const derived = Math.max(0, r2(declaredOpening + measuredIncome - declaredCard));
    setValue("closingCash", String(derived), { shouldValidate: false });
  }, [measuredIncome, hasCard, declaredOpening, declaredCard, setValue]);

  // ── Live reconciliation (mirrors the server's post-save warnings) ──
  const expectedDay = reconciliation?.expectedByDate[date] ?? NO_EXPECTED;
  const otherClosuresOnDate = useMemo(
    () =>
      (reconciliation?.closuresByDate[date] ?? []).filter(
        (row) => row.id !== closure?.id,
      ),
    [reconciliation, date, closure?.id],
  );

  // Drawer arithmetic is per-register: expected = opening float + declared
  // cash sales. (The saved warning additionally checks against org-wide
  // expected cash on single-closure days — computeClosureWarnings covers it.)
  const expectedDrawer = r2(declaredOpening + declaredCash);
  const drawerVariance = hasClosing ? r2(declaredClosing - expectedDrawer) : null;
  const toBank = r2(declaredClosing - declaredOpening);

  const liveWarnings = useMemo(() => {
    if (isMultiLocation) return [];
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
    );
  }, [
    isMultiLocation,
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

  const disableFutureDates = (d: Date) => {
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    return d > today;
  };

  const onSubmit = async (data: RegisterClosureInput) => {
    setLoading(true);
    try {
      await saveRegisterClosure({
        id: closure?.id,
        date: data.date,
        openingCash: data.openingCash,
        cashSales: data.cashSales,
        cardSales: data.cardSales,
        totalSales: data.totalSales,
        closingCash: data.closingCash,
        notes: data.notes,
        locationId: data.locationId,
      });

      toast({
        title: t("Register closure saved"),
        description: t("Register closure saved successfully."),
        actions: [toastLinks.registerClosures()],
      });

      onClose();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : t("Failed to save register closure.");
      toast({
        title: t("Couldn't save"),
        // Known server messages (e.g. the per-location duplicate 409) have
        // Greek entries; t() falls back to the raw text for unknown ones.
        description: t(message),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  // Where each field's control is, in the order the form shows them: the
  // first one a refused save names takes the focus.
  const FIELD_IDS: Array<[keyof FormShape, string]> = [
    ["locationId", "register-closure-location"],
    ["cashSales", "register-closure-cash-sales"],
    ["cardSales", "register-closure-card-sales"],
    ["totalSales", "register-closure-total-sales"],
    ["openingCash", "register-closure-opening-cash"],
    ["closingCash", "register-closure-closing-cash"],
    ["notes", "register-closure-notes"],
  ];

  const onInvalid = (errors: Partial<Record<keyof FormShape, unknown>>) => {
    const first = FIELD_IDS.find(([name]) => errors[name]);
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`#${first[1]}`)?.focus();
      return;
    }
    // Nothing on screen can show it (the date is always set): say it once.
    toast({
      title: t("Validation error"),
      description: getFirstErrorMessage(errors) ?? t("Validation failed"),
      variant: "destructive",
    });
  };

  /** A field's value changed: the reason it was refused for no longer stands. */
  const change = (name: keyof FormShape, value: string) => {
    setValue(name, value, { shouldValidate: false });
    // The total and the note are checked against the amounts, so they are asked again too.
    clearErrors(name === "notes" || name === "locationId" || name === "date" ? name : [name, "totalSales", "notes"]);
  };
  const reasonFor = (name: keyof FormShape) => {
    const message = formState.errors[name]?.message;
    return typeof message === "string" && message ? t(message) : undefined;
  };
  /** A control's error wiring: the red edge and the reason's id. */
  const invalid = (name: keyof FormShape) => ({
    "aria-invalid": reasonFor(name) ? (true as const) : undefined,
    "aria-describedby": reasonFor(name) ? `register-closure-${name}-error` : undefined,
  });
  const reason = (name: keyof FormShape) =>
    reasonFor(name) ? <FieldError id={`register-closure-${name}-error`}>{reasonFor(name)}</FieldError> : null;

  const formatAmount = (value: number) =>
    formatNumber(value, {
      style: "currency",
      currency: organizationCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const showExpectedSales = !isMultiLocation;

  const sidecarActions: SidecarAction[] = [
    {
      id: "location",
      label: t("New location"),
      icon: OPERATION_MODULE_ICONS.locations,
      render: ({ close }) => (
        <LocationDialog
          open
          onClose={close}
          onSaved={(saved) =>
            setValue("locationId", saved.publicId, { shouldValidate: false })
          }
        />
      ),
    },
  ];

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell
        title={isEdit ? t("Edit Register Closure") : t("New Register Closure")}
        // Narrow enough that its New location button still fits beside it in a 1024px window.
        contentClassName="sm:max-w-3xl"
      >
        {/* Not a <form>: inside one, a Radix Select mirrors itself in a native select and
            resets a value whose option has not loaded yet (the location). The footer's
            primary button saves; the shell sends Enter to it. */}
        <div ref={formRef}>
          <FieldSection title={t("Day")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <DatePickerField
                label={t("Date")}
                valueType="string"
                value={date}
                onChange={(next) => change("date", next ?? "")}
                required
                disabledDates={disableFutureDates}
              />

              <div className="grid gap-1.5">
                <LocationSelect
                  value={locationId}
                  onChange={(next) => change("locationId", next)}
                  id="register-closure-location"
                  showQuickAdd={false}
                />
                {reason("locationId")}
              </div>
            </div>
          </FieldSection>

          <FieldSection title={t("Sales")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="register-closure-cash-sales">
                  {t("Cash Sales")}{" "}
                  <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <MoneyInput
                  id="register-closure-cash-sales"
                  currencyCode={organizationCurrency}
                  min="0"
                  step="0.01"
                  placeholder={t("Total cash sales for the day")}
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
                      hasCash ? r2(declaredCash - expectedDay.cashSales) : null
                    }
                    currencyCode={organizationCurrency}
                  />
                ) : null}
              </Field>

              <Field>
                <FieldLabel htmlFor="register-closure-card-sales">
                  {t("Card Sales")}{" "}
                  <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <MoneyInput
                  id="register-closure-card-sales"
                  currencyCode={organizationCurrency}
                  min="0"
                  step="0.01"
                  placeholder={t("Total card/POS sales for the day")}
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
                      hasCard ? r2(declaredCard - expectedDay.cardSales) : null
                    }
                    currencyCode={organizationCurrency}
                  />
                ) : null}
              </Field>

              <Field>
                <FieldLabel htmlFor="register-closure-total-sales">
                  {t("Total Sales")}
                </FieldLabel>
                <MoneyInput
                  id="register-closure-total-sales"
                  currencyCode={organizationCurrency}
                  min="0"
                  step="0.01"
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
                      hasTotal ? r2(declaredTotal - expectedDay.totalSales) : null
                    }
                    currencyCode={organizationCurrency}
                  />
                ) : null}
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Register")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="register-closure-opening-cash">
                  {t("Opening Cash")}
                </FieldLabel>
                <MoneyInput
                  id="register-closure-opening-cash"
                  currencyCode={organizationCurrency}
                  min="0"
                  step="0.01"
                  placeholder={t("Opening cash at start of day")}
                  value={openingCash}
                  onChange={(e) => change("openingCash", e.target.value)}
                  {...invalid("openingCash")}
                />
                {reason("openingCash")}
              </Field>

              <Field>
                <FieldLabel htmlFor="register-closure-measured-income">
                  {t("Measured daily income")}
                </FieldLabel>
                <MoneyInput
                  id="register-closure-measured-income"
                  currencyCode={organizationCurrency}
                  min="0"
                  step="0.01"
                  placeholder={t("Z total + unregistered cash")}
                  value={measuredIncomeInput}
                  onChange={(e) => setMeasuredIncomeInput(e.target.value)}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="register-closure-closing-cash">
                {t("Closing Cash")}{" "}
                <span className="korvin-dialog-required">*</span>
              </FieldLabel>
              <MoneyInput
                id="register-closure-closing-cash"
                currencyCode={organizationCurrency}
                min="0"
                step="0.01"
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
                  currencyCode={organizationCurrency}
                />
                {hasClosing ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      {t("To bank")}:{" "}
                      <span className="font-mono tabular-nums">
                        {formatAmount(toBank)}
                      </span>
                    </span>
                    <VarianceStatusBadge variance={drawerVariance ?? 0} />
                  </div>
                ) : null}
              </div>
            </Field>
          </FieldSection>

          <FieldSection title={t("Notes")}>
            <Field>
              <FieldLabel htmlFor="register-closure-notes" className="sr-only">
                {t("Notes")}
              </FieldLabel>
              <Textarea
                id="register-closure-notes"
                placeholder={t("Optional notes about this closure")}
                value={notes}
                onChange={(e) => change("notes", e.target.value)}
                rows={2}
                {...invalid("notes")}
              />
              {reason("notes")}
            </Field>

            {liveWarnings.length > 0 ? (
              <p className="flex items-start gap-2 rounded-md border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-bg))] px-3 py-2 text-[0.8125rem] text-[hsl(var(--warning-foreground))]">
                <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 flex-shrink-0" />
                {t(
                  "Saving will record {{count}} reconciliation warning(s)",
                ).replace("{{count}}", String(liveWarnings.length))}
              </p>
            ) : null}
          </FieldSection>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              <X />
              {t("Cancel")}
            </Button>
            <Button type="button" onClick={handleSubmit(onSubmit, onInvalid)} loading={loading} disabled={!date}>
              {isEdit ? <Save /> : <Plus />}
              {isEdit ? t("Update Register Closure") : t("Add Register Closure")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default RegisterClosureDialog;
