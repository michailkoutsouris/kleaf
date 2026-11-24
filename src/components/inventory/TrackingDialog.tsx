import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { X } from "@/components/ui/phosphor-icons";
import { formatDate } from "@/lib/formats";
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
  const { data: serialData } = useRpcQuery<SerialRecord[]>(
    api.tracking.listSerials,
    { itemId: item?.id ?? "" },
    { enabled: open && mode === "serial" },
  );
  const { data: lotData } = useRpcQuery<LotRecord[]>(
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

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <FormDialogShell
        module="inventory"
        title={mode === "lot" ? t("Lot register") : t("Serial register")}
        description={`${item.name} (${item.sku})`}
        contentClassName="sm:max-w-2xl"
      >
        <div className="space-y-4">
          {mode === "serial" ? (
            <>
              <div className="flex items-center gap-2">
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("Look up any serial number (warranty check)")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void onLookup();
                    }
                  }}
                />
                <Button type="button" variant="outline" onClick={onLookup} disabled={looking || !search.trim()}>
                  {t("Look up")}
                </Button>
              </div>
              {lookupResult !== null ? (
                <div className="korvin-dialog-surface p-3 text-sm">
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
              <div className="max-h-[45vh] overflow-y-auto">
                {serials.length === 0 ? (
                  <p className="py-4 text-sm text-muted-foreground">
                    {t("No serials yet — receive stock with serial numbers to register units.")}
                  </p>
                ) : (
                  <ul className="divide-y">
                    {serials.map((s) => (
                      <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                        <span className="font-mono font-medium">{s.serialNumber}</span>
                        <Badge variant={STATUS_VARIANT[s.status] ?? "outline"}>
                          {t(STATUS_LABELS[s.status] ?? s.status)}
                        </Badge>
                        <span className="text-muted-foreground">
                          {t("Received")} {dateFmt(s.receivedAt)}
                          {s.soldAt ? ` · ${t("Out")} ${dateFmt(s.soldAt)}` : ""}
                          {s.warrantyUntil
                            ? ` · ${s.warrantyActive ? t("Warranty until") : t("Warranty expired")} ${s.warrantyUntil}`
                            : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : (
            <div className="max-h-[50vh] overflow-y-auto">
              {lots.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">
                  {t("No lots yet — receive stock with lot allocations to register batches.")}
                </p>
              ) : (
                <ul className="divide-y">
                  {lots.map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                      <span className="font-mono font-medium">{l.lotNumber}</span>
                      <span>
                        {l.quantityRemaining} / {l.quantityReceived}
                      </span>
                      <span className="text-muted-foreground">
                        {l.expiryDate ? `${t("Expires")} ${l.expiryDate}` : t("No expiry")}
                        {" · "}
                        {t("Received")} {dateFmt(l.receivedAt)}
                      </span>
                      {l.expiryDate && l.expiryDate < new Date().toISOString().slice(0, 10) && l.quantityRemaining > 0 ? (
                        <Badge variant="destructive">{t("Expired")}</Badge>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        <FormDialogFooter>
          <Button variant="outline" onClick={onClose}>
            <X />
            {t("Close")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
