import { useEffect, useMemo, useRef, useState, useId } from "react";

import { useLocationPicker } from "@/components/locations/location-picker";
import { useCustomerPicker } from "@/components/customers/customer-picker";
import { useStaffPicker } from "@/components/personnel/staff-picker";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Button } from "@/components/ui/button";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { Field, FieldLabel, FieldSection, useFieldRegistry, useFormFill } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EntityPicker } from "@/components/ui/entity-picker";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { parseDateTimeValue, toDateTimeValue } from "@/lib/formats";
import { t } from "@/lib/i18n";
import type { Customer, Personnel, StoreCatalogItem } from "@/lib/storage";
import {
  SERVICE_APPOINTMENT_STATUS_VALUES,
  serviceAppointmentSchema,
  validateInput,
} from "@/lib/validation";
import {
  saveServiceAppointment,
  type ServiceAppointmentRecord,
  type ServiceAppointmentStatus,
} from "@/lib/appointments-storage";
import { APPOINTMENT_STATUS_LABELS } from "@/components/appointments/appointment-ui";
import { AppointmentConfirmationActions } from "@/components/appointments/AppointmentConfirmationActions";
import { appointmentConfirmation } from "@/lib/appointment-confirmation";
import type { LocationRecord } from "@/lib/locations-storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";


type Props = {
  open: boolean;
  onClose: () => void;
  appointment?: ServiceAppointmentRecord;
  customers: Customer[];
  personnel: Personnel[];
  services: StoreCatalogItem[];
  initialStart?: Date;
  initialEnd?: Date;
  initialPersonnelId?: string;
  initialLocationId?: string;
  onSaved?: (appointment: ServiceAppointmentRecord) => void;
};

function defaultStart(): Date {
  const next = new Date();
  next.setMinutes(Math.ceil(next.getMinutes() / 15) * 15, 0, 0);
  return next;
}

