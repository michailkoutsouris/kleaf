import { useCallback, useMemo, useState, type FormEvent } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { SectionHeader } from "@/components/ui/section-header";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Loader2,
  LogOut,
  Plus,
  Trash2,
  X,
} from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  addCheckInEntry,
  closeCheckInEntry,
  deleteCheckInEntry,
  setCheckInAutoEntries,
  type CheckInEntryType,
} from "@/lib/vehicles-storage";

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

const ENTRY_TYPE_LABELS: Record<CheckInEntryType, string> = {
  service: "Service",
  rental: "Rental",
  wash: "Wash",
  parking: "Parking",
  other: "Other",
};

const formatWhen = (ms?: number | null) =>
  ms ? formatDate(ms, { dateStyle: "short", timeStyle: "short" }) : null;

/**
 * The vehicle check-in log (Vehicles page): each vehicle's arrival and
 * departure. A new repair order opens its entry while automatic entries are on
 * (the switch here); walk-ins are checked in by hand. Nothing is transmitted.
 */
export function CheckInLogTab() {
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [plate, setPlate] = useState("");
  const [entryType, setEntryType] =
    useState<CheckInEntryType>("service");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<CheckInEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [savingAutoEntries, setSavingAutoEntries] = useState(false);

  const { data } = useRpcQuery<CheckInEntry[]>(api.checkInLog.listEntries, {});
  const allEntries = useMemo(() => data ?? [], [data]);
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
        toast({ title: t("Vehicle checked out") });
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
    if (!plate.trim()) return;
    setBusy(true);
    try {
      await addCheckInEntry({
        vehiclePlate: plate.trim(),
        entryType,
        notes: notes.trim() || undefined,
      });
      toast({ title: t("Vehicle checked in") });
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

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteCheckInEntry(pendingDelete.publicId);
      toast({ title: t("Entry deleted") });
      setPendingDelete(null);
    } catch (error) {
      toast({
        title: t("Couldn't delete the entry"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const columns = useMemo<ColumnDef<CheckInEntry>[]>(() => {
    const defs: ColumnDef<CheckInEntry>[] = [
      {
        id: "plate",
        accessorKey: "vehiclePlate",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Plate")} />
        ),
        cell: ({ row }) => (
          <DataTableTextStack>
            <DataTablePrimaryText>
              {row.original.vehiclePlate}
            </DataTablePrimaryText>
            {row.original.notes ? (
              <DataTableSecondaryText>
                {row.original.notes}
              </DataTableSecondaryText>
            ) : null}
          </DataTableTextStack>
        ),
        // The toolbar's text filter replicates the previous search across
        // plate, related record id and notes.
        filterFn: (row, _columnId, value) => {
          const q = String(value ?? "").toLowerCase();
          if (!q) return true;
          const entry = row.original;
          return Boolean(
            entry.vehiclePlate.toLowerCase().includes(q) ||
              entry.relatedPublicId?.toLowerCase().includes(q) ||
              entry.notes?.toLowerCase().includes(q),
          );
        },
        enableSorting: false,
        meta: {
          label: t("Plate"),
          variant: "text",
          placeholder: t("Search by plate or record..."),
        },
        enableHiding: false,
      },
      {
        id: "entryType",
        accessorKey: "entryType",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline">
            {t(ENTRY_TYPE_LABELS[row.original.entryType])}
          </Badge>
        ),
        enableSorting: false,
        meta: { label: t("Type") },
      },
      {
        id: "checkedInAt",
        accessorKey: "checkedInAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Checked in")} />
        ),
        cell: ({ row }) => (
          <DataTableSecondaryText>
            {formatWhen(row.original.checkedInAt)}
          </DataTableSecondaryText>
        ),
        enableSorting: false,
        meta: { label: t("Checked in") },
      },
      {
        id: "checkedOutAt",
        accessorKey: "checkedOutAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Checked out")} />
        ),
        cell: ({ row }) =>
          row.original.checkedOutAt ? (
            <DataTableSecondaryText>
              {formatWhen(row.original.checkedOutAt)}
            </DataTableSecondaryText>
          ) : (
            <Badge variant="secondary">{t("On premises")}</Badge>
          ),
        enableSorting: false,
        meta: { label: t("Checked out") },
      },
      {
        id: "source",
        accessorKey: "relatedPublicId",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Source")} />
        ),
        cell: ({ row }) =>
          row.original.relatedPublicId ? (
            <DataTableCodeText>{row.original.relatedPublicId}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
        meta: { label: t("Source") },
      },
    ];

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => {
        const entry = row.original;
        return (
          // Always-visible action buttons — never a dots menu.
          <div className="flex items-center justify-end gap-1">
            <DataTableIconActionButton
              aria-label={t("Check out")}
              title={t("Check out")}
              disabled={entry.checkedOutAt != null}
              onClick={() => void checkOut(entry)}
            >
              <LogOut className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              tone="danger"
              aria-label={t("Delete entry")}
              onClick={() => setPendingDelete(entry)}
            >
              <Trash2 className="h-4 w-4" />
            </DataTableIconActionButton>
          </div>
        );
      },
      enableSorting: false,
      enableHiding: false,
      size: 88,
    });

    return defs;
  }, [checkOut]);

  const table = useReactTable({
    data: allEntries,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      // No default sort — entries keep the server's order.
      sorting: [],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Actions stay visible while the table scrolls horizontally (the
      // column only exists for managers; an unmatched id is ignored).
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  return (
    <>
      <SectionHeader
        className="pt-1"
        title={t("Arrivals and departures")}
        actions={
          <Field className="flex items-center gap-2">
            <Switch
              id="check-in-auto-entries"
              checked={autoEntries}
              disabled={!settings || savingAutoEntries}
              onCheckedChange={(on) => void turnAutoEntries(on)}
            />
            <FieldLabel htmlFor="check-in-auto-entries" className="cursor-pointer">
              {t("Open an entry for each new repair order")}
            </FieldLabel>
          </Field>
        }
      />
      {allEntries.length === 0 ? (
        <DataTableZeroState
          icon={<StaticModuleIcon module="vehicles" className="h-10 w-10" />}
          title={t("No check-ins yet")}
          description={t(
            "Vehicles appear here when they arrive: on their own for each new repair order while automatic entries are on, or added by hand for walk-ins.",
          )}
          action={
            <Button onClick={() => setDialogOpen(true)}>
              <Plus className="h-4 w-4" />
              {t("Check in a vehicle")}
            </Button>
          }
        />
      ) : (
        <DataTable table={table} summaryLabel={t("entries")}>
          <DataTableToolbar table={table}>
            <Button variant="outline" onClick={() => setDialogOpen(true)}>
              <Plus className="h-4 w-4" />
              {t("Check in a vehicle")}
            </Button>
          </DataTableToolbar>
        </DataTable>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(next) => (!next ? setDialogOpen(false) : undefined)}
      >
        <FormDialogShell
          module="vehicles"
          title={t("Check in a vehicle")}
          description={t(
            "Record a vehicle arriving: a walk-in wash, parking, or an arrival a repair order did not record.",
          )}
          contentClassName="sm:max-w-lg"
        >
          <form className="space-y-4" onSubmit={submitManualEntry}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="check-in-plate">
                  {t("Vehicle plate")}{" "}
                  <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="check-in-plate"
                  value={plate}
                  placeholder={t("e.g. ΑΒΧ-1234")}
                  onChange={(e) => setPlate(e.target.value)}
                  maxLength={20}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="check-in-type">{t("Type")}</FieldLabel>
                <Select
                  value={entryType}
                  onValueChange={(v) =>
                    setEntryType(v as CheckInEntryType)
                  }
                >
                  <SelectTrigger id="check-in-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(
                      Object.keys(ENTRY_TYPE_LABELS) as CheckInEntryType[]
                    ).map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(ENTRY_TYPE_LABELS[value])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="check-in-notes">{t("Notes")}</FieldLabel>
              <Textarea
                id="check-in-notes"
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
                onClick={() => setDialogOpen(false)}
                disabled={busy}
              >
                <X />
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={busy || !plate.trim()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus />}
                {busy ? t("Saving…") : t("Check in a vehicle")}
              </Button>
            </FormDialogFooter>
          </form>
        </FormDialogShell>
      </Dialog>

      <DeleteConfirmDialog
        open={Boolean(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
        isLoading={deleting}
        title={t("Delete entry?")}
        description={t("The entry leaves the check-in log. You can undo this from History.")}
        itemName={pendingDelete?.vehiclePlate}
      />
    </>
  );
}
