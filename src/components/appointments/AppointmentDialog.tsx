import { useEffect, useMemo, useState, useId } from "react";

import { useLocationPicker } from "@/components/locations/location-picker";
import { useCustomerPicker } from "@/components/customers/customer-picker";
import { useStaffPicker } from "@/components/personnel/staff-picker";
import { useVehiclePicker } from "@/components/vehicles/vehicle-picker";
import { type SidecarAction } from "@/components/ui/dialog-sidecar";
import { Button } from "@/components/ui/button";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { Field, FieldLabel, FieldRow, FieldSection, NotesSection, useFieldRegistry, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EntityPicker } from "@/components/ui/entity-picker";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { parseDateTimeValue, toDateTimeValue } from "@/lib/formats";
import { staffDisplay } from "@/components/personnel/personnel-ui";
import { t, useLanguage } from "@/lib/i18n";
import type { StoreCatalogItem } from "@/lib/catalog-storage";
import { serviceAppointmentSchema, validateInput } from "@/lib/validation";
import {
  saveServiceAppointment,
  type ServiceAppointmentRecord,
  type ServiceAppointmentStatus,
  type ServiceAppointmentType,
} from "@/lib/appointments-storage";
import { APPOINTMENT_STATUS, APPOINTMENT_TYPE } from "@/components/appointments/appointment-ui";
import { DocumentActions } from "@/components/documents/DocumentActions";
import { appointmentConfirmation } from "@/lib/appointment-confirmation";
import type { LocationRecord } from "@/lib/locations-storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { customerDisplayName } from "@/shared/customer-name";

type Props = {
  open: boolean;
  onClose: () => void;
  appointment?: ServiceAppointmentRecord;
  /**
   * Opened from Vehicles: the visit's vehicle, workshop type and technician
   * are shown, and the service and staff member (which the schedule needs)
   * are optional and kept as they are. Every field is saved either way, so
   * neither place resets what only the other shows.
   */
  workshop?: boolean;
  /** The bookable services, for the service picker on the schedule. */
  services?: StoreCatalogItem[];
  /** Where a new appointment starts: the schedule slot it was opened from. */
  initial?: { start?: Date; end?: Date; personnelId?: string; locationId?: string };
  onSaved?: (appointment: ServiceAppointmentRecord) => void;
};

function defaultStart(): Date {
  const next = new Date();
  next.setMinutes(Math.ceil(next.getMinutes() / 15) * 15, 0, 0);
  return next;
}

/** A workshop visit is booked ahead: tomorrow at 09:00, with no end until one is set. */
function workshopStart(): Date {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  return tomorrow;
}

type ErrorKey = "service" | "staff" | "location" | "start";

