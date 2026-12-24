// A repair order on paper: the estimate its customer accepts, worded in the chosen document
// language, shown as it prints, and saved, opened as an email draft in the owner's own mail app or
// printed (DocumentActions). It is the order as saved, so nothing unsaved is handed over.
import { useState } from "react";

import { DocumentActions } from "@/components/documents/DocumentActions";
import { DocumentLanguageSelect } from "@/components/documents/DocumentLanguageSelect";
import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { Field, FieldLabel, FieldRow } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/state";
import { useBusiness, useSettings } from "@/context/BusinessContext";
import { businessToday } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { documentNotice } from "@/shared/business-documents";
import type { Language } from "@/shared/i18n-core";
import { repairEstimate } from "./repair-order-documents";
import type { RepairOrderRecord, VehicleRecord } from "./vehicles-storage";

export function RepairOrderPrintDialog({ order, vehicle, onClose }: { order: RepairOrderRecord; vehicle: VehicleRecord | undefined; onClose: () => void }) {
  const { documentLanguage, documentLocale, timeZone } = useBusiness();
  const [language, setLanguage] = useState<Language>(documentLanguage);
  const settings = useSettings();
  const profile = useRpcQuery(api.businessProfile.getBusinessProfile);
  const customer = useRpcQuery(api.customers.getCustomer, { id: order.customerId ?? "" }, { enabled: Boolean(order.customerId) });
  const reads = [settings, profile, ...(order.customerId ? [customer] : [])];
  const document = reads.every((read) => read.data !== undefined)
    ? repairEstimate(
        { order, vehicle, customer: customer.data, language, locale: documentLocale },
        { profile: profile.data, notice: documentNotice(settings.data?.documentValidity), today: businessToday(timeZone) },
      )
    : undefined;

  return (
    <FormDialogShell open onClose={onClose} showsMoney title={t("Print repair order")} description={order.publicId} size="3xl" allowDismiss>
      <div className="space-y-4">
        <FieldRow>
          <Field>
            <FieldLabel>{t("Document language")}</FieldLabel>
            <DocumentLanguageSelect value={language} onChange={setLanguage} />
          </Field>
        </FieldRow>
        {document ? (
          <>
            <DocumentSheet document={document} className="kleaf-frame shrink-0" />
            <DocumentActions label={t("Print repair order")} document={document} />
          </>
        ) : reads.some((read) => read.isError) ? (
          <ErrorState onRetry={() => reads.forEach((read) => void read.refetch())} />
        ) : (
          <LinesSkeleton count={4} />
        )}
      </div>
      <FormDialogFooter cancel="Close" />
    </FormDialogShell>
  );
}
