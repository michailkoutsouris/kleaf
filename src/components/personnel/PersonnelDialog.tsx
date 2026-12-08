import { useRef, useState } from "react";

import { LocationSelect } from "@/components/locations/LocationSelect";
import { LocationDialog } from "@/components/locations/LocationDialog";
import { OfficialJobTitlePicker } from "@/components/personnel/OfficialJobTitlePicker";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PhoneInput } from "@/components/ui/phone-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { XIcon, PlusIcon, FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { Textarea } from "@/components/ui/textarea";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { findOfficialJobTitleByUri, type OfficialJobTitle } from "@/lib/official-job-titles";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { businessCountryAlpha2 } from "@/lib/business-countries";
import { t } from "@/lib/i18n";
import { sanitizeEmail, sanitizeTaxId, sanitizeText } from "@/lib/sanitize";
import {
  savePersonnel,
  updatePersonnel,
  type Personnel,
  type PersonnelEmploymentType,
  type PersonnelPayType,
  type PersonnelStatus,
} from "@/lib/storage";
import { personnelSchema, validateInput } from "@/lib/validation";

interface PersonnelDialogProps {
  open: boolean;
  onClose: () => void;
  personnel?: Personnel;
  initialTitle?: OfficialJobTitle | null;
  /** Receives the saved person, so a host form (sidecar quick-add) can pick them. */
  onSaved?: (person: Personnel) => void;
}

const employmentTypes: PersonnelEmploymentType[] = [
  "full_time",
  "part_time",
  "seasonal",
  "contractor",
  "temporary",
  "intern",
];

const employmentStatuses: PersonnelStatus[] = [
  "active",
  "on_leave",
  "offboarded",
];

const payTypes: PersonnelPayType[] = ["salary", "hourly", "contract"];

