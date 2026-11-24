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
import { Textarea } from "@/components/ui/textarea";
import {
  Loader2,
  LogOut,
  PaperPlaneRight,
  Plus,
  Trash2,
  X,
} from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

export type ClientRegistryEntry = {
  id: string;
  publicId: string;
  vehiclePlate: string;
  vehiclePublicId?: string | null;
  customerPublicId?: string | null;
  entryType: "service" | "rental" | "wash" | "parking" | "other";
  enteredAt: number;
  exitedAt?: number | null;
  relatedEntityType?: string | null;
  relatedPublicId?: string | null;
  notes?: string | null;
  dclStatus?: "submitted" | "failed" | null;
  dclId?: string | null;
  dclError?: string | null;
};

const ENTRY_TYPE_LABELS: Record<ClientRegistryEntry["entryType"], string> = {
  service: "Service",
  rental: "Rental",
  wash: "Wash",
  parking: "Parking",
  other: "Other",
};

const REGISTRY_QUERIES = ["clientRegistry.listEntries"];

const formatWhen = (ms?: number | null) =>
  ms ? new Date(ms).toLocaleString("el-GR", { dateStyle: "short", timeStyle: "short" }) : null;

/**
 * Ψηφιακό πελατολόγιο tab (Vehicles page): the real-time vehicle entry/exit
 * log AADE requires from garages, rentals, washes and parking businesses.
 * Entries auto-append from repair orders and rentals; this tab covers
 * walk-ins, exits, transmission and corrections.
 */
