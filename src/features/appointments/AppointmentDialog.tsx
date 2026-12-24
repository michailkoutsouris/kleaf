import { useEffect, useMemo, useState, useId } from "react";

import { useLocationPicker } from "@/features/locations/location-picker";
import { useCustomerPicker } from "@/features/customers/customer-picker";
import { useStaffPicker } from "@/features/personnel/staff-picker";
import { useVehiclePicker } from "@/features/vehicles/vehicle-picker";
import { vehicleClashText } from "@/features/vehicles/vehicle-clashes";
import { type SidecarAction } from "@/components/ui/dialog-sidecar";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { Field, FieldLabel, FieldRow, FieldSection, FieldWarning, NotesSection, useFormFill } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EntityPicker } from "@/components/ui/entity-picker";
import {
  businessNow,
  businessToday,
  formatDate,
  formatDuration,
  parseDateTimeValue,
  RECORD_DATE_TIME,
  TIME,
  toDateTimeValue,
  toDateValue,
  useDisplayMemo,
} from "@/lib/formats";
import { useSettings } from "@/context/BusinessContext";
import { staffDisplay } from "@/features/personnel/personnel-ui";
import { t } from "@/lib/i18n";
import { maxLengths } from "@/lib/validation";
import { serviceAppointmentSchema } from "./form-schemas";
import { saveServiceAppointment, type ServiceAppointmentRecord } from "./appointments-storage";
import { APPOINTMENT_STATUS, APPOINTMENT_TYPE, isWorkshopVisit } from "./appointment-ui";
import {
  APPOINTMENT_MACHINE,
  APPOINTMENT_STATUSES,
  DEFAULT_APPOINTMENT_STATUS,
  type AppointmentStatus,
  type AppointmentType,
} from "@/shared/vocabularies";
import { statusesOutOfReach } from "@/shared/vocabulary";
import { DocumentActions } from "@/components/documents/DocumentActions";
import { appointmentConfirmation } from "./appointment-confirmation";
import { DocumentLanguageSelect } from "@/components/documents/DocumentLanguageSelect";
import { useBusiness } from "@/context/BusinessContext";
import type { Language } from "@/shared/i18n-core";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { clashList } from "@/lib/double-bookings";
import { appointmentClashes } from "@/shared/double-bookings";
import { customerDisplayName } from "@/shared/customer-name";
import {
  businessDayHours,
  DEFAULT_APPOINTMENT_MINUTES,
  isBookableTopic,
  normalizeSlotMinutes,
  readScheduleSettings,
  staffOffersTopic,
  toMin,
  topicForStaff,
  type ScheduleSettings,
} from "@/shared/schedule";
import { useSave } from "@/hooks/use-save";
import { MINUTE_MS } from "@/shared/business-dates";
import { recordSavedToast } from "@/lib/record-toasts";
import { customerOrWalkIn, walkInLabel } from "@/lib/walk-in";
import { dialogWording } from "@/lib/record-wording";

const MAX = maxLengths(serviceAppointmentSchema);

type Props = {
  open: boolean;
  onClose: () => void;
  appointment?: ServiceAppointmentRecord;
  /**
   * Where a new appointment starts: the schedule slot it was opened from, or
   * `workshop` for a visit started from Vehicles.
   */
  initial?: { start?: Date; end?: Date; personnelId?: string; locationId?: string; workshop?: boolean };
  onSaved?: (appointment: ServiceAppointmentRecord) => void;
};

/** A new appointment starts at the next slot boundary of the schedule. */
function defaultStart(schedule: ScheduleSettings, timeZone: string): Date {
  const next = businessNow(timeZone);
  const slot = normalizeSlotMinutes(schedule.slotMinutes);
  next.setMinutes(Math.ceil(next.getMinutes() / slot) * slot, 0, 0);
  return next;
}

/** A workshop visit is booked ahead: tomorrow at the business's opening time, with no end until one is set. */
function workshopStart(schedule: ScheduleSettings, timeZone: string): Date {
  const tomorrow = businessNow(timeZone);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const opens = toMin(businessDayHours(schedule, toDateValue(tomorrow)).from);
  tomorrow.setHours(Math.floor(opens / 60), opens % 60, 0, 0);
  return tomorrow;
}

