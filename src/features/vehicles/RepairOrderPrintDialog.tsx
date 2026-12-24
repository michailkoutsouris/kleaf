// A repair order on paper: the estimate its customer accepts, while it is open, or the workshop's
// job card. Either is worded in the chosen document language, shown as it prints, and saved, opened
// as an email draft in the owner's own mail app or printed (DocumentActions). It is the order as
// saved, so nothing unsaved is handed over.
import { useId, useState } from "react";

import { DocumentActions } from "@/components/documents/DocumentActions";
import { DocumentLanguageSelect } from "@/components/documents/DocumentLanguageSelect";
import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { Field, FieldLabel, FieldRow } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/state";
import { useBusiness, useSettings } from "@/context/BusinessContext";
import { staffNames } from "@/features/personnel/personnel-ui";
import { businessToday } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { documentNotice } from "@/shared/business-documents";
import type { Language } from "@/shared/i18n-core";
import { OPEN_REPAIR_ORDER_STATUSES, UNACCEPTED_REPAIR_ORDER_STATUSES } from "@/shared/vocabularies";
import { jobCard, repairEstimate } from "./repair-order-documents";
import type { RepairOrderRecord, VehicleRecord } from "./vehicles-storage";

export function RepairOrderPrintDialog({ order, vehicle, onClose }: { order: RepairOrderRecord; vehicle: VehicleRecord | undefined; onClose: () => void }) {
  const uid = useId();
  const { documentLanguage, documentLocale, timeZone } = useBusiness();
  // An order the customer has not accepted opens on its estimate, any other on the workshop's card.
  const [kind, setKind] = useState<"estimate" | "jobCard">(UNACCEPTED_REPAIR_ORDER_STATUSES.includes(order.status) ? "estimate" : "jobCard");
  const [language, setLanguage] = useState<Language>(documentLanguage);
  const settings = useSettings();
  const profile = useRpcQuery(api.businessProfile.getBusinessProfile);
  const customer = useRpcQuery(api.customers.getCustomer, { id: order.customerId ?? "" }, { enabled: Boolean(order.customerId) });
  const staff = useRpcQuery(api.personnel.listPersonnel, {});
  const locations = useRpcQuery(api.locations.listLocations, {});
  const hours = useRpcQuery(api.repairOrders.listJobHours, { repairOrderId: order.publicId });
  const reads = [settings, profile, staff, locations, hours, ...(order.customerId ? [customer] : [])];
  const paper = { order, vehicle, customer: customer.data, language, locale: documentLocale };
  const names = staffNames(staff.data ?? [], language);
  const ready = reads.every((read) => read.data !== undefined);
  const document = !ready
    ? undefined
    : kind === "estimate"
      ? repairEstimate(paper, { profile: profile.data, notice: documentNotice(settings.data?.documentValidity), today: businessToday(timeZone) })
      : jobCard(paper, {
          technician: names.get(order.technicianId ?? ""),
          location: locations.data?.find((location) => location.id === order.locationId)?.name,
          hours: (hours.data ?? []).map((one) => ({ ...one, personName: names.get(one.personnelId) ?? one.personName })),
        });

  return (
    <FormDialogShell open onClose={onClose} showsMoney title={t("Print repair order")} description={order.publicId} size="3xl" allowDismiss>
      <div className="space-y-4">
        <FieldRow>
          {OPEN_REPAIR_ORDER_STATUSES.includes(order.status) ? (
            <Field>
              <FieldLabel htmlFor={`${uid}-paper`}>{t("What to print")}</FieldLabel>
              <Select value={kind} onValueChange={(next) => setKind(next as typeof kind)}>
                <SelectTrigger id={`${uid}-paper`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions
                    options={[
                      { value: "estimate", label: t("Estimate") },
                      { value: "jobCard", label: t("Job card") },
                    ]}
                  />
                </SelectContent>
              </Select>
            </Field>
          ) : null}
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
