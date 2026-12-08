import { useCallback, useMemo, useState, type FormEvent, useId } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { DataTableIconActionButton, rowActionsColumn } from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { Field, FieldError, FieldLabel, FieldToggle, useFieldRegistry } from "@/components/ui/field";
import { SectionHeader } from "@/components/ui/section-header";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SignOutIcon, PlusIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { StaleDataNotice } from "@/components/ui/state";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { defineVocabulary } from "@/lib/vocabulary";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  addCheckInEntry,
  closeCheckInEntry,
  deleteCheckInEntry,
  setCheckInAutoEntries,
  type CheckInEntryType,
} from "@/lib/vehicles-storage";
import { useRowDelete } from "@/hooks/use-row-delete";

export type CheckInEntry = {
  id: string;
  publicId: string;
  vehiclePlate: string;
  vehiclePublicId?: string | null;
  customerPublicId?: string | null;
  entryType: CheckInEntryType;
  checkedInAt: number;
  checkedOutAt?: number | null;
  relatedEntityType?: string | null;
  relatedPublicId?: string | null;
  notes?: string | null;
};

const ENTRY_TYPE = defineVocabulary<CheckInEntryType>({
  service: { label: "Service" },
  rental: { label: "Rental" },
  wash: { label: "Wash" },
  parking: { label: "Parking" },
  other: { label: "Other" },
});