type ErrorKey = "service" | "staff" | "location" | "scheduledStart";

/** THE service appointment dialog: one form for the Appointments schedule and the Vehicles workshop. */
export default function AppointmentDialog({ open, onClose, appointment, initial, onSaved }: Props) {
  // A workshop visit shows its vehicle, type and technician, and the service
  // (which the schedule needs) is optional. Every field is saved either way,
  // so neither form resets what only the other shows.
  const workshop = appointment ? isWorkshopVisit(appointment) : Boolean(initial?.workshop);
  const business = useBusiness();
  // The letter's language: chosen here, else the business's document language.
  const [chosenLetterLanguage, setLetterLanguage] = useState<Language | null>(null);
  const uid = useId();
  const form = useFormErrors<ErrorKey>();
  const { fields, errors } = form;
  const { data: settings } = useSettings();
  const { saving: submitting, save, conflictDialog } = useSave();
  // "" is an anonymous client: the picker's none row.
  const [customerId, setCustomerId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [personnelId, setPersonnelId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [startAt, setStartAt] = useState<Date>();
  const [endAt, setEndAt] = useState<Date>();
  const [resource, setResource] = useState("");
  const [status, setStatus] = useState<AppointmentStatus>(DEFAULT_APPOINTMENT_STATUS);
  const [appointmentType, setAppointmentType] = useState<AppointmentType>("service");
  const [notes, setNotes] = useState("");
  const customer = useCustomerPicker({ value: customerId, onChange: setCustomerId });
  const vehicle = useVehiclePicker({ value: vehicleId, onChange: setVehicleId });
  const staff = useStaffPicker({
    value: personnelId,
    onChange: (id) => {
      setPersonnelId(id);
      form.clear("staff");
    },
    // Only those who can do the service picked (or anything, when they list none).
    filter: (person) => !serviceId || staffOffersTopic(person, serviceId),
  });
  const { data: catalog } = useRpcQuery(api.catalog.listCatalogItems, {}, { enabled: open });
  const services = useMemo(() => catalog ?? [], [catalog]);
  const eligibleServices = useMemo(
    () => services.filter(isBookableTopic),
    [services],
  );
  const selectedPerson = staff.records.find((person) => person.id === personnelId);
  const location = useLocationPicker({
    value: locationId,
    onChange: (id) => {
      setLocationId(id);
      form.clear("location");
    },
    // With none picked the service takes the staff member's, then the vehicle's location.
    inherited: [selectedPerson?.locationId, vehicle.records.find((record) => record.publicId === vehicleId)?.locationId],
  });
  // The record's own topic stays shown even once it is deactivated or no longer bookable, as a line keeps its item.
  const selectedService = services.find((service) => service.id === serviceId);
  const selected = selectedService ? topicForStaff(selectedService, selectedPerson) : undefined;
  const selectedDuration = selected?.durationMinutes ?? DEFAULT_APPOINTMENT_MINUTES;
  const selectedPrice = selected?.price ?? 0;

  const serviceOptions = useDisplayMemo(() => {
    const offered = eligibleServices.filter((service) => !selectedPerson || staffOffersTopic(selectedPerson, service.id));
    const shown = selectedService && !offered.includes(selectedService) ? [...offered, selectedService] : offered;
    return shown.map((service) => ({
      value: service.id,
      label: service.customName,
      // Marked as ProductPicker marks a line's inactive item: it stays on the record but reads as unavailable.
      description: [formatDuration(topicForStaff(service, selectedPerson).durationMinutes), !isBookableTopic(service) && t("Inactive")]
        .filter(Boolean)
        .join(" · "),
      keywords: [service.customName, service.categoryLabel],
    }));
  }, [eligibleServices, selectedPerson, selectedService]);

  useFormFill(open, [appointment?.publicId, initial?.start], () => {
    const newWorkshopVisit = workshop && !appointment && !initial?.start;
    const start =
      parseDateTimeValue(appointment?.scheduledStart) ?? initial?.start ?? (newWorkshopVisit ? workshopStart(readScheduleSettings({ data: settings }), business.timeZone) : defaultStart(readScheduleSettings({ data: settings }), business.timeZone));
    const duration = appointment?.durationMinutes ?? DEFAULT_APPOINTMENT_MINUTES;
    setCustomerId(appointment?.customerId ?? "");
    setVehicleId(appointment?.vehicleId ?? "");
    setPersonnelId(appointment?.personnelId ?? initial?.personnelId ?? "");
    setLocationId(appointment?.locationId ?? initial?.locationId ?? "");
    setServiceId(appointment?.serviceId ?? "");
    setStartAt(start);
    setEndAt(
      parseDateTimeValue(appointment?.scheduledEnd) ??
        initial?.end ??
        (newWorkshopVisit ? undefined : new Date(start.getTime() + duration * MINUTE_MS)),
    );
    setResource(appointment?.bayLabel ?? "");
    setStatus(appointment?.status ?? DEFAULT_APPOINTMENT_STATUS);
    setLetterLanguage(null);
    setAppointmentType(appointment?.appointmentType ?? "service");
    setNotes(appointment?.notes ?? "");
    form.reset();
  });

  // A new appointment ends when its service does.
  useEffect(() => {
    if (!selectedService || !startAt || appointment) return;
    setEndAt(new Date(startAt.getTime() + selectedDuration * MINUTE_MS));
  }, [appointment, selectedDuration, selectedService, startAt]);

  // A new visit's customer is the vehicle's owner.
  useEffect(() => {
    if (!vehicleId || appointment || customerId) return;
    const owner = vehicle.records.find((candidate) => candidate.publicId === vehicleId)?.customerId;
    if (owner) setCustomerId(owner);
  }, [vehicleId, vehicle.records, appointment, customerId]);

  // Not read while it saves: the appointment just saved would show as a clash with itself.
  const reads = { enabled: open && !submitting };
  const { data: appointments } = useRpcQuery(api.serviceAppointments.listServiceAppointments, {}, reads);
  const { data: rentals } = useRpcQuery(api.rentalAgreements.listRentalAgreements, {}, reads);
  const today = businessToday(business.timeZone);
  const taken = appointmentClashes(
    {
      publicId: appointment?.publicId,
      status,
      vehicleId,
      bayLabel: resource,
      locationId: locationId || location.defaultId,
      scheduledStart: startAt ? toDateTimeValue(startAt) : "",
      scheduledEnd: endAt ? toDateTimeValue(endAt) : null,
      // With no end the service takes the length of the service picked, else the one it had.
      durationMinutes: selectedService ? selectedDuration : (appointment?.durationMinutes ?? selectedDuration),
    },
    { appointments: appointments ?? [], rentals: rentals ?? [] },
    today,
  );
  const visit = (one: ServiceAppointmentRecord) =>
    `${customerOrWalkIn(one.customerName)} (${formatDate(one.scheduledStart, RECORD_DATE_TIME)}${one.scheduledEnd ? ` – ${formatDate(one.scheduledEnd, TIME)}` : ""})`;
  const clash = [
    taken.vehicle.length > 0 && t("This vehicle has another appointment at that time: {{appointments}}.", { appointments: clashList(taken.vehicle, visit) }),
    taken.bay.length > 0 && t("{{resource}} is already taken at that time: {{appointments}}.", { resource: resource.trim(), appointments: clashList(taken.bay, visit) }),
    vehicleClashText(taken, customer.records, today),
  ]
    .filter(Boolean)
    .join(" ");
  const clashId = `${uid}-clash`;

  const sidecarActions: SidecarAction[] = workshop
    ? [customer.quickAdd, vehicle.quickAdd, staff.quickAdd, location.quickAdd]
    : [customer.quickAdd, staff.quickAdd, location.quickAdd];

  // The confirmation of the appointment as saved, for the customer: a PDF, an email draft or a printout.
  const { data: locations } = useRpcQuery(api.locations.listLocations, {}, { enabled: open && Boolean(appointment) });
  const { data: businessProfile } = useRpcQuery(
    api.businessProfile.getBusinessProfile,
    {},
    { enabled: open && Boolean(appointment) },
  );
  const bookedPerson = staff.records.find((person) => person.id === appointment?.personnelId);
  const letterLanguage = chosenLetterLanguage ?? business.documentLanguage;
  const confirmation =
    appointment
      ? appointmentConfirmation({
          appointment,
          topic: services.find((service) => service.id === appointment.serviceId)?.customName,
          staff: bookedPerson ? staffDisplay(bookedPerson, letterLanguage).name : undefined,
          location: locations?.find((location) => location.publicId === appointment.locationId)?.name,
          business: businessProfile?.companyName ?? undefined,
          // The stored customer name is the customer's label (a business's company); the letter greets the person.
          addressee: customer.records.find((record) => record.id === appointment.customerId)?.fullName,
          language: letterLanguage,
          locale: business.documentLocale,
        })
      : null;

  const submit = async () => {
    // The pickers only this form requires; the schema checks the rest.
    const pickers: Partial<Record<ErrorKey, string>> = {
      // The schedule places an appointment by its staff member and service; a workshop visit may have neither.
      service: workshop || serviceId ? undefined : t("Choose a service before saving the appointment."),
      staff: workshop || personnelId ? undefined : t("Choose a staff member before saving the appointment."),
      // An empty location takes the staff member's, else the business default, on the server.
      location: locationId || location.defaultId ? undefined : t("Select location"),
    };

    const selectedCustomer = customer.records.find((record) => record.id === customerId);
    // The contact it was booked with (a walk-in's, a deleted customer's) stays while its customer does.
    const booked = customerId === (appointment?.customerId ?? "") ? appointment : null;
    const data = form.check(serviceAppointmentSchema, {
      vehicleId: vehicleId || null,
      customerId: customerId || null,
      // A customer with no phone or email sends none (the form refuses null).
      customerName: (selectedCustomer ? customerDisplayName(selectedCustomer) : booked?.customerName) ?? undefined,
      customerPhone: selectedCustomer?.phone ?? booked?.customerPhone ?? undefined,
      customerEmail: selectedCustomer?.email ?? booked?.customerEmail ?? undefined,
      personnelId: personnelId || null,
      serviceId: serviceId || null,
      // Without a service the server keeps the appointment's own length.
      durationMinutes: selectedService ? selectedDuration : undefined,
      totalPrice: selectedService ? selectedPrice : undefined,
      scheduledStart: startAt ? toDateTimeValue(startAt) : "",
      scheduledEnd: endAt ? toDateTimeValue(endAt) : undefined,
      bayLabel: resource.trim() || undefined,
      status,
      appointmentType,
      notes: notes.trim() || undefined,
    }, { also: pickers });
    if (!data) return;

    await save(
      async (atVersion) => {
        const saved = await saveServiceAppointment(
          {
            vehicleId: data.vehicleId ?? null,
            customerId: data.customerId ?? null,
            customerName: data.customerName,
            customerPhone: data.customerPhone,
            customerEmail: data.customerEmail,
            personnelId: data.personnelId ?? null,
            serviceId: data.serviceId ?? null,
            durationMinutes: data.durationMinutes,
            totalPrice: data.totalPrice,
            scheduledStart: data.scheduledStart,
            scheduledEnd: data.scheduledEnd,
            bayLabel: data.bayLabel,
            status: data.status,
            appointmentType: data.appointmentType,
            notes: data.notes,
            locationId: locationId || undefined,
          },
          { id: appointment?.publicId, expectedVersion: atVersion ?? appointment?.version },
        );
        recordSavedToast("service_appointment", {
          isNew: !appointment,
          name: saved.customerName,
          link: { to: workshop ? "workshopAppointments" : "appointments" },
        });
        return saved;
      },
      {
        silent: true,
        onSaved: (saved) => {
          onSaved?.(saved);
          onClose();
        },
        onReload: onClose,
      },
    );
  };

  const statusField = (
    <Field>
      <FieldLabel htmlFor={`${uid}-status`}>{t("Status")}</FieldLabel>
      <Select value={status} onValueChange={(value) => setStatus(value as AppointmentStatus)}>
        <SelectTrigger id={`${uid}-status`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectOptions
            options={APPOINTMENT_STATUS.options(
              statusesOutOfReach(APPOINTMENT_MACHINE, APPOINTMENT_STATUSES.values, appointment?.status ?? null),
            )}
          />
        </SelectContent>
      </Select>
    </Field>
  );
  const resourceField = (
    <Field>
      <FieldLabel htmlFor={`${uid}-resource`}>{workshop ? t("Bay / lift") : t("Room / resource")}</FieldLabel>
      <Input
        id={`${uid}-resource`}
        value={resource}
        onChange={(event) => setResource(event.target.value)}
        maxLength={MAX.bayLabel}
        placeholder={workshop ? t("Optional bay or lift") : t("Optional room or resource")}
      />
    </Field>
  );
  const locationField = <EntityPicker {...location.picker} name="location" label={t("Location")} required error={errors.location} />;

  return (
    <>
    <FormDialogShell
      fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="3xl"
      title={dialogWording("service_appointment", !appointment).title}
    >
      <div>
        <FieldSection title={t("Appointment")}>
          {workshop ? (
            <FieldRow>
              <EntityPicker {...vehicle.picker} label={t("Vehicle")} clearable />
              <EntityPicker {...customer.picker} label={t("Customer")} clearable />
              <Field>
                <FieldLabel htmlFor={`${uid}-type`}>{t("Type")}</FieldLabel>
                <Select value={appointmentType} onValueChange={(value) => setAppointmentType(value as AppointmentType)}>
                  <SelectTrigger id={`${uid}-type`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectOptions options={APPOINTMENT_TYPE.options()} />
                  </SelectContent>
                </Select>
              </Field>
              {statusField}
            </FieldRow>
          ) : (
            <>
              <FieldRow>
                <EntityPicker
                  name="service"
                  label={t("Service")}
                  required
                  error={errors.service}
                  options={serviceOptions}
                  value={serviceId}
                  onChange={(value) => {
                    setServiceId(value);
                    form.clear("service");
                  }}
                  placeholder={t("Pick a service")}
                  searchPlaceholder={t("Search services")}
                  emptyLabel={t("No services found")}
                />
                <EntityPicker {...staff.picker} name="staff" label={t("Staff member")} required error={errors.staff} />
              </FieldRow>
              {locationField}
            </>
          )}
        </FieldSection>

        <FieldSection title={t("When")}>
          <FieldRow>
            <DateTimePickerField
              name="scheduledStart"
              label={t("Start time")}
              required
              error={errors.scheduledStart}
              value={startAt ? toDateTimeValue(startAt) : ""}
              onChange={(value) => {
                setStartAt(parseDateTimeValue(value));
                form.clear("scheduledStart");
              }}
              aria-describedby={clash ? clashId : undefined}
            />
            <DateTimePickerField
              label={t("End time")}
              clearable
              value={endAt ? toDateTimeValue(endAt) : ""}
              onChange={(value) => setEndAt(parseDateTimeValue(value))}
              aria-describedby={clash ? clashId : undefined}
            />
          </FieldRow>
          {clash ? <FieldWarning id={clashId} role="status">{clash}</FieldWarning> : null}
        </FieldSection>

        {workshop ? (
          <FieldSection title={t("Workshop")}>
            <FieldRow>
              {resourceField}
              <EntityPicker {...staff.picker} label={t("Technician")} clearable noneLabel={t("Not set")} placeholder={t("Not set")} />
            </FieldRow>
            {locationField}
          </FieldSection>
        ) : (
          <>
            <FieldSection title={t("Customer")}>
              <EntityPicker
                {...customer.picker}
                label={t("Customer")}
                clearable
                noneLabel={walkInLabel()}
                placeholder={walkInLabel()}
              />
            </FieldSection>
            <FieldSection title={t("Details")}>
              <FieldRow>
                {statusField}
                {resourceField}
              </FieldRow>
            </FieldSection>
          </>
        )}

        <NotesSection value={notes} onChange={setNotes} placeholder={t("Add internal notes for the appointment")} />

        {confirmation ? (
          <FieldSection title={t("Confirmation")}>
            <Field>
              <FieldLabel htmlFor={`${uid}-letter-language`}>{t("Document language")}</FieldLabel>
              <DocumentLanguageSelect id={`${uid}-letter-language`} value={letterLanguage} onChange={setLetterLanguage} />
            </Field>
            <DocumentActions label={t("Appointment confirmation")} document={confirmation} />
          </FieldSection>
        ) : null}

        <FormDialogFooter cancel="Cancel" busy={submitting}>
          <SaveButton isNew={!appointment} onClick={() => void submit()} loading={submitting}>
            {dialogWording("service_appointment", !appointment).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
}
