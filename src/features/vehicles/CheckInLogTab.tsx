import { useCallback, useMemo, useState, type FormEvent, useId } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge, VocabularyBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import {
  Field,
  FieldError,
  FieldLabel,
  FieldRow,
  FieldSection,
  FieldToggle,
  NotesSection,
  useFormFill,
} from "@/components/ui/field";
import { SectionHeader } from "@/components/ui/section-header";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { Switch } from "@/components/ui/switch";
import {
  CarIcon,
  DotsThreeIcon,
  KeyIcon,
  PlusIcon,
  SignOutIcon,
  SparkleIcon,
  TrashIcon,
  WrenchIcon,
} from "@/components/ui/phosphor-icons";
import { StaleDataNotice, ZeroState } from "@/components/ui/state";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { RECORD_DATE_TIME, formatDate, useDisplayMemo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { defineVocabulary } from "@/lib/vocabulary";
import { CHECK_IN_ENTRY_TYPES, type CheckInEntryType } from "@/shared/vocabularies";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  addCheckInEntry,
  closeCheckInEntry,
  deleteCheckInEntry,
  type CheckInEntry,
} from "./vehicles-storage";
import { setCheckInAutoEntries } from "@/features/settings/settings-storage";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useSettings } from "@/context/BusinessContext";
import { useSave } from "@/hooks/use-save";
import { errorToast } from "@/lib/errors";
import { useFormErrors } from "@/hooks/use-form-errors";
import { maxLengths } from "@/lib/validation";
import { checkInEntrySchema } from "./form-schemas";
import { RECORD_WORDING } from "@/lib/record-wording";
import { FIELD_LABELS } from "@/shared/field-labels";

const MAX = maxLengths(checkInEntrySchema);


const ENTRY_TYPE = defineVocabulary(CHECK_IN_ENTRY_TYPES.entries, { service: WrenchIcon, rental: KeyIcon, wash: SparkleIcon, parking: CarIcon, other: DotsThreeIcon });

const formatWhen = (ms?: number | null) =>
  ms ? formatDate(ms, RECORD_DATE_TIME) : null;

/**
 * The vehicle check-in log (Vehicles page): each vehicle's arrival and
 * departure. A new repair order opens its entry while automatic entries are on
 * (the switch here); walk-ins are checked in by hand. Nothing is transmitted.
 */