const optionalNumber = (value: string) => {
  if (!value.trim()) {
    return undefined;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
};

const PersonnelDialog = ({
  open,
  onClose,
  personnel,
  initialTitle,
  onSaved,
}: PersonnelDialogProps) => {
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [preferredName, setPreferredName] = useState("");
  const [selectedTitle, setSelectedTitle] = useState<OfficialJobTitle | null>(null);
  const [department, setDepartment] = useState("");
  const [workLocation, setWorkLocation] = useState("");
  const [locationId, setLocationId] = useState("");
  const [employmentType, setEmploymentType] =
    useState<PersonnelEmploymentType>("full_time");
  const [employmentStatus, setEmploymentStatus] =
    useState<PersonnelStatus>("active");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [weeklyHours, setWeeklyHours] = useState("");
  const [payType, setPayType] = useState<PersonnelPayType | "none">("none");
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
  const [errors, setErrors] = useState<Partial<Record<"firstName" | "lastName" | "email", string>>>({});
  const bodyRef = useRef<HTMLDivElement>(null);

  // Filled while rendering, keyed on the record: with every section on one
  // page each field mounts at once, and the phone fields write a calling code
  // into an empty value as they mount, which an effect's later fill would lose to.
  const [filledFor, setFilledFor] = useState<{ open: boolean; id?: string; title?: OfficialJobTitle | null }>({ open: false });
  if (filledFor.open !== open || filledFor.id !== personnel?.id || filledFor.title !== initialTitle) {
    setFilledFor({ open, id: personnel?.id, title: initialTitle });
    if (open) {
      setErrors({});
      setFirstName(personnel?.firstName ?? "");
      setLastName(personnel?.lastName ?? "");
      setPreferredName(personnel?.preferredName ?? "");
      setSelectedTitle(
        personnel
          ? findOfficialJobTitleByUri(personnel.officialTitleUri)
          : initialTitle ?? null,
      );
      setDepartment(personnel?.department ?? "");
      setWorkLocation(personnel?.workLocation ?? "");
      setLocationId(personnel?.locationId ?? "");
      setEmploymentType(personnel?.employmentType ?? "full_time");
      setEmploymentStatus(personnel?.employmentStatus ?? "active");
      setStartDate(personnel?.startDate ?? "");
      setEndDate(personnel?.endDate ?? "");
      setWeeklyHours(
        personnel?.weeklyHours !== null && personnel?.weeklyHours !== undefined
          ? String(personnel.weeklyHours)
          : "",
      );
      setPayType(personnel?.payType ?? "none");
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
    }
  }

  const handleSubmit = async () => {
    const refused = {
      firstName: firstName.trim() ? undefined : t("First name is required"),
      lastName: lastName.trim() ? undefined : t("Last name is required"),
      email: !email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? undefined : t("Invalid email format"),
    };
    setErrors(refused);
    const firstRefused = (["firstName", "lastName", "email"] as const).find((key) => refused[key]);
    if (firstRefused) {
      bodyRef.current?.querySelector<HTMLElement>(`[data-field="${firstRefused}"] input`)?.focus();
      return;
    }

    const validation = validateInput(personnelSchema, {
      firstName: sanitizeText(firstName, 120),
      lastName: sanitizeText(lastName, 120),
      preferredName: sanitizeText(preferredName, 120) || undefined,
      officialTitleUri: selectedTitle?.uri,
      officialTitleCode: selectedTitle?.code,
      officialTitleLabelEn: selectedTitle?.labelEn,
      officialTitleLabelEl: selectedTitle?.labelEl,
      iscoCode: selectedTitle?.iscoCode,
      iscoGroup: selectedTitle?.iscoGroup || undefined,
      department: sanitizeText(department, 120) || undefined,
      workLocation: sanitizeText(workLocation, 160) || undefined,
      employmentType,
      employmentStatus,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      weeklyHours: optionalNumber(weeklyHours),
      payType: payType === "none" ? undefined : payType,
      salaryAmount: optionalNumber(salaryAmount),
      hourlyRate: optionalNumber(hourlyRate),
      email: sanitizeEmail(email, 255) || undefined,
      phone: sanitizeText(phone, 40) || undefined,
      taxId: sanitizeTaxId(taxId) || undefined,
      socialInsuranceNumber:
        sanitizeText(socialInsuranceNumber, 64) || undefined,
      emergencyContactName:
        sanitizeText(emergencyContactName, 160) || undefined,
      emergencyContactPhone:
        sanitizeText(emergencyContactPhone, 40) || undefined,
      notes: sanitizeText(notes, 2000) || undefined,
    });

    if (!validation.success || !validation.data) {
      toast({
        title: t("Validation error"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        ...validation.data,
        // The job title is optional: without one, any earlier title is cleared.
        ...(selectedTitle
          ? {}
          : {
              officialTitleUri: null,
              officialTitleCode: null,
              officialTitleLabelEn: null,
              officialTitleLabelEl: null,
              iscoCode: null,
              iscoGroup: null,
            }),
        locationId: locationId || undefined,
      };
      if (personnel) {
        await updatePersonnel(personnel.id, payload);
        toast({
          title: t("Changes saved"),
          description: t("Personnel record updated successfully"),
          actions: [toastLinks.personnel()],
        });
      } else {
        // Not `onSaved?.(await savePersonnel(…))`: an optional call skips its arguments, so nothing saved.
        const saved = await savePersonnel(payload);
        onSaved?.(saved);
        toast({
          title: t("Changes saved"),
          description: t("Personnel record added successfully"),
          actions: [toastLinks.personnel()],
        });
      }
      onClose();
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: personnel
          ? t("Failed to update personnel record")
          : t("Failed to add personnel record"),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const sidecarActions: SidecarAction[] = [
    {
      id: "location",
      label: t("New location"),
      icon: OPERATION_MODULE_ICONS.locations,
      render: ({ close }) => (
        <LocationDialog
          open
          onClose={close}
          onSaved={(saved) => setLocationId(saved.publicId)}
        />
      ),
    },
  ];

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell
        contentClassName="max-w-3xl"
        title={personnel ? t("Edit Personnel") : t("Add Personnel")}
      >
        {/* A div, not a form: the location list loads after the dialog opens (AGENTS.md, "Dialogs"). */}
        <div ref={bodyRef}>
          <FieldSection title={t("Profile")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field data-field="firstName">
                <FieldLabel htmlFor="personnel-first-name">
                  {t("First Name")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="personnel-first-name"
                  value={firstName}
                  onChange={(event) => {
                    setFirstName(event.target.value);
                    if (errors.firstName) setErrors((current) => ({ ...current, firstName: undefined }));
                  }}
                  maxLength={120}
                  aria-required="true"
                  aria-invalid={errors.firstName ? true : undefined}
                  aria-describedby={errors.firstName ? "personnel-first-name-error" : undefined}
                />
                {errors.firstName ? <FieldError id="personnel-first-name-error">{errors.firstName}</FieldError> : null}
              </Field>
              <Field data-field="lastName">
                <FieldLabel htmlFor="personnel-last-name">
                  {t("Last Name")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="personnel-last-name"
                  value={lastName}
                  onChange={(event) => {
                    setLastName(event.target.value);
                    if (errors.lastName) setErrors((current) => ({ ...current, lastName: undefined }));
                  }}
                  maxLength={120}
                  aria-required="true"
                  aria-invalid={errors.lastName ? true : undefined}
                  aria-describedby={errors.lastName ? "personnel-last-name-error" : undefined}
                />
                {errors.lastName ? <FieldError id="personnel-last-name-error">{errors.lastName}</FieldError> : null}
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="personnel-preferred-name">{t("Preferred Name")}</FieldLabel>
                <Input
                  id="personnel-preferred-name"
                  value={preferredName}
                  onChange={(event) => setPreferredName(event.target.value)}
                  maxLength={120}
                />
              </Field>
              <Field>
                <FieldLabel>{t("Official Title")}</FieldLabel>
                <OfficialJobTitlePicker
                  value={selectedTitle?.uri}
                  onChange={setSelectedTitle}
                  disabled={isSubmitting}
                />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field data-field="email">
                <FieldLabel htmlFor="personnel-email">{t("Email")}</FieldLabel>
                <Input
                  id="personnel-email"
                  type="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (errors.email) setErrors((current) => ({ ...current, email: undefined }));
                  }}
                  maxLength={255}
                  aria-invalid={errors.email ? true : undefined}
                  aria-describedby={errors.email ? "personnel-email-error" : undefined}
                />
                {errors.email ? <FieldError id="personnel-email-error">{errors.email}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="personnel-phone">{t("Phone")}</FieldLabel>
                <PhoneInput
                  id="personnel-phone"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  defaultCountry={businessCountryAlpha2()}
                />
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Employment")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel>{t("Employment Type")}</FieldLabel>
                <Select
                  value={employmentType}
                  onValueChange={(value: PersonnelEmploymentType) => setEmploymentType(value)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {employmentTypes.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(value)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel>{t("Personnel Status")}</FieldLabel>
                <Select
                  value={employmentStatus}
                  onValueChange={(value: PersonnelStatus) => setEmploymentStatus(value)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {employmentStatuses.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(value)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <LocationSelect
              value={locationId}
              onChange={setLocationId}
              id="personnel-location"
              showQuickAdd={false}
            />
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="personnel-department">{t("Department")}</FieldLabel>
                <Input
                  id="personnel-department"
                  value={department}
                  onChange={(event) => setDepartment(event.target.value)}
                  maxLength={120}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="personnel-work-location">{t("Work Location")}</FieldLabel>
                <Input
                  id="personnel-work-location"
                  value={workLocation}
                  onChange={(event) => setWorkLocation(event.target.value)}
                  maxLength={160}
                />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <DatePickerField
                valueType="string"
                label={t("Start Date")}
                value={startDate}
                onChange={setStartDate}
                placeholder={t("Pick a date")}
              />
              <DatePickerField
                valueType="string"
                label={t("End Date")}
                value={endDate}
                onChange={setEndDate}
                placeholder={t("Pick a date")}
              />
              <Field>
                <FieldLabel htmlFor="personnel-weekly-hours">{t("Weekly Hours")}</FieldLabel>
                <Input
                  id="personnel-weekly-hours"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="168"
                  step="0.25"
                  value={weeklyHours}
                  onChange={(event) => setWeeklyHours(event.target.value)}
                />
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Pay")}>
            <div className="grid gap-4 md:grid-cols-3">
              <Field>
                <FieldLabel>{t("Pay Type")}</FieldLabel>
                <Select
                  value={payType}
                  onValueChange={(value: PersonnelPayType | "none") => setPayType(value)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t("Not Set")}</SelectItem>
                    {payTypes.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(value)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="personnel-salary">{t("Salary Amount")}</FieldLabel>
                <MoneyInput
                  id="personnel-salary"
                  currencyCode={currencyCode}
                  min="0"
                  step="0.01"
                  value={salaryAmount}
                  onChange={(event) => setSalaryAmount(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="personnel-hourly-rate">{t("Hourly Rate")}</FieldLabel>
                <MoneyInput
                  id="personnel-hourly-rate"
                  currencyCode={currencyCode}
                  min="0"
                  step="0.01"
                  value={hourlyRate}
                  onChange={(event) => setHourlyRate(event.target.value)}
                />
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Compliance")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="personnel-tax-id">{t("Tax ID (ΑΦΜ)")}</FieldLabel>
                <Input
                  id="personnel-tax-id"
                  value={taxId}
                  onChange={(event) => setTaxId(event.target.value)}
                  maxLength={32}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="personnel-social-insurance">{t("Social Insurance Number")}</FieldLabel>
                <Input
                  id="personnel-social-insurance"
                  value={socialInsuranceNumber}
                  onChange={(event) => setSocialInsuranceNumber(event.target.value)}
                  maxLength={64}
                />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="personnel-emergency-name">{t("Emergency Contact")}</FieldLabel>
                <Input
                  id="personnel-emergency-name"
                  value={emergencyContactName}
                  onChange={(event) => setEmergencyContactName(event.target.value)}
                  maxLength={160}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="personnel-emergency-phone">{t("Emergency Phone")}</FieldLabel>
                <PhoneInput
                  id="personnel-emergency-phone"
                  value={emergencyContactPhone}
                  onChange={(event) => setEmergencyContactPhone(event.target.value)}
                  defaultCountry={businessCountryAlpha2()}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="personnel-notes">{t("Notes")}</FieldLabel>
              <Textarea
                id="personnel-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={2000}
                rows={3}
              />
            </Field>
          </FieldSection>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button type="button" onClick={() => void handleSubmit()} loading={isSubmitting}>
              {personnel ? <FloppyDiskIcon /> : <PlusIcon />}
              {personnel ? t("Update Personnel") : t("Add Personnel")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default PersonnelDialog;
