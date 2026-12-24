// A customer's statement the owner hands over: their account between two days
// (receivables.getStatement, a read that writes nothing), worded in the chosen
// document language, shown as it prints, and saved, opened as an email draft in
// the owner's own mail app or printed (DocumentActions). The app sends nothing.
import { useId, useMemo, useState } from "react";
import { keepPreviousData } from "@tanstack/react-query";

import { DocumentActions } from "@/components/documents/DocumentActions";
import { DocumentLanguageSelect } from "@/components/documents/DocumentLanguageSelect";
import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { Field, FieldLabel, FieldRow } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { PeriodPicker } from "@/components/ui/period-picker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyLine, ErrorState } from "@/components/ui/state";
import { useBusiness, useSettings } from "@/context/BusinessContext";
import { DATE_PERIODS } from "@/lib/date-periods";
import { businessToday } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { Language } from "@/shared/i18n-core";
import { statementDocument } from "./statement-document";

export function StatementDialog({ customer, currency: first = null, onClose }: { customer: { id: string; name: string }; /** The account to open with. */ currency?: string | null; onClose: () => void }) {
  const uid = useId();
  const { documentLanguage, documentLocale, timeZone } = useBusiness();
  const today = businessToday(timeZone);
  const [range, setRange] = useState<{ from?: string; to?: string }>({ from: DATE_PERIODS.year.range(today).from, to: today });
  const [language, setLanguage] = useState<Language>(documentLanguage);
  const [currency, setCurrency] = useState(first);
  const { data: settings } = useSettings();
  const { data: profile } = useRpcQuery(api.businessProfile.getBusinessProfile);
  const { from, to } = range;
  // Neither day is All time; a range with one of them is half picked.
  const read = useRpcQuery(api.receivables.getStatement, { customerId: customer.id, from, to }, { enabled: Boolean(from) === Boolean(to), placeholderData: keepPreviousData });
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
        <PeriodPicker value={range} onChange={setRange} until={today} allTime />
        <FieldRow>
          <Field>
            <FieldLabel>{t("Document language")}</FieldLabel>
            <DocumentLanguageSelect value={language} onChange={setLanguage} />
          </Field>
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
        </FieldRow>
        {/* The statement as it will be saved or printed; its shape holds the place while it is read. */}
        {read.isError && !statement ? (
          <ErrorState onRetry={() => void read.refetch()} />
        ) : document ? (
          <DocumentSheet document={document} className="kleaf-frame shrink-0" />
        ) : statement ? (
          <EmptyLine>{t("Nothing was sold, paid or owed in this period.")}</EmptyLine>
        ) : read.isFetching ? (
          <LinesSkeleton count={4} />
        ) : null}
        {document ? <DocumentActions label={t("Statement")} document={document} /> : null}
      </div>
      <FormDialogFooter cancel="Close" />
    </FormDialogShell>
  );
}
