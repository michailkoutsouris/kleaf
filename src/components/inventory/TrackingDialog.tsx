import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { MagnifyingGlassIcon, XIcon } from "@/components/ui/phosphor-icons";
import { DataTableErrorState } from "@/components/ui/data-table-state";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { businessToday, formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { InventoryItem } from "@/lib/storage";
import {
  lookupSerial,
  type LotRecord,
  type SerialLookupMatch,
  type SerialRecord,
} from "@/lib/tracking-storage";

const STATUS_LABELS: Record<string, string> = {
  in_stock: "In stock",
  sold: "Sold",
  consumed: "Consumed",
  removed: "Removed",
};

const STATUS_VARIANT: Record<string, "secondary" | "outline" | "destructive"> = {
  in_stock: "secondary",
  sold: "outline",
  consumed: "outline",
  removed: "destructive",
};

const dateFmt = (ms: number | null) => (ms ? formatDate(new Date(ms)) : "—");

/** Serial/lot register for one tracked item, plus an org-wide serial lookup
 *  (warranty check: "a customer walks in with a unit"). */
export function TrackingDialog({
  open,
  onClose,
  item,
}: {
  open: boolean;
  onClose: () => void;
  item: InventoryItem | null;
}) {
  const mode = item?.trackingMode === "serial" || item?.trackingMode === "lot" ? item.trackingMode : null;
  const { data: serialData, error: serialError, refetch: refetchSerials } = useRpcQuery<SerialRecord[]>(
    api.tracking.listSerials,
    { itemId: item?.id ?? "" },
    { enabled: open && mode === "serial" },
  );
  const { data: lotData, error: lotError, refetch: refetchLots } = useRpcQuery<LotRecord[]>(
    api.tracking.listLots,
    { itemId: item?.id ?? "", includeEmpty: true },
    { enabled: open && mode === "lot" },
  );
  const serials = useMemo(() => serialData ?? [], [serialData]);
  const lots = useMemo(() => lotData ?? [], [lotData]);

  const [search, setSearch] = useState("");
  const [lookupResult, setLookupResult] = useState<SerialLookupMatch[] | null>(null);
  const [looking, setLooking] = useState(false);

  const onLookup = async () => {
    if (!search.trim()) return;
    setLooking(true);
    try {
      const result = await lookupSerial(search.trim());
      setLookupResult(result.matches);
    } catch {
      setLookupResult([]);
    } finally {
      setLooking(false);
    }
  };

  if (!item) return null;

  // The register's rows keep their place while they load.
  const loading = mode === "serial" ? serialData === undefined : lotData === undefined;
  const loadFailed = loading && Boolean(mode === "serial" ? serialError : lotError);
  const today = businessToday();

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <FormDialogShell
        title={mode === "lot" ? t("Lot register") : t("Serial register")}
        description={`${item.name} (${item.sku})`}
        contentClassName="sm:max-w-2xl"
        allowDismiss
      >
        <div className="space-y-4">
          {mode === "serial" ? (
            <Field>
              <FieldLabel htmlFor="serial-lookup">{t("Warranty check")}</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id="serial-lookup"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("Look up any serial number (warranty check)")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      void onLookup();
                    }
                  }}
                />
                <Button type="button" variant="outline" onClick={onLookup} loading={looking} disabled={!search.trim()}>
                  <MagnifyingGlassIcon />
                  {t("Look up")}
                </Button>
              </div>
              {lookupResult !== null ? (
                <div className="space-y-1 text-sm" role="status">
                  {lookupResult.length === 0 ? (
                    <p className="text-muted-foreground">{t("No serial found with that number.")}</p>
                  ) : (
                    lookupResult.map((m) => (
                      <p key={m.id}>
                        <span className="font-mono">{m.serialNumber}</span> · {m.itemName} ·{" "}
                        {t(STATUS_LABELS[m.status] ?? m.status)}
                        {m.warrantyUntil
                          ? ` · ${m.warrantyActive ? t("Warranty active until") : t("Warranty expired on")} ${m.warrantyUntil}`
                          : ` · ${t("No warranty")}`}
                      </p>
                    ))
                  )}
                </div>
              ) : null}
            </Field>
          ) : null}

          {loadFailed ? (
            <DataTableErrorState onRetry={() => void (mode === "serial" ? refetchSerials() : refetchLots())} />
          ) : loading ? (
            <div className="space-y-2" aria-busy="true">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-2/3" />
            </div>
          ) : mode === "serial" ? (
            serials.length === 0 ? (
              <EmptyState
                density="compact"
                title={t("No serials yet")}
                description={t("Receive stock with serial numbers to register units.")}
              />
            ) : (
              <div className="kleaf-inset-list max-h-[45vh] overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("Serial number")}</TableHead>
                      <TableHead>{t("Status")}</TableHead>
                      <TableHead>{t("Received")}</TableHead>
                      <TableHead>{t("Out")}</TableHead>
                      <TableHead>{t("Warranty")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {serials.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="font-mono text-xs font-medium">{s.serialNumber}</TableCell>
                        <TableCell>
                          <Badge variant={STATUS_VARIANT[s.status] ?? "outline"}>
                            {t(STATUS_LABELS[s.status] ?? s.status)}
                          </Badge>
                        </TableCell>
                        <TableCell>{dateFmt(s.receivedAt)}</TableCell>
                        <TableCell>{dateFmt(s.soldAt)}</TableCell>
                        <TableCell className={s.warrantyUntil && !s.warrantyActive ? "text-muted-foreground" : undefined}>
                          {s.warrantyUntil
                            ? `${s.warrantyActive ? t("Warranty until") : t("Warranty expired")} ${s.warrantyUntil}`
                            : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )
          ) : lots.length === 0 ? (
            <EmptyState
              density="compact"
              title={t("No lots yet")}
              description={t("Receive stock with lot allocations to register batches.")}
            />
          ) : (
            <div className="kleaf-inset-list max-h-[50vh] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Lot number")}</TableHead>
                    <TableHead className="text-right">{t("Remaining")}</TableHead>
                    <TableHead className="text-right">{t("Received")}</TableHead>
                    <TableHead>{t("Expires")}</TableHead>
                    <TableHead>{t("Received on")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lots.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="font-mono text-xs font-medium">{l.lotNumber}</TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">{l.quantityRemaining}</TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">{l.quantityReceived}</TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-2">
                          {l.expiryDate ?? t("No expiry")}
                          {l.expiryDate && l.expiryDate < today && l.quantityRemaining > 0 ? (
                            <Badge variant="destructive">{t("Expired")}</Badge>
                          ) : null}
                        </span>
                      </TableCell>
                      <TableCell>{dateFmt(l.receivedAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
        <FormDialogFooter>
          <Button variant="outline" onClick={onClose}>
            <XIcon />
            {t("Close")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