const formatWhen = (ms?: number | null) =>
  ms ? formatDate(ms, { dateStyle: "short", timeStyle: "short" }) : null;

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
  const fields = useFieldRegistry();
  const { toast } = useToast();
  const [plate, setPlate] = useState("");
  const [plateError, setPlateError] = useState(false);
  const [entryType, setEntryType] =
    useState<CheckInEntryType>("service");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [savingAutoEntries, setSavingAutoEntries] = useState(false);

  const { data, error, refetch } = useRpcQuery<CheckInEntry[]>(api.checkInLog.listEntries, {});
  const allEntries = useMemo(() => data ?? [], [data]);
  const remove = useRowDelete<CheckInEntry>(
    allEntries,
    (entry) => deleteCheckInEntry(entry.publicId),
    { name: (entry) => entry.vehiclePlate },
  );
  const { data: settings } = useRpcQuery<{ vehicleCheckInLog?: { autoEntries?: boolean } | null }>(
    api.settings.getSettings,
    {},
  );
  const autoEntries = settings?.vehicleCheckInLog?.autoEntries === true;

  const turnAutoEntries = async (on: boolean) => {
    setSavingAutoEntries(true);
    try {
      await setCheckInAutoEntries(on);
      toast({ title: on ? t("Automatic entries turned on") : t("Automatic entries turned off") });
    } catch (error) {
      toast({
        title: t("Couldn't change the setting"),
        description: error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setSavingAutoEntries(false);
    }
  };

  const checkOut = useCallback(
    async (entry: CheckInEntry) => {
      try {
        await closeCheckInEntry(entry.publicId);
        toast({ title: t("Vehicle checked out"), actions: [toastLinks.vehicleTab("check-in-log")] });
      } catch (error) {
        toast({
          title: t("Something went wrong"),
          description:
            error instanceof Error ? error.message : t("Please try again."),
          variant: "destructive",
        });
      }
    },
    [toast],
  );

  const submitManualEntry = async (event: FormEvent) => {
    event.preventDefault();
    if (!plate.trim()) {
      setPlateError(true);
      fields.focus("check-in-plate");
      return;
    }
    setBusy(true);
    try {
      await addCheckInEntry({
        vehiclePlate: plate.trim(),
        entryType,
        notes: notes.trim() || undefined,
      });
      toast({ title: t("Vehicle checked in"), actions: [toastLinks.vehicleTab("check-in-log")] });
      setDialogOpen(false);
      setPlate("");
      setNotes("");
      setEntryType("service");
    } catch (error) {
      toast({
        title: t("Couldn't check the vehicle in"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const columns = useMemo<ColumnDef<CheckInEntry>[]>(() => {
    const defs: ColumnDef<CheckInEntry>[] = [
      {
        id: "plate",
        accessorKey: "vehiclePlate",
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.vehiclePlate}</DataTablePrimaryText>
        ),
        enableSorting: false,
        meta: {
          label: t("Plate"),
          variant: "text",
          placeholder: t("Search by plate or record..."),
          search: (entry) => [entry.vehiclePlate, entry.relatedPublicId, entry.notes],
        },
        enableHiding: false,
      },
      {
        id: "entryType",
        accessorKey: "entryType",
        cell: ({ row }) => (
          <Badge tone="neutral">
            {ENTRY_TYPE.label(row.original.entryType)}
          </Badge>
        ),
        enableSorting: false,
        meta: { label: t("Type") },
      },
      {
        id: "checkedInAt",
        accessorKey: "checkedInAt",
        cell: ({ row }) => (
          <DataTableDateText>{formatWhen(row.original.checkedInAt)}</DataTableDateText>
        ),
        enableSorting: false,
        meta: { label: t("Checked in") },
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
        meta: { label: t("Checked out") },
      },
      {
        id: "source",
        accessorKey: "relatedPublicId",
        cell: ({ row }) =>
          row.original.relatedPublicId ? (
            <DataTableCodeText>{row.original.relatedPublicId}</DataTableCodeText>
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
    ];

    defs.push(
      rowActionsColumn<CheckInEntry>((entry) => (
        <>
          <DataTableIconActionButton
            aria-label={t("Check out")}
            disabled={entry.checkedOutAt != null}
            onClick={() => void checkOut(entry)}
          >
            <SignOutIcon />
          </DataTableIconActionButton>
          <DataTableIconActionButton
            tone="danger"
            aria-label={t("Delete entry")}
            onClick={() => remove.ask(entry)}
          >
            <TrashIcon />
          </DataTableIconActionButton>
        </>
      )),
    );

    return defs;
  }, [checkOut, remove.ask]);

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
        <DataTableZeroState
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
          summaryLabel={t("entries")}
          loading={data === undefined && !error}
          error={data === undefined && error ? t("Couldn't load data") : undefined}
          onRetry={() => void refetch()}
          pendingRowIds={remove.pendingRowIds}
        >
          <DataTableToolbar table={table} />
        </DataTable>
      )}

      <FormDialogShell fields={fields}
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setPlateError(false);
        }}
        title={t("Check in a vehicle")}
        description={t(
          "Record a vehicle arriving: a walk-in wash, parking, or an arrival a repair order did not record.",
        )}
      >
        <div>
          <div className="grid gap-4 pb-1 grid-cols-2">
            <Field name="check-in-plate">
              <FieldLabel htmlFor={`${uid}-check-in-plate`}>
                {t("Vehicle plate")}{" "}
                <span className="kleaf-dialog-required">*</span>
              </FieldLabel>
              <Input
                id={`${uid}-check-in-plate`}
                value={plate}
                placeholder={t("e.g. ΑΒΧ-1234")}
                onChange={(e) => {
                  setPlate(e.target.value);
                  setPlateError(false);
                }}
                maxLength={20}
                aria-required="true"
                aria-invalid={plateError || undefined}
                aria-describedby={plateError ? `${uid}-check-in-plate-error` : undefined}
              />
              {plateError ? (
                <FieldError id={`${uid}-check-in-plate-error`}>{t("Enter the vehicle's plate.")}</FieldError>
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
          </div>
          <Field className="mt-4">
            <FieldLabel htmlFor={`${uid}-check-in-notes`}>{t("Notes")}</FieldLabel>
            <Textarea
              id={`${uid}-check-in-notes`}
              value={notes}
              placeholder={t("Optional")}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={2000}
              rows={2}
            />
          </Field>
          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDialogOpen(false);
                setPlateError(false);
              }}
              disabled={busy}
            >
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button onClick={submitManualEntry} type="submit" loading={busy}>
              <PlusIcon />
              {t("Check in a vehicle")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t("Delete entry?")}
        description={t("The entry leaves the check-in log. You can undo this from History.")}
      />
    </>
  );
}
