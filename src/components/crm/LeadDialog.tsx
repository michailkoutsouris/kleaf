import { useId, useState, type FormEvent } from "react";
import { useCustomerPicker } from "@/components/customers/customer-picker";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, NotesSection } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { FloppyDiskIcon, PlusIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { PhoneInput } from "@/components/ui/phone-input";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saveLead, type LeadRecord } from "@/lib/crm-storage";
import type { Customer } from "@/lib/customers-storage";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { LEAD_SOURCE } from "./lead-ui";
import { errorToast } from "@/lib/errors";
import { useFormErrors } from "@/hooks/use-form-errors";
import { leadSchema, maxLengths } from "@/lib/validation";

const MAX = maxLengths(leadSchema);

interface LeadForm {
  id?: string;
  version?: number;
  customerId: string;
  title: string;
  contactName: string;
  companyName: string;
  phone: string;
  email: string;
  source: string;
  valueEstimate: string;
  nextFollowUpAt: string;
  notes: string;
}

const EMPTY_FORM: LeadForm = {
  customerId: "",
  title: "",
  contactName: "",
  companyName: "",
  phone: "",
  email: "",
  source: "phone",
  valueEstimate: "",
  nextFollowUpAt: "",
  notes: "",
};

const formFromLead = (lead: LeadRecord): LeadForm => ({
  id: lead.id,
  version: lead.version,
  customerId: lead.customerId ?? "",
  title: lead.title,
  contactName: lead.contactName ?? "",
  companyName: lead.companyName ?? "",
  phone: lead.phone ?? "",
  email: lead.email ?? "",
  source: lead.source ?? "phone",
  valueEstimate: lead.valueEstimate == null ? "" : String(lead.valueEstimate),
  nextFollowUpAt: lead.nextFollowUpAt ?? "",
  notes: lead.notes ?? "",
});