export default function AppointmentDialog({
  open,
  onClose,
  appointment,
  customers,
  personnel,
  services,
  initialStart,
  initialEnd,
  initialPersonnelId,
  initialLocationId,
  onSaved,
}: Props) {
  const uid = useId();
  const fields = useFieldRegistry();
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);
  // "" is an anonymous client: the picker's none row.
  const [customerId, setCustomerId] = useState("");
  const [personnelId, setPersonnelId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [startAt, setStartAt] = useState<Date>();
  const [endAt, setEndAt] = useState<Date>();
  const [resource, setResource] = useState("");
  const [status, setStatus] =
    useState<ServiceAppointmentStatus>("scheduled");
  const [notes, setNotes] = useState("");
  // Shown under a field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<"service" | "staff" | "location" | "start", string>>>({});
  const clearError = (key: keyof typeof errors) =>
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));


  const customer = useCustomerPicker({ value: customerId, onChange: setCustomerId, records: customers });
  const allCustomers = customer.records;
  const staff = useStaffPicker({
    value: personnelId,
    onChange: (id) => {
      setPersonnelId(id);
      clearError("staff");
    },
    records: personnel,
    // Only those who can do the service picked (or anything, when they list none).
    filter: (person) => !serviceId || !person.bookableServiceIds?.length || person.bookableServiceIds.includes(serviceId),
  });
  const allPersonnel = staff.records;
  const location = useLocationPicker({
    value: locationId,
    onChange: (id) => {
      setLocationId(id);
      clearError("location");
    },
  });

  const eligibleServices = useMemo(
    () =>
      services.filter(
        (service) =>
          service.isActive !== false && service.isPotentialSale !== false,
      ),
    [services],
  );
  const selectedPerson = allPersonnel.find((person) => person.id === personnelId);
  const selectedCustomer = allCustomers.find(
    (customer) => customer.id === customerId,
  );
  const isAnonymous = !customerId;
  const selectedService = eligibleServices.find(
    (service) => service.id === serviceId,
  );
  const selectedServiceOverride = selectedService
    ? selectedPerson?.bookableServiceOverrides?.[selectedService.id]
    : undefined;
  const selectedDuration =
    selectedServiceOverride?.durationMinutes ??
    selectedService?.appointmentDurationMinutes ??
    30;
  const selectedPrice =
    selectedServiceOverride?.price ?? selectedService?.defaultPrice ?? 0;

  const serviceOptions = useMemo(
    () =>
      eligibleServices
        .filter(
          (service) =>
            !selectedPerson?.bookableServiceIds?.length ||
            selectedPerson.bookableServiceIds.includes(service.id),
        )
        .map((service) => ({
          value: service.id,
          label: service.customName,
          description: `${selectedPerson?.bookableServiceOverrides?.[service.id]?.durationMinutes ?? service.appointmentDurationMinutes ?? 30} ${t(
            "minutes",
          )}`,
          keywords: [service.customName, service.categoryLabel],
        })),
    [
      eligibleServices,
      selectedPerson?.bookableServiceIds,
      selectedPerson?.bookableServiceOverrides,
    ],
  );

  useFormFill(open, [appointment?.publicId, initialStart], () => {
    const start =
      parseDateTimeValue(appointment?.scheduledStart) ??
      initialStart ??
      defaultStart();
    const duration = appointment?.durationMinutes ?? 30;
    setCustomerId(appointment?.customerPublicId ?? "");
    setPersonnelId(appointment?.personnelPublicId ?? initialPersonnelId ?? "");
    setLocationId(appointment?.locationId ?? initialLocationId ?? "");
    setServiceId(appointment?.servicePublicId ?? "");
    setStartAt(start);
    setEndAt(
      parseDateTimeValue(appointment?.scheduledEnd) ??
        initialEnd ??
        new Date(start.getTime() + duration * 60_000),
    );
    setResource(appointment?.bayLabel ?? "");
    setStatus(appointment?.status ?? "scheduled");
    setNotes(appointment?.notes ?? "");
    setErrors({});
  });

  useEffect(() => {
    if (locationId || !selectedPerson?.locationId) return;
    setLocationId(selectedPerson.locationId);
  }, [locationId, selectedPerson?.locationId]);

  useEffect(() => {
    if (!selectedService || !startAt || appointment) return;
    setEndAt(
      new Date(
        startAt.getTime() +
          selectedDuration * 60_000,
      ),
    );
  }, [appointment, selectedDuration, selectedService, startAt]);

  const sidecarActions: SidecarAction[] = [customer.quickAdd, staff.quickAdd, location.quickAdd];

  // The confirmation of the appointment as saved, for the customer: a PDF, an email draft or a printout.
  const { data: locations } = useRpcQuery<LocationRecord[]>(api.locations.listLocations, {}, { enabled: open && Boolean(appointment) });
  const { data: businessProfile } = useRpcQuery<{ companyName?: string | null } | null>(
    api.businessProfile.getBusinessProfile,
    {},
    { enabled: open && Boolean(appointment) },
  );
  const bookedPerson = allPersonnel.find((person) => person.id === appointment?.personnelPublicId);
  const confirmation =
    appointment && appointment.source !== "closure"
      ? appointmentConfirmation({
          appointment,
          topic: services.find((service) => service.id === appointment.servicePublicId)?.customName,
          staff: bookedPerson?.preferredName || bookedPerson?.fullName,
          location: locations?.find((location) => location.publicId === appointment.locationId)?.name,
          business: businessProfile?.companyName ?? undefined,
        })
      : null;

  const submit = async () => {
    const refused = {
      service: serviceId ? undefined : t("Choose a service before saving the appointment."),
      staff: personnelId ? undefined : t("Choose a staff member before saving the appointment."),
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

    const validation = validateInput(serviceAppointmentSchema, {
      customerId: isAnonymous
        ? null
        : selectedCustomer?.id ?? appointment?.customerPublicId ?? null,
      customerName: isAnonymous
        ? undefined
        : selectedCustomer?.full_name ?? appointment?.customerName,
      customerPhone: isAnonymous
        ? undefined
        : selectedCustomer?.phone ?? appointment?.customerPhone,
      customerEmail: isAnonymous
        ? undefined
        : selectedCustomer?.email ?? appointment?.customerEmail,
      personnelId,
      serviceId,
      durationMinutes: selectedDuration,
      totalPrice: selectedPrice,
      scheduledStart: startAt ? toDateTimeValue(startAt) : "",
      scheduledEnd: endAt ? toDateTimeValue(endAt) : undefined,
      bayLabel: resource.trim() || undefined,
      status,
      appointmentType: "service",
      notes: notes.trim() || undefined,
    });
    if (!validation.success || !validation.data) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    try {
      const saved = await saveServiceAppointment(
        {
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
          status: validation.data.status,
          appointmentType: "service",
          notes: validation.data.notes,
          locationId,
        },
        {
          id: appointment?.publicId,
          expectedVersion: appointment?.version,
        },
      );
      toast({
        title: t("Changes saved"),
        description: appointment
          ? t("The appointment was updated.")
          : t("The appointment was added to the schedule."),
          actions: [toastLinks.appointments()],
      });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        // A double booking or a staff member's time off comes back as one of the server's own sentences.
        description:
          error instanceof Error ? t(error.message) : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormDialogShell fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="3xl"
      title={appointment ? t("Edit Appointment") : t("Add Appointment")}
    >
      <div>
        <FieldSection title={t("Appointment")}>
          <div className="grid gap-4 grid-cols-2">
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
          </div>
          <EntityPicker {...location.picker} name="location" label={t("Location")} required error={errors.location} />
        </FieldSection>

        <FieldSection title={t("When")}>
          <div className="grid gap-4 grid-cols-2">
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
              value={endAt ? toDateTimeValue(endAt) : ""}
              onChange={(value) => setEndAt(parseDateTimeValue(value))}
            />
          </div>
        </FieldSection>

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
          <div className="grid gap-4 grid-cols-2">
            <Field>
              <FieldLabel>{t("Status")}</FieldLabel>
              <Select
                value={status}
                onValueChange={(value) => setStatus(value as ServiceAppointmentStatus)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SERVICE_APPOINTMENT_STATUS_VALUES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(APPOINTMENT_STATUS_LABELS[value])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-appointment-resource`}>{t("Room / resource")}</FieldLabel>
              <Input
                id={`${uid}-appointment-resource`}
                value={resource}
                onChange={(event) => setResource(event.target.value)}
                placeholder={t("Optional room or resource")}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`${uid}-appointment-notes`}>{t("Notes")}</FieldLabel>
            <Textarea
              id={`${uid}-appointment-notes`}
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={t("Add internal notes for the appointment")}
              maxLength={2000}
            />
          </Field>
        </FieldSection>

        {confirmation ? (
          <FieldSection title={t("Confirmation")}>
            <AppointmentConfirmationActions confirmation={confirmation} />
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
