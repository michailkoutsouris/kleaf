import { useEffect, useMemo, useRef, useState } from "react";

import CustomerDialog from "@/components/customers/CustomerDialog";
import PersonnelDialog from "@/components/personnel/PersonnelDialog";
import { LocationDialog } from "@/components/locations/LocationDialog";
import { LocationSelect } from "@/components/locations/LocationSelect";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { DEFAULT_STAFF_COLOR } from "@/components/calendar/calendar-shared";
import { ColorDot } from "@/components/ui/color-dot";
import { Button } from "@/components/ui/button";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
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
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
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

const ANONYMOUS_CUSTOMER_ID = "__anonymous__";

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

function parseLocalDateTime(value?: string): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function toLocalDateTimeString(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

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
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [customerId, setCustomerId] = useState(ANONYMOUS_CUSTOMER_ID);
  const [personnelId, setPersonnelId] = useState("");
  const [extraPersonnel, setExtraPersonnel] = useState<Personnel[]>([]);
  const allPersonnel = useMemo(
    () => [...personnel, ...extraPersonnel.filter((extra) => !personnel.some((person) => person.id === extra.id))],
    [personnel, extraPersonnel],
  );
  const [locationId, setLocationId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [startAt, setStartAt] = useState<Date>();
  const [endAt, setEndAt] = useState<Date>();
  const [resource, setResource] = useState("");
  const [status, setStatus] =
    useState<ServiceAppointmentStatus>("scheduled");
  const [notes, setNotes] = useState("");
  // Shown under a field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<"service" | "staff" | "location" | "start", string>>>({});
  const bodyRef = useRef<HTMLDivElement>(null);
  const clearError = (key: keyof typeof errors) =>
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));

  const allCustomers = useMemo(
    () => [
      ...customers,
      ...extraCustomers.filter(
        (candidate) =>
          !customers.some((customer) => customer.id === candidate.id),
      ),
    ],
    [customers, extraCustomers],
  );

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
  const isAnonymous = customerId === ANONYMOUS_CUSTOMER_ID;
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

  const personnelOptions = useMemo(
    () =>
      allPersonnel
        .filter(
          (person) =>
            person.employmentStatus === "active" &&
            (!serviceId ||
              !person.bookableServiceIds?.length ||
              person.bookableServiceIds.includes(serviceId)),
        )
        .map((person) => ({
          value: person.id,
          label: person.preferredName || person.fullName,
          description: person.department ?? person.officialTitleLabelEn,
          keywords: [person.fullName, person.department ?? ""],
          leftAdornment: (
            <ColorDot color={person.calendarColor || DEFAULT_STAFF_COLOR} className="size-2.5" />
          ),
        })),
    [allPersonnel, serviceId],
  );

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

  const customerOptions = useMemo(
    () => [
      {
        value: ANONYMOUS_CUSTOMER_ID,
        label: t("Anonymous client"),
        description: t("No contact details yet"),
        keywords: [t("Anonymous"), t("Unknown customer")],
      },
      ...allCustomers.map((customer) => ({
        value: customer.id,
        label: customer.full_name,
        description: customer.phone ?? customer.email ?? "",
        keywords: [
          customer.full_name,
          customer.phone ?? "",
          customer.email ?? "",
        ],
      })),
    ],
    [allCustomers],
  );

  // Filled while rendering, keyed on the record: every field mounts with the
  // appointment's own value, and nothing of the last one opened is left behind.
  const [filledFor, setFilledFor] = useState<{ open: boolean; id?: string; start?: Date }>({ open: false });
  if (
    filledFor.open !== open ||
    filledFor.id !== appointment?.publicId ||
    filledFor.start !== initialStart
  ) {
    setFilledFor({ open, id: appointment?.publicId, start: initialStart });
    if (open) {
      const start =
        parseLocalDateTime(appointment?.scheduledStart) ??
        initialStart ??
        defaultStart();
      const duration = appointment?.durationMinutes ?? 30;
      setCustomerId(appointment?.customerPublicId ?? ANONYMOUS_CUSTOMER_ID);
      setPersonnelId(appointment?.personnelPublicId ?? initialPersonnelId ?? "");
      setLocationId(appointment?.locationId ?? initialLocationId ?? "");
      setServiceId(appointment?.servicePublicId ?? "");
      setStartAt(start);
      setEndAt(
        parseLocalDateTime(appointment?.scheduledEnd) ??
          initialEnd ??
          new Date(start.getTime() + duration * 60_000),
      );
      setResource(appointment?.bayLabel ?? "");
      setStatus(appointment?.status ?? "scheduled");
      setNotes(appointment?.notes ?? "");
      setErrors({});
    }
  }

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

  const handleCustomerCreated = (created?: Customer) => {
    if (!created) return;
    setExtraCustomers((current) =>
      current.some((customer) => customer.id === created.id)
        ? current
        : [...current, created],
    );
    setCustomerId(created.id);
  };

  const sidecarActions: SidecarAction[] = [
    {
      id: "customer",
      label: t("New customer"),
      icon: OPERATION_MODULE_ICONS.customers,
      render: ({ close }) => (
        <CustomerDialog open onClose={close} onUpdate={handleCustomerCreated} />
      ),
    },
    {
      id: "personnel",
      label: t("New staff member"),
      icon: OPERATION_MODULE_ICONS.personnel,
      render: ({ close }) => (
        <PersonnelDialog
          open
          onClose={close}
          onSaved={(person) => {
            setExtraPersonnel((prev) => [...prev, person]);
            setPersonnelId(person.id);
            clearError("staff");
          }}
        />
      ),
    },
    {
      id: "location",
      label: t("New location"),
      icon: OPERATION_MODULE_ICONS.locations,
      render: ({ close }) => (
        <LocationDialog
          open
          onClose={close}
          onSaved={(created) => {
            setLocationId(created.publicId);
            close();
          }}
        />
      ),
    },
  ];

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
      location: locationId ? undefined : t("Select location"),
      start: startAt ? undefined : t("Pick a start time for the appointment."),
    };
    setErrors(refused);
    const firstRefused = (["service", "staff", "location", "start"] as const).find((key) => refused[key]);
    if (firstRefused) {
      bodyRef.current?.querySelector<HTMLElement>(`[data-field="${firstRefused}"] button`)?.focus();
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
      scheduledStart: startAt ? toLocalDateTimeString(startAt) : "",
      scheduledEnd: endAt ? toLocalDateTimeString(endAt) : undefined,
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
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => !next && onClose()}
      actions={sidecarActions}
    >
      <FormDialogShell
        contentClassName="max-w-3xl"
        title={appointment ? t("Edit Appointment") : t("Add Appointment")}
      >
        {/* A div, not a form: the location list loads after the dialog opens (AGENTS.md, "Dialogs"). */}
        <div ref={bodyRef}>
          <FieldSection title={t("Appointment")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field data-field="service" data-field-invalid={errors.service ? "true" : undefined}>
                <FieldLabel>
                  {t("Service")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <EntityPicker
                  options={serviceOptions}
                  value={serviceId || undefined}
                  onChange={(value) => {
                    setServiceId(value ?? "");
                    clearError("service");
                  }}
                  placeholder={t("Pick a service")}
                  searchPlaceholder={t("Search services")}
                  emptyLabel={t("No services found")}
                  allowClear={false}
                />
                {errors.service ? <FieldError>{errors.service}</FieldError> : null}
              </Field>
              <Field data-field="staff" data-field-invalid={errors.staff ? "true" : undefined}>
                <FieldLabel>
                  {t("Staff member")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <EntityPicker
                  options={personnelOptions}
                  value={personnelId || undefined}
                  onChange={(value) => {
                    setPersonnelId(value ?? "");
                    clearError("staff");
                  }}
                  placeholder={t("Pick a staff member")}
                  searchPlaceholder={t("Search personnel")}
                  emptyLabel={t("No personnel found")}
                  allowClear={false}
                />
                {errors.staff ? <FieldError>{errors.staff}</FieldError> : null}
              </Field>
            </div>
            <div data-field="location" data-field-invalid={errors.location ? "true" : undefined} className="grid gap-1.5">
              <LocationSelect
                value={locationId}
                onChange={(value) => {
                  setLocationId(value);
                  clearError("location");
                }}
                showQuickAdd={false}
              />
              {errors.location ? <FieldError>{errors.location}</FieldError> : null}
            </div>
          </FieldSection>

          <FieldSection title={t("When")}>
            <div className="grid gap-4 md:grid-cols-2">
              <div data-field="start" data-field-invalid={errors.start ? "true" : undefined} className="grid gap-1.5">
                <DateTimePickerField
                  label={t("Start Time")}
                  required
                  value={startAt}
                  onChange={(value) => {
                    setStartAt(value);
                    clearError("start");
                  }}
                  placeholder={t("Pick date & time")}
                />
                {errors.start ? <FieldError>{errors.start}</FieldError> : null}
              </div>
              <DateTimePickerField
                label={t("End Time")}
                value={endAt}
                onChange={setEndAt}
                placeholder={t("Pick date & time")}
              />
            </div>
          </FieldSection>

          <FieldSection title={t("Customer")}>
            <Field>
              <FieldLabel>{t("Customer")}</FieldLabel>
              <EntityPicker
                options={customerOptions}
                value={customerId}
                onChange={(value) => setCustomerId(value ?? ANONYMOUS_CUSTOMER_ID)}
                placeholder={t("Pick a customer")}
                searchPlaceholder={t("Search customers")}
                emptyLabel={t("No customers found")}
                allowClear={false}
              />
            </Field>
          </FieldSection>

          <FieldSection title={t("Details")}>
            <div className="grid gap-4 md:grid-cols-2">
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
                <FieldLabel htmlFor="appointment-resource">{t("Room / resource")}</FieldLabel>
                <Input
                  id="appointment-resource"
                  value={resource}
                  onChange={(event) => setResource(event.target.value)}
                  placeholder={t("Optional room or resource")}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="appointment-notes">{t("Notes")}</FieldLabel>
              <Textarea
                id="appointment-notes"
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
            <Button type="button" onClick={() => void submit()} loading={submitting}>
              {appointment ? <FloppyDiskIcon /> : <PlusIcon />}
              {appointment ? t("Update Appointment") : t("Add Appointment")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </DialogSidecarHost>
  );
}
