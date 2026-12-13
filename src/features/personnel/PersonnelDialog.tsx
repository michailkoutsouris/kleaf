import { useState, useId } from "react";

import { useLocationPicker } from "@/features/locations/location-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { OfficialJobTitlePicker } from "./OfficialJobTitlePicker";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import {
  Field,
  FieldError,
  FieldLabel,
  FieldRow,
  FieldSection,
  NotesSection,
  useFormFill,
} from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PhoneInput } from "@/components/ui/phone-input";
import {
  Select,
  SelectContent,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { findOfficialJobTitle, type OfficialJobTitle } from "@/shared/official-job-titles";
import { useBusiness } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import { TaxIdField } from "@/components/ui/tax-id-fields";
import { savePersonnel, updatePersonnel, type Personnel } from "./personnel-storage";
import { maxLengths } from "@/lib/validation";
import { personnelSchema } from "./form-schemas";
import { PERSONNEL_EMPLOYMENT_TYPE, PERSONNEL_PAY_TYPE, PERSONNEL_STATUS } from "./personnel-ui";
import { useSave } from "@/hooks/use-save";
import { numberOrUndefined } from "@/lib/formats";
import {
  DEFAULT_PERSONNEL_STATUS,
  type PersonnelEmploymentType,
  type PersonnelPayType,
  type PersonnelStatus,
} from "@/shared/vocabularies";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

const MAX = maxLengths(personnelSchema);

interface PersonnelDialogProps {
  open: boolean;
  onClose: () => void;
  personnel?: Personnel;
  initialTitle?: OfficialJobTitle | null;
  /** Receives the saved person, so a host form (sidecar quick-add) can pick them. */
  onSaved?: (person: Personnel) => void;
}

const PersonnelDialog = ({
  open,
  onClose,
  personnel,
  initialTitle,
  onSaved,
}: PersonnelDialogProps) => {
  const uid = useId();
  const { countryAlpha2 } = useBusiness();
  const form = useFormErrors<"firstName" | "lastName" | "email">();
  const { fields, errors } = form;
  const { saving: isSubmitting, save, conflictDialog } = useSave();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [preferredName, setPreferredName] = useState("");
  const [selectedTitle, setSelectedTitle] = useState<OfficialJobTitle | null>(null);
  const [department, setDepartment] = useState("");
  const [locationId, setLocationId] = useState("");
  const location = useLocationPicker({ value: locationId, onChange: setLocationId });
  const [employmentType, setEmploymentType] =
    useState<PersonnelEmploymentType>("full_time");
  const [employmentStatus, setEmploymentStatus] =
    useState<PersonnelStatus>(DEFAULT_PERSONNEL_STATUS);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [payType, setPayType] = useState<PersonnelPayType | "">("");
  const [salaryAmount, setSalaryAmount] = useState("");
  const [hourlyRate, setHourlyRate] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [taxId, setTaxId] = useState("");
  const [socialInsuranceNumber, setSocialInsuranceNumber] = useState("");
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");
  const [notes, setNotes] = useState("");

  // Shown under a field once a save is refused for it, and cleared as it is corrected.

  useFormFill(open, [personnel?.id, initialTitle], () => {
    form.reset();
    setFirstName(personnel?.firstName ?? "");
    setLastName(personnel?.lastName ?? "");
    setPreferredName(personnel?.preferredName ?? "");
    setSelectedTitle(
      personnel
        ? findOfficialJobTitle(personnel.officialTitleCode)
        : initialTitle ?? null,
    );
    setDepartment(personnel?.department ?? "");
    setLocationId(personnel?.locationId ?? "");
    setEmploymentType(personnel?.employmentType ?? "full_time");
    setEmploymentStatus(personnel?.employmentStatus ?? DEFAULT_PERSONNEL_STATUS);
    setStartDate(personnel?.startDate ?? "");
    setEndDate(personnel?.endDate ?? "");
    setPayType(personnel?.payType ?? "");
    setSalaryAmount(
      personnel?.salaryAmount !== null && personnel?.salaryAmount !== undefined
        ? String(personnel.salaryAmount)
        : "",
    );
    setHourlyRate(
      personnel?.hourlyRate !== null && personnel?.hourlyRate !== undefined
        ? String(personnel.hourlyRate)
        : "",
    );
    setEmail(personnel?.email ?? "");
    setPhone(personnel?.phone ?? "");
    setTaxId(personnel?.taxId ?? "");
    setSocialInsuranceNumber(personnel?.socialInsuranceNumber ?? "");
    setEmergencyContactName(personnel?.emergencyContactName ?? "");
    setEmergencyContactPhone(personnel?.emergencyContactPhone ?? "");
    setNotes(personnel?.notes ?? "");
  });

  const handleSubmit = async () => {
    const data = form.check(personnelSchema, {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      preferredName: preferredName.trim() || undefined,
      officialTitleCode: selectedTitle?.code,
      department: department.trim() || undefined,
      employmentType,
      employmentStatus,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      payType: payType || undefined,
      salaryAmount: numberOrUndefined(salaryAmount),
      hourlyRate: numberOrUndefined(hourlyRate),
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      taxId: taxId.trim() || undefined,
      socialInsuranceNumber:
        socialInsuranceNumber.trim() || undefined,
      emergencyContactName:
        emergencyContactName.trim() || undefined,
      emergencyContactPhone:
        emergencyContactPhone.trim() || undefined,
      notes: notes.trim() || undefined,
    });

    if (!data) return;

    const payload = {
      ...data,
      locationId: locationId || undefined,
    };
    await save(
      async (atVersion) => {
        if (personnel) {
          const saved = await updatePersonnel(atVersion != null ? { ...personnel, version: atVersion } : personnel, payload);
          recordSavedToast("personnel", { isNew: false, name: saved.fullName });
          return undefined;
        }
        const saved = await savePersonnel(payload);
        recordSavedToast("personnel", { isNew: true, name: saved.fullName });
        return saved;
      },
      {
        silent: true,
        onSaved: (saved) => {
          if (saved) onSaved?.(saved);
          onClose();
        },
        onReload: onClose,
      },
    );
  };

  const sidecarActions: SidecarAction[] = [
    location.quickAdd,
  ];

  return (
    <>
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="3xl"
      title={dialogWording("personnel", !personnel).title}
    >
      <div>
        <FieldSection title={t("Profile")}>
          <FieldRow>
            <Field name="firstName">
              <FieldLabel htmlFor={`${uid}-personnel-first-name`} required>
                {t("First name")}
              </FieldLabel>
              <Input
                id={`${uid}-personnel-first-name`}
                value={firstName}
                onChange={(event) => {
                  setFirstName(event.target.value);
                  form.clear("firstName");
                }}
                maxLength={MAX.firstName}
                aria-required="true"
                aria-invalid={errors.firstName ? true : undefined}
                aria-describedby={errors.firstName ? `${uid}-personnel-first-name-error` : undefined}
              />
              {errors.firstName ? <FieldError id={`${uid}-personnel-first-name-error`}>{errors.firstName}</FieldError> : null}
            </Field>
            <Field name="lastName">
              <FieldLabel htmlFor={`${uid}-personnel-last-name`} required>
                {t("Last name")}
              </FieldLabel>
              <Input
                id={`${uid}-personnel-last-name`}
                value={lastName}
                onChange={(event) => {
                  setLastName(event.target.value);
                  form.clear("lastName");
                }}
                maxLength={MAX.lastName}
                aria-required="true"
                aria-invalid={errors.lastName ? true : undefined}
                aria-describedby={errors.lastName ? `${uid}-personnel-last-name-error` : undefined}
              />
              {errors.lastName ? <FieldError id={`${uid}-personnel-last-name-error`}>{errors.lastName}</FieldError> : null}
            </Field>
          </FieldRow>
          <FieldRow>
            <Field>
              <FieldLabel htmlFor={`${uid}-personnel-preferred-name`}>{t("Preferred name")}</FieldLabel>
              <Input
                id={`${uid}-personnel-preferred-name`}
                value={preferredName}
                onChange={(event) => setPreferredName(event.target.value)}
                maxLength={MAX.preferredName}
              />
            </Field>
            <OfficialJobTitlePicker
              label={t("Official title")}
              value={selectedTitle?.uri}
              onChange={setSelectedTitle}
              disabled={isSubmitting}
            />
          </FieldRow>
          <FieldRow>
            <Field name="email">
              <FieldLabel htmlFor={`${uid}-personnel-email`}>{t("Email")}</FieldLabel>
              <Input
                id={`${uid}-personnel-email`}
                type="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  form.clear("email");
                }}
                maxLength={MAX.email}
                aria-invalid={errors.email ? true : undefined}
                aria-describedby={errors.email ? `${uid}-personnel-email-error` : undefined}
              />
              {errors.email ? <FieldError id={`${uid}-personnel-email-error`}>{errors.email}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-personnel-phone`}>{t("Phone")}</FieldLabel>
              <PhoneInput
                id={`${uid}-personnel-phone`}
                value={phone}
                onChange={setPhone}
                country={countryAlpha2}
              />
            </Field>
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Employment")}>
          <FieldRow>
            <Field>
              <FieldLabel>{t("Employment type")}</FieldLabel>
              <Select
                value={employmentType}
                onValueChange={(value: PersonnelEmploymentType) => setEmploymentType(value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={PERSONNEL_EMPLOYMENT_TYPE.options()} />
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>{t("Personnel status")}</FieldLabel>
              <Select
                value={employmentStatus}
                onValueChange={(value: PersonnelStatus) => setEmploymentStatus(value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={PERSONNEL_STATUS.options()} />
                </SelectContent>
              </Select>
            </Field>
          </FieldRow>
          <EntityPicker {...location.picker} id={`${uid}-personnel-location`} label={t("Location")} required />
          <Field>
            <FieldLabel htmlFor={`${uid}-personnel-department`}>{t("Department")}</FieldLabel>
            <Input
              id={`${uid}-personnel-department`}
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
              maxLength={MAX.department}
            />
          </Field>
          <FieldRow>
            <DatePickerField
              label={t("Start date")}
              value={startDate}
              onChange={setStartDate}
            />
            <DatePickerField
              label={t("End date")}
              value={endDate}
              onChange={setEndDate}
            />
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Pay")}>
          <FieldRow columns={3}>
            <Field>
              <FieldLabel>{t("Pay type")}</FieldLabel>
              <Select none={t("Not set")} value={payType} onValueChange={(value) => setPayType(value as PersonnelPayType | "")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={PERSONNEL_PAY_TYPE.options()} />
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-personnel-salary`}>{t("Salary amount")}</FieldLabel>
              <MoneyInput
                id={`${uid}-personnel-salary`}
                value={salaryAmount}
                onChange={(event) => setSalaryAmount(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-personnel-hourly-rate`}>{t("Hourly rate")}</FieldLabel>
              <MoneyInput
                id={`${uid}-personnel-hourly-rate`}
                value={hourlyRate}
                onChange={(event) => setHourlyRate(event.target.value)}
              />
            </Field>
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Compliance")}>
          <FieldRow>
            <TaxIdField country={countryAlpha2} value={taxId} onChange={setTaxId} />
            <Field>
              <FieldLabel htmlFor={`${uid}-personnel-social-insurance`}>{t("Social insurance number")}</FieldLabel>
              <Input
                id={`${uid}-personnel-social-insurance`}
                value={socialInsuranceNumber}
                onChange={(event) => setSocialInsuranceNumber(event.target.value)}
                maxLength={MAX.socialInsuranceNumber}
              />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field>
              <FieldLabel htmlFor={`${uid}-personnel-emergency-name`}>{t("Emergency contact")}</FieldLabel>
              <Input
                id={`${uid}-personnel-emergency-name`}
                value={emergencyContactName}
                onChange={(event) => setEmergencyContactName(event.target.value)}
                maxLength={MAX.emergencyContactName}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-personnel-emergency-phone`}>{t("Emergency phone")}</FieldLabel>
              <PhoneInput
                id={`${uid}-personnel-emergency-phone`}
                value={emergencyContactPhone}
                onChange={setEmergencyContactPhone}
                country={countryAlpha2}
              />
            </Field>
          </FieldRow>
        </FieldSection>

        <NotesSection value={notes} onChange={setNotes} maxLength={MAX.notes} />

        <FormDialogFooter cancel="Cancel" busy={isSubmitting}>
          <SaveButton isNew={!personnel} onClick={() => void handleSubmit()} loading={isSubmitting}>
            {dialogWording("personnel", !personnel).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default PersonnelDialog;