export function CheckInLogTab({
  checkInOpen: dialogOpen,
  onCheckInOpenChange: setDialogOpen,
}: {
  /** The "Check in a vehicle" dialog: the page head opens it. */
  checkInOpen: boolean;
  onCheckInOpenChange: (open: boolean) => void;
}) {
  const uid = useId();
  const form = useFormErrors<"vehiclePlate">();
  const plateError = form.errors.vehiclePlate;
  const [plate, setPlate] = useState("");
  const [entryType, setEntryType] =
    useState<CheckInEntryType>("service");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const { saving: savingAutoEntries, save: saveAutoEntries, conflictDialog: autoEntriesConflict } = useSave();

  useFormFill(dialogOpen, [], () => {
    setPlate("");
    setEntryType("service");
    setNotes("");
    form.reset();
  });

  const { data, error, refetch } = useRpcQuery(api.checkInLog.listEntries, {});
  const allEntries = useMemo(() => data ?? [], [data]);
  const remove = useRowDelete<CheckInEntry>(
    allEntries,
    (entry, options) => deleteCheckInEntry(entry.publicId, options),
    { kind: "vehicle_check_in", name: (entry) => entry.vehiclePlate },
  );
  const askDelete = remove.ask;
  const { data: settings } = useSettings();
  const autoEntries = settings?.vehicleCheckInLog?.autoEntries === true;

  const turnAutoEntries = (on: boolean) =>
    saveAutoEntries((atVersion) => setCheckInAutoEntries(on, atVersion), {
      title: on ? t("Automatic entries turned on") : t("Automatic entries turned off"),
    });

  const checkOut = useCallback(
    async (entry: CheckInEntry) => {
      try {
        await closeCheckInEntry(entry.publicId, entry.version);
        toast({ title: t("Vehicle checked out"), actions: [toastLinks.vehicleTab("check-in-log")] });
      } catch (error) {
        errorToast(t("Something went wrong"), error);
      }
    },
    [],
  );

  const submitManualEntry = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = form.check(checkInEntrySchema, { vehiclePlate: plate, notes });
    if (!parsed) return;
    setBusy(true);
    try {
      await addCheckInEntry({
        vehiclePlate: parsed.vehiclePlate!,
        entryType,
        notes: parsed.notes || undefined,
      });
      toast({ title: t("Vehicle checked in"), actions: [toastLinks.vehicleTab("check-in-log")] });
      setDialogOpen(false);
      setPlate("");
      setNotes("");
      setEntryType("service");
    } catch (error) {
      errorToast(t("Couldn't check the vehicle in"), error);
    } finally {
      setBusy(false);
    }
  };

  const columns = useDisplayMemo<ColumnDef<CheckInEntry>[]>(() => {
    const defs: ColumnDef<CheckInEntry>[] = [
      {
        id: "plate",
        accessorKey: "vehiclePlate",
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.vehiclePlate}</DataTablePrimaryText>
        ),
        enableSorting: false,
        meta: {
          label: t(FIELD_LABELS.licensePlate),
          variant: "text",
          placeholder: t(RECORD_WORDING.vehicle_check_in.search),
          search: (entry) => [entry.vehiclePlate, entry.relatedId, entry.notes],
        },
        enableHiding: false,
      },
      {
        id: "entryType",
        accessorKey: "entryType",
        cell: ({ row }) => (
          <VocabularyBadge vocabulary={ENTRY_TYPE} value={row.original.entryType} />
        ),
        enableSorting: false,
        meta: { label: t("Type"), options: ENTRY_TYPE.options() },
      },
      {
        id: "checkedInAt",
        accessorKey: "checkedInAt",
        cell: ({ row }) => (
          <DataTableDateText>{formatWhen(row.original.checkedInAt)}</DataTableDateText>
        ),
        enableSorting: false,
        meta: { label: t("Checked in"), exportValue: (row) => formatWhen(row.checkedInAt) },
      },
      {
        id: "checkedOutAt",
        accessorKey: "checkedOutAt",
        cell: ({ row }) =>
          row.original.checkedOutAt ? (
            <DataTableDateText>{formatWhen(row.original.checkedOutAt)}</DataTableDateText>
          ) : (
            <Badge tone="neutral">{t("On premises")}</Badge>
          ),
        enableSorting: false,
        meta: {
          label: t("Checked out"),
          exportValue: (row) => (row.checkedOutAt ? formatWhen(row.checkedOutAt) : t("On premises")),
        },
      },
      {
        id: "source",
        accessorKey: "relatedId",
        cell: ({ row }) =>
          row.original.relatedId ? (
            <DataTableCodeText>{row.original.relatedId}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
        meta: { label: t("Source") },
      },
      {
        id: "notes",
        accessorKey: "notes",
        cell: ({ row }) => row.original.notes || <DataTablePlaceholder />,
        enableSorting: false,
        meta: { label: t("Notes"), truncate: true },
      },
      rowActionsColumn<CheckInEntry>((entry) => (
        <>
          <IconActionButton
            aria-label={t("Check out")}
            disabled={entry.checkedOutAt != null}
            onClick={() => void checkOut(entry)}
          >
            <SignOutIcon />
          </IconActionButton>
          <IconActionButton
            tone="danger"
            aria-label={t(RECORD_WORDING.vehicle_check_in.delete)}
            onClick={() => askDelete(entry)}
          >
            <TrashIcon />
          </IconActionButton>
        </>
      )),
    ];

    return defs;
  }, [checkOut, askDelete]);

  const table = useDataTable({
    data: allEntries,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      // No default sort — entries keep the server's order.
      sorting: [],
    },
  });

  return (
    <>
      <SectionHeader
        className="pt-1"
        actions={
          <FieldToggle htmlFor={`${uid}-check-in-auto-entries`} label={t("Open an entry for each new repair order")}>
            <Switch
              id={`${uid}-check-in-auto-entries`}
              checked={autoEntries}
              disabled={!settings || savingAutoEntries}
              onCheckedChange={(on) => void turnAutoEntries(on)}
            />
          </FieldToggle>
        }
      />
      {error && data !== undefined ? <StaleDataNotice /> : null}
      {data !== undefined && allEntries.length === 0 ? (
        <ZeroState
          icon={<StaticModuleIcon module="vehicles" />}
          title={t("No check-ins yet")}
          description={t(
            "Vehicles appear here when they arrive: on their own for each new repair order while automatic entries are on, or added by hand for walk-ins.",
          )}
          action={
            <Button onClick={() => setDialogOpen(true)}>
              <PlusIcon />
              {t("Check in a vehicle")}
            </Button>
          }
        />
      ) : (
        <DataTable
          table={table}
          loading={data === undefined && !error}
          error={data === undefined && error ? t("Couldn't load data") : undefined}
          onRetry={() => void refetch()}
          pendingRowIds={remove.pendingRowIds}
        >
          <DataTableToolbar table={table} exportName="check-in-log" />
        </DataTable>
      )}

      <FormDialogShell fields={form.fields}
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          form.reset();
        }}
        title={t("Check in a vehicle")}
        description={t(
          "Record a vehicle arriving: a walk-in wash, parking, or an arrival a repair order did not record.",
        )}
      >
        <div>
          <FieldSection title={t("Vehicle")}>
            <FieldRow>
              <Field name="vehiclePlate">
                <FieldLabel htmlFor={`${uid}-check-in-plate`} required>
                  {t("Vehicle plate")}
                </FieldLabel>
                <Input
                  id={`${uid}-check-in-plate`}
                  value={plate}
                  placeholder={t("ABC-1234")}
                  onChange={(e) => {
                    setPlate(e.target.value);
                    form.clear("vehiclePlate");
                  }}
                  maxLength={MAX.vehiclePlate}
                  aria-required="true"
                  aria-invalid={plateError ? true : undefined}
                  aria-describedby={plateError ? `${uid}-check-in-plate-error` : undefined}
                />
                {plateError ? (
                  <FieldError id={`${uid}-check-in-plate-error`}>{plateError}</FieldError>
                ) : null}
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-check-in-type`}>{t("Type")}</FieldLabel>
                <Select
                  value={entryType}
                  onValueChange={(v) =>
                    setEntryType(v as CheckInEntryType)
                  }
                >
                  <SelectTrigger id={`${uid}-check-in-type`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectOptions options={ENTRY_TYPE.options()} />
                  </SelectContent>
                </Select>
              </Field>
            </FieldRow>
          </FieldSection>
          <NotesSection value={notes} onChange={setNotes} maxLength={MAX.notes} />
          <FormDialogFooter cancel="Cancel" busy={busy}>
            <SaveButton isNew onClick={submitManualEntry} loading={busy}>
              {t("Check in a vehicle")}
            </SaveButton>
          </FormDialogFooter>
        </div>
      </FormDialogShell>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(RECORD_WORDING.vehicle_check_in.delete)}
        detail={t("The entry leaves the check-in log.")}
      />
      {autoEntriesConflict}
    </>
  );
}