export function ClientRegistryTab({ canManage }: { canManage: boolean }) {
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [plate, setPlate] = useState("");
  const [entryType, setEntryType] =
    useState<ClientRegistryEntry["entryType"]>("service");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] =
    useState<ClientRegistryEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { data } = useRpcQuery<ClientRegistryEntry[]>(
    api.clientRegistry.listEntries,
    {},
  );
  const allEntries = useMemo(() => data ?? [], [data]);

  const runAction = useCallback(
    async (
      name: string,
      args: Record<string, unknown>,
      successTitle: string,
    ) => {
      try {
        await rpcMutation(name, {
          ...args,
          clientMutationId: createClientMutationId(),
        });
        invalidateRpc(REGISTRY_QUERIES);
        toast({ title: successTitle });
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
      await rpcMutation(rpcApi.clientRegistry.registerEntry, {
        vehiclePlate: plate.trim(),
        entryType,
        notes: notes.trim() || undefined,
        clientMutationId: createClientMutationId(),
      });
      invalidateRpc(REGISTRY_QUERIES);
      toast({ title: t("Entry recorded") });
      setDialogOpen(false);
      setPlate("");
      setNotes("");
      setEntryType("service");
    } catch (error) {
      toast({
        title: t("Couldn't record the entry"),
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
      await rpcMutation(rpcApi.clientRegistry.deleteEntry, {
        id: pendingDelete.publicId,
        clientMutationId: createClientMutationId(),
      });
      invalidateRpc(REGISTRY_QUERIES);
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

  const columns = useMemo<ColumnDef<ClientRegistryEntry>[]>(() => {
    const defs: ColumnDef<ClientRegistryEntry>[] = [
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
        id: "enteredAt",
        accessorKey: "enteredAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Entered")} />
        ),
        cell: ({ row }) => (
          <DataTableSecondaryText>
            {formatWhen(row.original.enteredAt)}
          </DataTableSecondaryText>
        ),
        enableSorting: false,
        meta: { label: t("Entered") },
      },
      {
        id: "exitedAt",
        accessorKey: "exitedAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Exited")} />
        ),
        cell: ({ row }) =>
          row.original.exitedAt ? (
            <DataTableSecondaryText>
              {formatWhen(row.original.exitedAt)}
            </DataTableSecondaryText>
          ) : (
            <Badge variant="secondary">{t("On premises")}</Badge>
          ),
        enableSorting: false,
        meta: { label: t("Exited") },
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
      {
        id: "aade",
        accessorKey: "dclStatus",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("AADE")} />
        ),
        cell: ({ row }) =>
          row.original.dclStatus === "submitted" ? (
            <Badge variant="secondary" title={row.original.dclId ?? undefined}>
              ✓
            </Badge>
          ) : row.original.dclStatus === "failed" ? (
            <Badge
              variant="destructive"
              title={row.original.dclError ?? undefined}
            >
              ✗
            </Badge>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
        meta: { label: t("AADE") },
      },
    ];

    if (canManage) {
      defs.push({
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const entry = row.original;
          return (
            // Always-visible action buttons — never a dots menu.
            <div className="flex items-center justify-end gap-1">
              <DataTableIconActionButton
                aria-label={t("Record exit")}
                title={t("Record exit")}
                disabled={entry.exitedAt != null}
                onClick={() =>
                  void runAction(
                    rpcApi.clientRegistry.recordExit,
                    { id: entry.publicId },
                    t("Exit recorded"),
                  )
                }
              >
                <LogOut className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Transmit to AADE")}
                title={t("Transmit to AADE")}
                disabled={entry.dclStatus === "submitted"}
                onClick={() =>
                  void runAction(
                    rpcApi.clientRegistry.submitEntry,
                    { id: entry.publicId },
                    t("Transmitted to AADE"),
                  )
                }
              >
                <PaperPlaneRight className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                tone="danger"
                aria-label={t("Delete entry")}
                disabled={entry.dclStatus === "submitted"}
                onClick={() => setPendingDelete(entry)}
              >
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </div>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 124,
      });
    }

    return defs;
  }, [canManage, runAction]);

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
      {allEntries.length === 0 ? (
        <DataTableZeroState
          icon={<StaticModuleIcon module="vehicles" className="h-10 w-10" />}
          title={t("No registry entries yet")}
          description={t(
            "Vehicle entries appear here automatically from repair orders and rentals — walk-ins can be added manually.",
          )}
          action={
            canManage ? (
              <Button onClick={() => setDialogOpen(true)}>
                <Plus className="h-4 w-4" />
                {t("Record entry")}
              </Button>
            ) : null
          }
        />
      ) : (
        <DataTable table={table} summaryLabel={t("entries")}>
          <DataTableToolbar table={table}>
            {canManage ? (
              <Button variant="outline" onClick={() => setDialogOpen(true)}>
                <Plus className="h-4 w-4" />
                {t("Record entry")}
              </Button>
            ) : null}
          </DataTableToolbar>
        </DataTable>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(next) => (!next ? setDialogOpen(false) : undefined)}
      >
        <FormDialogShell
          module="vehicles"
          title={t("Record entry")}
          description={t(
            "Log a vehicle entering the premises (walk-in wash, parking, or a missed automatic entry).",
          )}
          contentClassName="sm:max-w-lg"
        >
          <form className="space-y-4" onSubmit={submitManualEntry}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="cre-plate">
                  {t("Vehicle plate")}{" "}
                  <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="cre-plate"
                  value={plate}
                  placeholder={t("e.g. ΑΒΧ-1234")}
                  onChange={(e) => setPlate(e.target.value)}
                  maxLength={20}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="cre-type">{t("Type")}</FieldLabel>
                <Select
                  value={entryType}
                  onValueChange={(v) =>
                    setEntryType(v as ClientRegistryEntry["entryType"])
                  }
                >
                  <SelectTrigger id="cre-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(
                      Object.keys(ENTRY_TYPE_LABELS) as Array<
                        ClientRegistryEntry["entryType"]
                      >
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
              <FieldLabel htmlFor="cre-notes">{t("Notes")}</FieldLabel>
              <Textarea
                id="cre-notes"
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
                {busy ? t("Saving…") : t("Record entry")}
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
        description={t(
          "Only untransmitted entries can be deleted. Corrections to transmitted entries happen at AADE.",
        )}
        itemName={pendingDelete?.vehiclePlate}
      />
    </>
  );
}