/** New or edit a lead (no `lead`: a new one). Delete asks the page, which confirms first. */
export function LeadDialog({
  lead,
  onClose,
  onDelete,
}: {
  lead?: LeadRecord;
  onClose: () => void;
  onDelete: (lead: LeadRecord) => void;
}) {
  const uid = useId();
  const form = useFormErrors<"title">();
  const titleError = form.errors.title;
  const [values, setValues] = useState<LeadForm>(() => (lead ? formFromLead(lead) : { ...EMPTY_FORM }));
  const [busy, setBusy] = useState(false);

  const onSave = async (event?: FormEvent) => {
    event?.preventDefault();
    const parsed = form.check(leadSchema, values);
    if (!parsed) return;
    setBusy(true);
    try {
      const saved = await saveLead({
        id: values.id,
        version: values.version,
        customerId: values.customerId || null,
        title: parsed.title,
        contactName: parsed.contactName || undefined,
        companyName: parsed.companyName || undefined,
        phone: values.phone.trim() || undefined,
        email: parsed.email || undefined,
        source: values.source || undefined,
        valueEstimate: values.valueEstimate.trim() === "" ? null : Number(values.valueEstimate),
        nextFollowUpAt: values.nextFollowUpAt || null,
        notes: parsed.notes || undefined,
      });
      toast({
        title: values.id ? t("Lead updated") : t("Lead created"),
        description: values.id
          ? t("Your changes to the opportunity were saved.")
          : t("The opportunity was added to the sales pipeline."),
        actions: [toastLinks.lead(saved.id)],
      });
      onClose();
    } catch (err) {
      errorToast(t("Couldn't save the lead"), err, "We couldn't save this lead. Review the details and try again.");
    } finally {
      setBusy(false);
    }
  };

  /** Picking a customer fills the lead's contact from it. */
  const applyCustomer = (customerId: string, customer?: Customer) => {
    setValues((current) => ({
      ...current,
      customerId,
      ...(customer
        ? {
            contactName: customer.fullName,
            companyName: customer.companyName ?? "",
            phone: customer.phone ?? "",
            email: customer.email ?? "",
          }
        : {}),
    }));
  };

  const customer = useCustomerPicker({ value: values.customerId, onChange: applyCustomer });
  const sidecarActions: SidecarAction[] = [customer.quickAdd];

  return (
    <FormDialogShell showsMoney fields={form.fields}
      open
      onClose={onClose}
      quickAdd={sidecarActions}
      title={values.id ? t("Edit lead") : t("New lead")}
      size="3xl"
    >
      <div>
        <FieldSection title={t("Lead")}>
          <Field name="title">
            <FieldLabel htmlFor={`${uid}-lead-title`} required>
              {t("Title")}
            </FieldLabel>
            <Input
              id={`${uid}-lead-title`}
              value={values.title}
              onChange={(event) => {
                setValues((current) =>
                  ({ ...current, title: event.target.value }),
                );
                form.clear("title");
              }}
              placeholder={t("e.g. Fleet service contract")}
              maxLength={MAX.title}
              aria-required="true"
              aria-invalid={titleError ? true : undefined}
              aria-describedby={titleError ? `${uid}-lead-title-error` : undefined}
            />
            {titleError ? <FieldError id={`${uid}-lead-title-error`}>{titleError}</FieldError> : null}
          </Field>
          <FieldRow>
            <Field>
              <FieldLabel htmlFor={`${uid}-lead-value`}>{t("Value estimate")}</FieldLabel>
              <MoneyInput
                id={`${uid}-lead-value`}
                inputMode="decimal"
                value={values.valueEstimate}
                onChange={(event) =>
                  setValues((current) =>
                    ({ ...current, valueEstimate: event.target.value }),
                  )}
                placeholder="0.00"
              />
            </Field>
            <DatePickerField
              label={t("Next follow-up")}
              value={values.nextFollowUpAt}
              onChange={(value) =>
                setValues((current) =>
                  ({ ...current, nextFollowUpAt: value }),
                )
              }
              placeholder={t("Pick a follow-up date")}
            />
            <Field>
              <FieldLabel htmlFor={`${uid}-lead-source`}>{t("Source")}</FieldLabel>
              <Select
                value={values.source}
                onValueChange={(value) =>
                  setValues((current) =>
                    ({ ...current, source: value }),
                  )
                }
              >
                <SelectTrigger id={`${uid}-lead-source`}>
                  <SelectValue placeholder={t("Select lead source")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={LEAD_SOURCE.options()} />
                </SelectContent>
              </Select>
            </Field>
          </FieldRow>
        </FieldSection>

        {/* Picking a customer fills the contact; a lead with none is typed in. */}
        <FieldSection title={t("Contact")}>
          <EntityPicker
            {...customer.picker}
            label={t("Customer / client")}
            placeholder={t("Select an existing customer")}
            clearable
            noneLabel={t("No linked customer")}
          />
          <FieldRow>
            <Field>
              <FieldLabel htmlFor={`${uid}-lead-contact`}>{t("Contact name")}</FieldLabel>
              <Input
                id={`${uid}-lead-contact`}
                value={values.contactName}
                onChange={(event) =>
                  setValues((current) =>
                    ({ ...current, contactName: event.target.value }),
                  )}
                placeholder={t("Enter contact name")}
                maxLength={MAX.contactName}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-lead-company`}>{t("Company")}</FieldLabel>
              <Input
                id={`${uid}-lead-company`}
                value={values.companyName}
                onChange={(event) =>
                  setValues((current) =>
                    ({ ...current, companyName: event.target.value }),
                  )}
                placeholder={t("Enter company name")}
                maxLength={MAX.companyName}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-lead-phone`}>{t("Phone")}</FieldLabel>
              <PhoneInput
                id={`${uid}-lead-phone`}
                value={values.phone}
                onChange={(phone) => setValues((current) => (({ ...current, phone })))}
                placeholder={t("Enter phone number")}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-lead-email`}>{t("Email")}</FieldLabel>
              <Input
                id={`${uid}-lead-email`}
                type="email"
                value={values.email}
                onChange={(event) =>
                  setValues((current) =>
                    ({ ...current, email: event.target.value }),
                  )}
                placeholder={t("Enter email address")}
                maxLength={MAX.email}
              />
            </Field>
          </FieldRow>
        </FieldSection>

        <NotesSection
          value={values.notes}
          onChange={(notes) => setValues((current) => (({ ...current, notes })))}
          placeholder={t("Add context, requirements or next steps")}
          maxLength={MAX.notes}
        />

        <FormDialogFooter>
          {/* Deleting is set apart at the leading edge, and always asks first. */}
          {values.id ? (
            <Button
              type="button"
              variant="danger"
              className="mr-auto"
              disabled={busy}
              onClick={() => lead && onDelete(lead)}
            >
              <TrashIcon />
              {t("Delete lead")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={busy}
          >
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button onClick={onSave} type="submit" loading={busy}>
            {values.id ? <FloppyDiskIcon /> : <PlusIcon />}
            {values.id ? t("Update lead") : t("Create lead")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
}