/** THE service appointment dialog: one form for the Appointments schedule and the Vehicles workshop. */
export default function AppointmentDialog({ open, onClose, appointment, workshop = false, services = [], initial, onSaved }: Props) {
  const language = useLanguage();
  const uid = useId();
  const fields = useFieldRegistry();
  const [submitting, setSubmitting] = useState(false);
  // "" is an anonymous client: the picker's none row.
  const [customerId, setCustomerId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [personnelId, setPersonnelId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [startAt, setStartAt] = useState<Date>();
  const [endAt, setEndAt] = useState<Date>();
  const [resource, setResource] = useState("");
  const [technicianName, setTechnicianName] = useState("");
  const [status, setStatus] = useState<ServiceAppointmentStatus>("scheduled");
  const [appointmentType, setAppointmentType] = useState<ServiceAppointmentType>("service");
  const [notes, setNotes] = useState("");
  // Shown under a field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({});
  const clearError = (key: ErrorKey) => setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));

  const customer = useCustomerPicker({ value: customerId, onChange: setCustomerId });
  const vehicle = useVehiclePicker({ value: vehicleId, onChange: setVehicleId });
  const staff = useStaffPicker({
    value: personnelId,
    onChange: (id) => {
      setPersonnelId(id);
      clearError("staff");
    },
    // Only those who can do the service picked (or anything, when they list none).
    filter: (person) => !serviceId || !person.bookableServiceIds?.length || person.bookableServiceIds.includes(serviceId),
  });
  const location = useLocationPicker({
    value: locationId,
    onChange: (id) => {
      setLocationId(id);
      clearError("location");
    },
  });

  const eligibleServices = useMemo(
    () => services.filter((service) => service.isActive !== false && service.isAppointmentTopic !== false),
    [services],
  );
  const selectedPerson = staff.records.find((person) => person.id === personnelId);
  const selectedService = eligibleServices.find((service) => service.id === serviceId);
  const selectedServiceOverride = selectedService ? selectedPerson?.bookableServiceOverrides?.[selectedService.id] : undefined;
  const selectedDuration = selectedServiceOverride?.durationMinutes ?? selectedService?.appointmentDurationMinutes ?? 30;
  const selectedPrice = selectedServiceOverride?.price ?? selectedService?.defaultPrice ?? 0;

  const serviceOptions = useMemo(
    () =>
      eligibleServices
        .filter((service) => !selectedPerson?.bookableServiceIds?.length || selectedPerson.bookableServiceIds.includes(service.id))
        .map((service) => ({
          value: service.id,
          label: service.customName,
          description: `${selectedPerson?.bookableServiceOverrides?.[service.id]?.durationMinutes ?? service.appointmentDurationMinutes ?? 30} ${t(
            "minutes",
          )}`,
          keywords: [service.customName, service.categoryLabel],
        })),
    [eligibleServices, selectedPerson?.bookableServiceIds, selectedPerson?.bookableServiceOverrides, language],
  );

  useFormFill(open, [appointment?.publicId, initial?.start], () => {
    const newWorkshopVisit = workshop && !appointment && !initial;
    const start =
      parseDateTimeValue(appointment?.scheduledStart) ?? initial?.start ?? (newWorkshopVisit ? workshopStart() : defaultStart());
    const duration = appointment?.durationMinutes ?? 30;
    setCustomerId(appointment?.customerId ?? "");
    setVehicleId(appointment?.vehicleId ?? "");
    setPersonnelId(appointment?.personnelPublicId ?? initial?.personnelId ?? "");
    setLocationId(appointment?.locationId ?? initial?.locationId ?? "");
    setServiceId(appointment?.servicePublicId ?? "");
    setStartAt(start);
    setEndAt(
      parseDateTimeValue(appointment?.scheduledEnd) ??
        initial?.end ??
        (newWorkshopVisit ? undefined : new Date(start.getTime() + duration * 60_000)),
    );
    setResource(appointment?.bayLabel ?? "");
    setTechnicianName(appointment?.assignedTechnicianName ?? "");
    setStatus(appointment?.status ?? "scheduled");
    setAppointmentType(appointment?.appointmentType ?? "service");
    setNotes(appointment?.notes ?? "");
    setErrors({});
  });

  // The staff member's location, when none is picked yet.
  useEffect(() => {
    if (locationId || !selectedPerson?.locationId) return;
    setLocationId(selectedPerson.locationId);
  }, [locationId, selectedPerson?.locationId]);

  // A new appointment ends when its service does.
  useEffect(() => {
    if (!selectedService || !startAt || appointment) return;
    setEndAt(new Date(startAt.getTime() + selectedDuration * 60_000));
  }, [appointment, selectedDuration, selectedService, startAt]);

  // A new visit's customer is the vehicle's owner.
  useEffect(() => {
    if (!vehicleId || appointment || customerId) return;
    const owner = vehicle.records.find((candidate) => candidate.publicId === vehicleId)?.customerId;
    if (owner) setCustomerId(owner);
  }, [vehicleId, vehicle.records, appointment, customerId]);

  const sidecarActions: SidecarAction[] = workshop
    ? [customer.quickAdd, vehicle.quickAdd, location.quickAdd]
    : [customer.quickAdd, staff.quickAdd, location.quickAdd];

  // The confirmation of the appointment as saved, for the customer: a PDF, an email draft or a printout.
  const { data: locations } = useRpcQuery<LocationRecord[]>(api.locations.listLocations, {}, { enabled: open && Boolean(appointment) });
  const { data: businessProfile } = useRpcQuery<{ companyName?: string | null } | null>(
    api.businessProfile.getBusinessProfile,
    {},
    { enabled: open && Boolean(appointment) },
  );
  const bookedPerson = staff.records.find((person) => person.id === appointment?.personnelPublicId);
  const confirmation =
    appointment && appointment.source !== "closure"
      ? appointmentConfirmation({
          appointment,
          topic: services.find((service) => service.id === appointment.servicePublicId)?.customName,
          staff: bookedPerson ? staffDisplay(bookedPerson, language).name : undefined,
          location: locations?.find((location) => location.publicId === appointment.locationId)?.name,
          business: businessProfile?.companyName ?? undefined,
          // The stored customer name is the customer's label (a business's company); the letter greets the person.
          addressee: customer.records.find((record) => record.id === appointment.customerId)?.fullName,
        })
      : null;

  const submit = async () => {
    const refused: Partial<Record<ErrorKey, string>> = {
      // The schedule places an appointment by its staff member and service; a workshop visit may have neither.
      service: workshop || serviceId ? undefined : t("Choose a service before saving the appointment."),
      staff: workshop || personnelId ? undefined : t("Choose a staff member before saving the appointment."),
      // An empty location takes the staff member's, else the business default, on the server.
      location: locationId || location.defaultId ? undefined : t("Select location"),
      start: startAt ? undefined : t("Pick a start time for the appointment."),
    };
    setErrors(refused);
    const firstRefused = (["service", "staff", "location", "start"] as const).find((key) => refused[key]);
    if (firstRefused) {
      fields.focus(firstRefused);
      return;
    }

    const selectedCustomer = customer.records.find((record) => record.id === customerId);
    const validation = validateInput(serviceAppointmentSchema, {
      vehicleId: vehicleId || null,
      customerId: customerId || null,
      customerName: customerId ? (selectedCustomer ? customerDisplayName(selectedCustomer) : appointment?.customerName) : undefined,
      customerPhone: customerId ? selectedCustomer?.phone ?? appointment?.customerPhone : undefined,
      customerEmail: customerId ? selectedCustomer?.email ?? appointment?.customerEmail : undefined,
      personnelId: personnelId || null,
      serviceId: serviceId || null,
      // Without a service the server keeps the appointment's own length.
      durationMinutes: selectedService ? selectedDuration : undefined,
      totalPrice: selectedService ? selectedPrice : undefined,
      scheduledStart: startAt ? toDateTimeValue(startAt) : "",
      scheduledEnd: endAt ? toDateTimeValue(endAt) : undefined,
      bayLabel: resource.trim() || undefined,
      assignedTechnicianName: technicianName.trim() || undefined,
      status,
      appointmentType,
      notes: notes.trim() || undefined,
    });
    if (!validation.success || !validation.data) {
      toast({ title: t("Couldn't save changes"), description: validation.error, variant: "destructive" });
      return;
    }

    setSubmitting(true);
    try {
      const saved = await saveServiceAppointment(
        {
          vehicleId: validation.data.vehicleId ?? null,
          customerId: validation.data.customerId ?? null,
          customerName: validation.data.customerName,
          customerPhone: validation.data.customerPhone,
          customerEmail: validation.data.customerEmail,
          personnelId: validation.data.personnelId ?? null,
          serviceId: validation.data.serviceId ?? null,
          durationMinutes: validation.data.durationMinutes,
          totalPrice: validation.data.totalPrice,
          scheduledStart: validation.data.scheduledStart,
          scheduledEnd: validation.data.scheduledEnd,
          bayLabel: validation.data.bayLabel,
          assignedTechnicianName: validation.data.assignedTechnicianName,
          status: validation.data.status,
          appointmentType: validation.data.appointmentType,
          notes: validation.data.notes,
          locationId: locationId || undefined,
        },
        { id: appointment?.publicId, expectedVersion: appointment?.version },
      );
      toast({
        title: t("Changes saved"),
        description: appointment ? t("The appointment was updated.") : t("The appointment was added to the schedule."),
        actions: [workshop ? toastLinks.vehicleTab("appointments") : toastLinks.appointments()],
      });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        // A double booking or a staff member's time off comes back as one of the server's own sentences.
        description: error instanceof Error ? t(error.message) : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const statusField = (
    <Field>
      <FieldLabel htmlFor={`${uid}-status`}>{t("Status")}</FieldLabel>
      <Select value={status} onValueChange={(value) => setStatus(value as ServiceAppointmentStatus)}>
        <SelectTrigger id={`${uid}-status`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectOptions options={APPOINTMENT_STATUS.options()} />
        </SelectContent>
      </Select>
    </Field>
  );
  const resourceField = (
    <Field>
      <FieldLabel htmlFor={`${uid}-resource`}>{workshop ? t("Bay / Lift") : t("Room / resource")}</FieldLabel>
      <Input
        id={`${uid}-resource`}
        value={resource}
        onChange={(event) => setResource(event.target.value)}
        maxLength={60}
        placeholder={workshop ? t("Optional bay or lift") : t("Optional room or resource")}
      />
    </Field>
  );
  const locationField = <EntityPicker {...location.picker} name="location" label={t("Location")} required error={errors.location} />;

  return (
    <FormDialogShell
      fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="3xl"
      title={appointment ? t("Edit Appointment") : t("Add Appointment")}
    >
      <div>
        <FieldSection title={t("Appointment")}>
          {workshop ? (
            <FieldRow>
              <EntityPicker {...vehicle.picker} label={t("Vehicle")} clearable />
              <EntityPicker {...customer.picker} label={t("Customer")} clearable />
              <Field>
                <FieldLabel htmlFor={`${uid}-type`}>{t("Type")}</FieldLabel>
                <Select value={appointmentType} onValueChange={(value) => setAppointmentType(value as ServiceAppointmentType)}>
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
                    clearError("service");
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
              name="start"
              label={t("Start Time")}
              required
              error={errors.start}
              value={startAt ? toDateTimeValue(startAt) : ""}
              onChange={(value) => {
                setStartAt(parseDateTimeValue(value));
                clearError("start");
              }}
            />
            <DateTimePickerField
              label={t("End Time")}
              clearable
              value={endAt ? toDateTimeValue(endAt) : ""}
              onChange={(value) => setEndAt(parseDateTimeValue(value))}
            />
          </FieldRow>
        </FieldSection>

        {workshop ? (
          <FieldSection title={t("Workshop")}>
            <FieldRow>
              {resourceField}
              <Field>
                <FieldLabel htmlFor={`${uid}-technician`}>{t("Technician")}</FieldLabel>
                <Input
                  id={`${uid}-technician`}
                  value={technicianName}
                  onChange={(event) => setTechnicianName(event.target.value)}
                  maxLength={200}
                  placeholder={t("Technician name")}
                />
              </Field>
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
                noneLabel={t("Anonymous client")}
                placeholder={t("Anonymous client")}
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
            <DocumentActions label={confirmation.title} document={confirmation} />
          </FieldSection>
        ) : null}

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button type="submit" onClick={() => void submit()} loading={submitting}>
            {appointment ? <FloppyDiskIcon /> : <PlusIcon />}
            {appointment ? t("Update Appointment") : t("Add Appointment")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
}
