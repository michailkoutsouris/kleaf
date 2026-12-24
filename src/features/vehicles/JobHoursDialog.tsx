import { useId, useMemo, useState, type FormEvent } from "react";

import { DatePickerField } from "@/components/ui/date-picker-field";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input, NumberInput } from "@/components/ui/input";
import { LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { useBusiness } from "@/context/BusinessContext";
import { useStaffPicker } from "@/features/personnel/staff-picker";
import { useEventCallback } from "@/hooks/use-event-callback";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useSave } from "@/hooks/use-save";
import { errorText } from "@/lib/errors";
import { afterBusinessToday, businessToday, formatDate, formatHours, RECORD_DATE } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording, pickerWording, RECORD_WORDING } from "@/lib/record-wording";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { maxLengths } from "@/lib/validation";
import { JOB_HOURS } from "@/shared/field-limits";
import { roundQuantity } from "@/shared/rounding";
import { vehicleHeadline } from "@/shared/vehicle-label";
import { jobHoursSchema } from "./form-schemas";
import { JobHoursTable, sumHours } from "./JobHoursTable";
import { useVehicleLookup, vehicleSearchFields } from "./vehicle-columns";
import { saveJobHours, type JobHoursRecord, type RepairOrderRecord, type VehicleRecord } from "./vehicles-storage";

const MAX = maxLengths(jobHoursSchema);
const NO_ORDERS: RepairOrderRecord[] = [];

/** The hours an order bills: its labour lines' quantities. */
const billedHours = (order: RepairOrderRecord) =>
  roundQuantity(order.items.reduce((sum, line) => sum + (line.lineType === "labor" ? line.quantity : 0), 0));

interface JobHoursDialogProps {
  open: boolean;
  onClose: () => void;
  vehicles: VehicleRecord[];
  /** The entry to correct, from the list of every order's hours; none: a new one. */
  entry?: JobHoursRecord;
  /** The orders a new entry can be for. */
  orders?: RepairOrderRecord[];
  /** Opened from this order: its hours are listed beside what it bills, and each is recorded, corrected and deleted here. */
  order?: RepairOrderRecord;
}

