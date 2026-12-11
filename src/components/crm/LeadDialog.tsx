import { useId, useState, type FormEvent } from "react";
import { useCustomerPicker } from "@/components/customers/customer-picker";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, NotesSection, useFieldRegistry } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { FloppyDiskIcon, PlusIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { PhoneInput } from "@/components/ui/phone-input";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saveLead, type LeadRecord } from "@/lib/crm-storage";
import { toCrmMutationErrorDescription } from "@/lib/crm-error-messages";
import type { Customer } from "@/lib/customers-storage";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { LEAD_SOURCE } from "./lead-ui";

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
  const fields = useFieldRegistry();
  const [form, setForm] = useState<LeadForm>(() => (lead ? formFromLead(lead) : { ...EMPTY_FORM }));
  const [busy, setBusy] = useState(false);
  // Shown under the title once a save is refused for it, and cleared as it is typed.
  const [titleError, setTitleError] = useState<string>();

  const onSave = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!form.title.trim()) {
      setTitleError(t("Title is required."));
      fields.focus("lead-title");
      return;
    }
    setBusy(true);
    try {
      const saved = await saveLead({
        id: form.id,
        version: form.version,
        customerId: form.customerId || null,
        title: form.title.trim(),
        contactName: form.contactName.trim() || undefined,
        companyName: form.companyName.trim() || undefined,
        phone: form.phone.trim() || undefined,
        email: form.email.trim() || undefined,
        source: form.source || undefined,
        valueEstimate: form.valueEstimate.trim() === "" ? null : Number(form.valueEstimate),
        nextFollowUpAt: form.nextFollowUpAt || null,
        notes: form.notes.trim() || undefined,
      });
      toast({
        title: form.id ? t("Lead updated") : t("Lead created"),
        description: form.id
          ? t("Your changes to the opportunity were saved.")
          : t("The opportunity was added to the sales pipeline."),
        actions: [toastLinks.lead(saved.id)],
      });
      onClose();
    } catch (err) {
      toast({
        title: t("Couldn't save the lead"),
        description: toCrmMutationErrorDescription(err, "save"),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  /** Picking a customer fills the lead's contact from it. */
  const applyCustomer = (customerId: string, customer?: Customer) => {
    setForm((current) => ({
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

  const customer = useCustomerPicker({ value: form.customerId, onChange: applyCustomer });
  const sidecarActions: SidecarAction[] = [customer.quickAdd];

  return (
    <FormDialogShell showsMoney fields={fields}
      open
      onClose={onClose}
      quickAdd={sidecarActions}
      title={form.id ? t("Edit lead") : t("New lead")}
      size="3xl"
    >
      <div>
        <FieldSection title={t("Lead")}>
          <Field name="lead-title">
            <FieldLabel htmlFor={`${uid}-lead-title`} required>
              {t("Title")}
            </FieldLabel>
            <Input
              id={`${uid}-lead-title`}
              value={form.title}
              onChange={(event) => {
                setForm((current) =>
                  ({ ...current, title: event.target.value }),
                );
                if (titleError) setTitleError(undefined);
              }}
              placeholder={t("e.g. Fleet service contract")}
              maxLength={300}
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
                value={form.valueEstimate}
                onChange={(event) =>
                  setForm((current) =>
                    ({ ...current, valueEstimate: event.target.value }),
                  )}
                placeholder="0.00"
                min="0"
              />
            </Field>
            <DatePickerField
              label={t("Next follow-up")}
              value={form.nextFollowUpAt}
              onChange={(value) =>
                setForm((current) =>
                  ({ ...current, nextFollowUpAt: value }),
                )
              }
              placeholder={t("Pick a follow-up date")}
            />
            <Field>
              <FieldLabel htmlFor={`${uid}-lead-source`}>{t("Source")}</FieldLabel>
              <Select
                value={form.source}
                onValueChange={(value) =>
                  setForm((current) =>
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
                value={form.contactName}
                onChange={(event) =>
                  setForm((current) =>
                    ({ ...current, contactName: event.target.value }),
                  )}
                placeholder={t("Enter contact name")}
                maxLength={200}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-lead-company`}>{t("Company")}</FieldLabel>
              <Input
                id={`${uid}-lead-company`}
                value={form.companyName}
                onChange={(event) =>
                  setForm((current) =>
                    ({ ...current, companyName: event.target.value }),
                  )}
                placeholder={t("Enter company name")}
                maxLength={200}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-lead-phone`}>{t("Phone")}</FieldLabel>
              <PhoneInput
                id={`${uid}-lead-phone`}
                value={form.phone}
                onChange={(phone) => setForm((current) => (({ ...current, phone })))}
                placeholder={t("Enter phone number")}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-lead-email`}>{t("Email")}</FieldLabel>
              <Input
                id={`${uid}-lead-email`}
                type="email"
                value={form.email}
                onChange={(event) =>
                  setForm((current) =>
                    ({ ...current, email: event.target.value }),
                  )}
                placeholder={t("Enter email address")}
                maxLength={320}
              />
            </Field>
          </FieldRow>
        </FieldSection>

        <NotesSection
          value={form.notes}
          onChange={(notes) => setForm((current) => (({ ...current, notes })))}
          placeholder={t("Add context, requirements or next steps")}
          maxLength={4000}
        />

        <FormDialogFooter>
          {/* Deleting is set apart at the leading edge, and always asks first. */}
          {form.id ? (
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
            {form.id ? <FloppyDiskIcon /> : <PlusIcon />}
            {form.id ? t("Update lead") : t("Create lead")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
}
