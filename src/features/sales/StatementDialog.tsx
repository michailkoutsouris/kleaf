// A customer's statement the owner hands over: their account between two days
// (receivables.getStatement, a read that writes nothing), worded in the chosen
// document language, shown as it prints, and saved, opened as an email draft in
// the owner's own mail app or printed (DocumentActions). The app sends nothing.
import { useId, useMemo, useState } from "react";
import { keepPreviousData } from "@tanstack/react-query";

import { DocumentActions } from "@/components/documents/DocumentActions";
import { DocumentLanguageSelect } from "@/components/documents/DocumentLanguageSelect";
import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { Field, FieldLabel, FieldRow } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyLine, ErrorState } from "@/components/ui/state";
import { useBusiness, useSettings } from "@/context/BusinessContext";
import { businessToday } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { addDays, addMonths } from "@/shared/business-dates";
import type { Language } from "@/shared/i18n-core";
import { statementDocument } from "./statement-document";

/** The periods offered, each worked out from the business's today; "custom" is picked in the calendar. */
const PERIODS = {
  this_year: { label: "This year", of: (today: string) => ({ from: `${today.slice(0, 4)}-01-01`, to: today }) },
  this_month: { label: "This month", of: (today: string) => ({ from: `${today.slice(0, 7)}-01`, to: today }) },
  last_month: {
    label: "Last month",
    of: (today: string) => {
      const first = `${today.slice(0, 7)}-01`;
      return { from: addMonths(first, -1), to: addDays(first, -1) };
    },
  },
  last_year: { label: "Last year", of: (today: string) => ({ from: `${Number(today.slice(0, 4)) - 1}-01-01`, to: `${Number(today.slice(0, 4)) - 1}-12-31` }) },
  // With neither day, the service takes the whole account, what is dated ahead of today included.
  all: { label: "All time", of: () => ({ from: undefined, to: undefined }) },
} as const;
type Period = keyof typeof PERIODS | "custom";

export function StatementDialog({ customer, currency: first = null, onClose }: { customer: { id: string; name: string }; /** The account to open with. */ currency?: string | null; onClose: () => void }) {
  const uid = useId();
  const { documentLanguage, documentLocale, timeZone } = useBusiness();
  const today = businessToday(timeZone);
  const [period, setPeriod] = useState<Period>("this_year");
  const [range, setRange] = useState<{ from?: string; to?: string }>(PERIODS.this_year.of(today));
  const [language, setLanguage] = useState<Language>(documentLanguage);
  const [currency, setCurrency] = useState(first);
  const { data: settings } = useSettings();
  const { data: profile } = useRpcQuery(api.businessProfile.getBusinessProfile);
  const { from, to } = range;
  const picked = period === "all" || Boolean(from && to);
  const read = useRpcQuery(api.receivables.getStatement, { customerId: customer.id, from, to }, { enabled: picked, placeholderData: keepPreviousData });
  const statement = read.data;
  const accounts = statement?.accounts ?? [];
  const account = accounts.find((one) => one.currency === currency) ?? accounts.find((one) => one.closing !== 0) ?? accounts[0];
  const document = useMemo(
    () => (statement && account && profile !== undefined ? statementDocument(statement, account, { profile, bank: settings?.payment, language, locale: documentLocale, today }) : undefined),
    [statement, account, profile, settings?.payment, language, documentLocale, today],
  );

  return (
    <FormDialogShell open onClose={onClose} showsMoney title={t("Statement")} description={customer.name} size="3xl" allowDismiss>
      <div className="space-y-4">
        <FieldRow>
          <Field>
            <FieldLabel htmlFor={`${uid}-statement-period`}>{t("Period")}</FieldLabel>
            <Select
              value={period}
              onValueChange={(value) => {
                setPeriod(value as Period);
                if (value !== "custom") setRange(PERIODS[value as keyof typeof PERIODS].of(today));
              }}
            >
              <SelectTrigger id={`${uid}-statement-period`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(PERIODS).map(([value, { label }]) => (
                  <SelectItem key={value} value={value}>
                    {t(label)}
                  </SelectItem>
                ))}
                <SelectItem value="custom">{t("Custom")}</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>{t("Document language")}</FieldLabel>
            <DocumentLanguageSelect value={language} onChange={setLanguage} />
          </Field>
        </FieldRow>
        {period === "custom" ? <DateRangePicker id={`${uid}-statement-range`} label={t("Date range")} required value={range} onChange={setRange} /> : null}
        {accounts.length > 1 && account ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-statement-currency`}>{t("Currency")}</FieldLabel>
            <Select value={account.currency ?? ""} onValueChange={setCurrency}>
              <SelectTrigger id={`${uid}-statement-currency`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((one) => (
                  <SelectItem key={one.currency} value={one.currency ?? ""}>
                    {one.currency}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
        {/* The statement as it will be saved or printed; its shape holds the place while it is read. */}
        {read.isError && !statement ? (
          <ErrorState onRetry={() => void read.refetch()} />
        ) : document ? (
          <DocumentSheet document={document} className="kleaf-frame shrink-0" />
        ) : statement ? (
          <EmptyLine>{t("Nothing was sold, paid or owed in this period.")}</EmptyLine>
        ) : picked ? (
          <LinesSkeleton count={4} />
        ) : null}
        {document ? <DocumentActions label={t("Statement")} document={document} /> : null}
      </div>
      <FormDialogFooter cancel="Close" />
    </FormDialogShell>
  );
}