/** Hours worked on a repair order: one entry of any order, or all of one order's. */
export function JobHoursDialog({ open, onClose, vehicles, entry, orders = NO_ORDERS, order }: JobHoursDialogProps) {
  const uid = useId();
  const { timeZone } = useBusiness();
  const form = useFormErrors<"repairOrderId" | "personnelId" | "date" | "hours">();
  const { errors } = form;
  const { saving, save, conflictDialog } = useSave();
  const [editing, setEditing] = useState<JobHoursRecord | undefined>();
  const [orderId, setOrderId] = useState("");
  const [pickedId, setPickedId] = useState("");
  const [date, setDate] = useState("");
  const [hours, setHours] = useState("");
  const [notes, setNotes] = useState("");

  /** The form for `next`, or for a new entry: today, by the order's technician. */
  const fill = (next?: JobHoursRecord) => {
    setEditing(next);
    setOrderId(next?.repairOrderId ?? order?.publicId ?? "");
    setPickedId(next?.personnelId ?? "");
    setDate(next?.date ?? businessToday(timeZone));
    setHours(next ? String(next.hours) : "");
    setNotes(next?.notes ?? "");
    form.reset();
  };
  useFormFill(open, [entry, order?.publicId], () => fill(entry));
  const edit = useEventCallback(fill);

  const technicianOf = (id: string) => (order ?? orders.find((one) => one.publicId === id))?.technicianId ?? "";
  // The order's technician until somebody is picked, so another order brings its own.
  const personId = pickedId || technicianOf(orderId);
  const staff = useStaffPicker({
    value: personId,
    onChange: (id) => {
      setPickedId(id);
      form.clear("personnelId");
    },
  });
  const vehiclesByPublicId = useVehicleLookup(vehicles);
  const orderOptions = useMemo(
    () =>
      orders
        .filter((one) => one.status !== "cancelled" || one.publicId === entry?.repairOrderId)
        .map((one) => {
          const vehicle = vehiclesByPublicId.get(one.vehicleId);
          return {
            value: one.publicId,
            label: (vehicle && vehicleHeadline(vehicle)) || one.publicId,
            description: [vehicle?.licensePlate, one.publicId, one.complaint].filter(Boolean).join(" · "),
            keywords: [one.publicId, one.complaint, ...vehicleSearchFields(vehiclesByPublicId, one)].filter((word): word is string => Boolean(word)),
          };
        }),
    [orders, vehiclesByPublicId, entry?.repairOrderId],
  );

  const read = useRpcQuery(api.repairOrders.listJobHours, { repairOrderId: order?.publicId }, { enabled: open && order !== undefined });
  const vehicle = order && vehiclesByPublicId.get(order.vehicleId);
  // A cancelled order takes no more hours; what it has is still shown, and can be deleted.
  const canEnter = order?.status !== "cancelled";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // An order can name a technician who is no longer on file: someone else is picked then.
    const personnelId = staff.records.some((person) => person.id === personId) ? personId : "";
    const data = form.check(jobHoursSchema, { repairOrderId: orderId, personnelId, date, hours, notes: notes.trim() });
    if (!data) return;
    await save(
      async (atVersion) => {
        const saved = await saveJobHours({ ...data, id: editing?.id, expectedVersion: atVersion ?? editing?.version });
        const name = staff.picker.options.find((person) => person.value === personnelId)?.label;
        recordSavedToast("job_hours", { isNew: !editing, name: `${name} · ${formatDate(saved.date, RECORD_DATE)}` });
      },
      { silent: true, onSaved: () => (order ? fill() : onClose()), onReload: onClose },
    );
  };

  const fields = (
    <>
      {order ? null : (
        <EntityPicker
          options={orderOptions}
          value={orderId}
          onChange={(id) => {
            setOrderId(id);
            form.clear("repairOrderId");
            if (technicianOf(id)) form.clear("personnelId");
          }}
          {...pickerWording("repair_order", orderOptions.length > 0)}
          id={`${uid}-hours-order`}
          name="repairOrderId"
          label={t("Repair order")}
          required
          error={errors.repairOrderId}
        />
      )}
      <FieldRow>
        <EntityPicker {...staff.picker} id={`${uid}-hours-person`} name="personnelId" label={t("Person")} required error={errors.personnelId} />
        <DatePickerField
          name="date"
          label={t("Date")}
          required
          error={errors.date}
          value={date}
          onChange={(value) => {
            setDate(value);
            form.clear("date");
          }}
          disabledDates={afterBusinessToday(timeZone)}
        />
      </FieldRow>
      <FieldRow>
        <Field name="hours">
          <FieldLabel htmlFor={`${uid}-hours`} required>
            {t("Hours")}
          </FieldLabel>
          <NumberInput
            id={`${uid}-hours`}
            inputMode="decimal"
            min={JOB_HOURS.min}
            max={JOB_HOURS.max}
            step={JOB_HOURS.min}
            value={hours}
            onChange={(event) => {
              setHours(event.target.value);
              form.clear("hours");
            }}
            aria-required="true"
            aria-invalid={errors.hours ? true : undefined}
            aria-describedby={errors.hours ? `${uid}-hours-error` : undefined}
          />
          {errors.hours ? <FieldError id={`${uid}-hours-error`}>{errors.hours}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${uid}-hours-notes`}>{t("Notes")}</FieldLabel>
          <Input id={`${uid}-hours-notes`} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={MAX.notes} />
        </Field>
      </FieldRow>
    </>
  );

  return (
    <>
      <FormDialogShell
        fields={form.fields}
        open={open}
        onClose={onClose}
        onBack={order && editing ? () => fill() : undefined}
        title={order ? t("Job hours") : dialogWording("job_hours", !editing).title}
        description={order ? [order.publicId, vehicle && vehicleHeadline(vehicle)].filter(Boolean).join(" · ") : undefined}
        size={order ? "2xl" : "lg"}
      >
        {order ? (
          <div>
            <FieldSection title={t("Hours")} stacked>
              <JobHoursTable
                related
                entries={read.data}
                vehicles={vehicles}
                error={read.error ? errorText(read.error) : undefined}
                onRetry={() => void read.refetch()}
                onEdit={canEnter ? edit : undefined}
                onDeleted={(gone) => {
                  if (gone.id === editing?.id) fill();
                }}
                emptyLabel={t("No hours recorded on this order yet")}
              />
              <LineItemTotals>
                <LineItemTotalRow label={t("Worked hours")} value={formatHours(sumHours(read.data ?? []))} />
                <LineItemTotalRow label={t("Billed hours")} value={formatHours(billedHours(order))} />
              </LineItemTotals>
            </FieldSection>
            {canEnter ? (
              <FieldSection title={t(editing ? RECORD_WORDING.job_hours.edit : RECORD_WORDING.job_hours.add)} stacked>
                {fields}
              </FieldSection>
            ) : null}
          </div>
        ) : (
          <div className="grid gap-4">{fields}</div>
        )}
        <FormDialogFooter cancel={order && !editing ? "Close" : "Cancel"} onCancel={order && editing ? () => fill() : onClose} busy={saving}>
          {canEnter ? (
            <SaveButton isNew={!editing} onClick={submit} loading={saving}>
              {dialogWording("job_hours", !editing).save}
            </SaveButton>
          ) : null}
        </FormDialogFooter>
      </FormDialogShell>
      {conflictDialog}
    </>
  );
}
