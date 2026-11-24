import { useEffect, useMemo, useState } from "react";

import CustomerDialog from "@/components/customers/CustomerDialog";
import { LocationDialog } from "@/components/locations/LocationDialog";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Button } from "@/components/ui/button";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Plus, Save, X } from "@/components/ui/phosphor-icons";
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
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import type { Customer, Personnel, StoreCatalogItem } from "@/lib/storage";
import {
  SERVICE_APPOINTMENT_STATUS_VALUES,
  serviceAppointmentSchema,
  validateInput,
} from "@/lib/validation";
import {
  sendServiceAppointmentConfirmation,
  saveServiceAppointment,
  type ServiceAppointmentRecord,
  type ServiceAppointmentStatus,
} from "@/lib/appointments-storage";
import { APPOINTMENT_STATUS_LABELS } from "@/components/appointments/appointment-ui";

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
  const [sendConfirmationEmail, setSendConfirmationEmail] = useState(true);
  const [personnelId, setPersonnelId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [startAt, setStartAt] = useState<Date>();
  const [endAt, setEndAt] = useState<Date>();
  const [resource, setResource] = useState("");
  const [status, setStatus] =
    useState<ServiceAppointmentStatus>("scheduled");
  const [notes, setNotes] = useState("");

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
  const selectedPerson = personnel.find((person) => person.id === personnelId);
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
      personnel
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
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: person.calendarColor || "#3b82f6" }}
              aria-hidden="true"
            />
          ),
        })),
    [personnel, serviceId],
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
        description: t("No contact details or confirmation email"),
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

  useEffect(() => {
    if (!open) return;
    const start =
      parseLocalDateTime(appointment?.scheduledStart) ??
      initialStart ??
      defaultStart();
    const duration = appointment?.durationMinutes ?? 30;
    setCustomerId(
      appointment?.customerPublicId ?? ANONYMOUS_CUSTOMER_ID,
    );
    setSendConfirmationEmail(!appointment);
    setPersonnelId(
      appointment?.personnelPublicId ?? initialPersonnelId ?? "",
    );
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
  }, [
    appointment,
    initialEnd,
    initialLocationId,
    initialPersonnelId,
    initialStart,
    open,
  ]);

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

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!serviceId || !personnelId || !locationId) {
      toast({
        title: t("Couldn't save changes"),
        description: !serviceId
          ? t("Choose a service before saving the appointment.")
          : !personnelId
            ? t("Choose a staff member before saving the appointment.")
            : t("Select location"),
        variant: "destructive",
      });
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
      let confirmationState: "none" | "sent" | "skipped" | "failed" =
        "none";
      if (
        !appointment &&
        sendConfirmationEmail &&
        !isAnonymous &&
        selectedCustomer?.email
      ) {
        try {
          const result = await sendServiceAppointmentConfirmation(saved.publicId);
          confirmationState = result.sent ? "sent" : "skipped";
        } catch {
          confirmationState = "failed";
        }
      }
      toast({
        title:
          confirmationState === "failed"
            ? t("Appointment saved")
            : t("Changes saved"),
        description:
          confirmationState === "sent"
            ? t(
                "The appointment was saved and the confirmation email was sent.",
              )
            : confirmationState === "skipped"
              ? t(
                  "The appointment was saved, but outbound email is not configured.",
                )
              : confirmationState === "failed"
                ? t(
                    "The appointment was saved, but the confirmation email could not be sent.",
                  )
                : appointment
                  ? t("The appointment was updated.")
                  : t("The appointment was added to the schedule."),
        variant: confirmationState === "failed" ? "destructive" : undefined,
      });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error ? error.message : t("Failed to update item"),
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
        module="appointments"
        contentClassName="max-w-3xl"
        title={appointment ? t("Edit Appointment") : t("Add Appointment")}
      >
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid gap-4 py-2 md:grid-cols-2">
            <Field>
              <FieldLabel>{t("Service")}</FieldLabel>
              <EntityPicker
                options={serviceOptions}
                value={serviceId || undefined}
                onChange={(value) => setServiceId(value ?? "")}
                placeholder={t("Pick a service")}
                searchPlaceholder={t("Search services")}
                emptyLabel={t("No services found")}
                allowClear={false}
              />
            </Field>
            <Field>
              <FieldLabel>{t("Staff member")}</FieldLabel>
              <EntityPicker
                options={personnelOptions}
                value={personnelId || undefined}
                onChange={(value) => setPersonnelId(value ?? "")}
                placeholder={t("Pick a staff member")}
                searchPlaceholder={t("Search personnel")}
                emptyLabel={t("No personnel found")}
                allowClear={false}
              />
            </Field>
            <div className="md:col-span-2">
              <LocationSelect
                value={locationId}
                onChange={setLocationId}
                showQuickAdd={false}
              />
            </div>
            <DateTimePickerField
              label={t("Start Time")}
              required
              value={startAt}
              onChange={setStartAt}
              placeholder={t("Pick date & time")}
            />
            <DateTimePickerField
              label={t("End Time")}
              value={endAt}
              onChange={setEndAt}
              placeholder={t("Pick date & time")}
            />

            <Field className="md:col-span-2">
              <FieldLabel>{t("Customer")}</FieldLabel>
              <EntityPicker
                options={customerOptions}
                value={customerId}
                onChange={(value) =>
                  setCustomerId(value ?? ANONYMOUS_CUSTOMER_ID)
                }
                placeholder={t("Pick a customer")}
                searchPlaceholder={t("Search customers")}
                emptyLabel={t("No customers found")}
                allowClear={false}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="appointment-resource">
                {t("Room / resource")}
              </FieldLabel>
              <Input
                id="appointment-resource"
                value={resource}
                onChange={(event) => setResource(event.target.value)}
                placeholder={t("Optional room or resource")}
              />
            </Field>
            <Field>
              <FieldLabel>{t("Status")}</FieldLabel>
              <Select
                value={status}
                onValueChange={(value) =>
                  setStatus(value as ServiceAppointmentStatus)
                }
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
            {!appointment ? (
              <div className="md:col-span-2 flex items-start gap-3 rounded-lg border border-border bg-secondary/30 p-3">
                <Checkbox
                  id="appointment-send-confirmation"
                  checked={sendConfirmationEmail}
                  disabled={isAnonymous || !selectedCustomer?.email}
                  onCheckedChange={(checked) =>
                    setSendConfirmationEmail(checked === true)
                  }
                />
                <div className="min-w-0 space-y-1">
                  <FieldLabel
                    htmlFor="appointment-send-confirmation"
                    className="cursor-pointer"
                  >
                    {t("Send confirmation email to the client")}
                  </FieldLabel>
                  <p className="text-xs text-muted-foreground">
                    {isAnonymous
                      ? t(
                          "Confirmation email is unavailable for anonymous appointments.",
                        )
                      : !selectedCustomer?.email
                        ? t("This customer has no email address.")
                        : selectedCustomer.email}
                  </p>
                </div>
              </div>
            ) : null}
            <Field className="md:col-span-2">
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
          </div>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <X />
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {appointment ? <Save /> : <Plus />}
              {submitting
                ? t("Saving...")
                : appointment
                  ? t("Update Appointment")
                  : t("Add Appointment")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </DialogSidecarHost>
  );
}
