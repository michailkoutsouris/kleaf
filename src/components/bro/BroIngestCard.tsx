import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  CheckCircle2,
  CircleOff,
  FileText,
  Loader2,
} from "@/components/ui/phosphor-icons";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import type { BroIngestDecisions, BroIngestJob } from "@/lib/bro-client";

interface BroIngestCardProps {
  job: BroIngestJob;
  busy: boolean;
  onApply: (decisions: BroIngestDecisions) => void;
}

/** Progress → preview (with per-row toggles) → outcome, for one bulk import. */
export function BroIngestCard({ job, busy, onApply }: BroIngestCardProps) {
  const [suppliersOn, setSuppliersOn] = useState<Record<string, boolean>>({});
  const [billsOn, setBillsOn] = useState<Record<number, boolean>>({});
  const [itemsOn, setItemsOn] = useState<Record<number, boolean>>({});

  const doneFiles = job.files.filter((f) => f.status !== "pending").length;
  const failedFiles = job.files.filter((f) => f.status === "failed").length;

  const supplierOn = (ref: string, dflt = true) => suppliersOn[ref] ?? dflt;
  const billOn = (idx: number, duplicate?: boolean) => billsOn[idx] ?? !duplicate;
  const itemOn = (idx: number) => itemsOn[idx] ?? true;

  const counts = useMemo(() => {
    const plan = job.plan;
    if (!plan) return null;
    return {
      suppliers: plan.suppliers.filter((s) => s.action === "create" && supplierOn(s.ref)).length,
      bills: plan.bills.filter((b) => billOn(b.idx, b.duplicate)).length,
      items: plan.items.filter((i) => itemOn(i.idx)).length,
    };
  }, [job.plan, suppliersOn, billsOn, itemsOn]);

  const apply = () => {
    const decisions: BroIngestDecisions = { suppliers: {}, bills: {}, items: {} };
    for (const s of job.plan?.suppliers ?? []) decisions.suppliers![s.ref] = supplierOn(s.ref);
    for (const b of job.plan?.bills ?? []) decisions.bills![b.idx] = billOn(b.idx, b.duplicate);
    for (const i of job.plan?.items ?? []) decisions.items![i.idx] = itemOn(i.idx);
    onApply(decisions);
  };

  return (
    <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
      <div className="flex items-center gap-2">
        <FileText className="h-4 w-4 shrink-0 text-primary" />
        <p className="min-w-0 flex-1 truncate font-medium">
          {t("Bulk import")} · {job.files.length} {t("files")}
        </p>
        {job.status === "extracting" || job.status === "applying" ? (
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
        ) : null}
      </div>

      {/* extracting */}
      {job.status === "extracting" ? (
        <div className="space-y-1.5">
          <div className="h-1.5 overflow-hidden rounded-full bg-border">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${Math.round((doneFiles / Math.max(job.files.length, 1)) * 100)}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {t("Reading documents…")} {doneFiles}/{job.files.length}
            {failedFiles > 0 ? ` · ${failedFiles} ${t("failed")}` : ""}
          </p>
        </div>
      ) : null}

      {/* preview */}
      {job.status === "ready" && job.plan ? (
        <div className="space-y-3">
          {job.plan.suppliers.length > 0 ? (
            <section className="space-y-1">
              <p className="korvin-eyebrow">{t("Suppliers")}</p>
              {job.plan.suppliers.map((s) => (
                <label key={s.ref} className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5">
                  {s.action === "create" ? (
                    <Checkbox
                      checked={supplierOn(s.ref)}
                      onCheckedChange={(v) => setSuppliersOn((p) => ({ ...p, [s.ref]: v === true }))}
                    />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {s.name}
                    {s.taxId ? <span className="text-muted-foreground"> · {s.taxId}</span> : null}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {s.action === "create" ? t("new") : `${t("exists")} (${s.existingId})`}
                  </span>
                </label>
              ))}
            </section>
          ) : null}

          {job.plan.bills.length > 0 ? (
            <section className="space-y-1">
              <p className="korvin-eyebrow">{t("Bills")}</p>
              {job.plan.bills.map((b) => (
                <label
                  key={b.idx}
                  className={cn(
                    "flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5",
                    b.duplicate && "opacity-80",
                  )}
                >
                  <Checkbox
                    checked={billOn(b.idx, b.duplicate)}
                    onCheckedChange={(v) => setBillsOn((p) => ({ ...p, [b.idx]: v === true }))}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {b.fileName}
                    {b.docNumber ? <span className="text-muted-foreground"> · {b.docNumber}</span> : null}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums">
                    {b.amount.toFixed(2)}€ · {b.date} · {t(b.status)}
                    {b.duplicate ? ` · ${t("possible duplicate")}` : ""}
                  </span>
                </label>
              ))}
            </section>
          ) : null}

          {job.plan.items.length > 0 ? (
            <section className="space-y-1">
              <p className="korvin-eyebrow">{t("Stock items")}</p>
              {job.plan.items.map((i) => (
                <label key={i.idx} className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5">
                  <Checkbox
                    checked={itemOn(i.idx)}
                    onCheckedChange={(v) => setItemsOn((p) => ({ ...p, [i.idx]: v === true }))}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {i.name}
                    {i.sku ? <span className="text-muted-foreground"> · {i.sku}</span> : null}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {i.action === "create" ? t("new item") : t("restock")} +{i.quantity}
                  </span>
                </label>
              ))}
            </section>
          ) : null}

          {job.plan.warnings.length > 0 ? (
            <details className="text-xs text-muted-foreground">
              <summary>{t("Warnings")} ({job.plan.warnings.length})</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {job.plan.warnings.slice(0, 12).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </details>
          ) : null}

          <Button type="button" size="sm" className="w-full" disabled={busy} onClick={apply}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            {t("Apply import")}
            {counts ? ` (${counts.suppliers + counts.bills + counts.items})` : ""}
          </Button>
        </div>
      ) : null}

      {/* outcome */}
      {job.status === "done" && job.result ? (
        <div className="space-y-1 text-xs">
          {(
            [
              [t("Suppliers"), job.result.suppliers],
              [t("Bills"), job.result.bills],
              [t("Stock items"), job.result.items],
            ] as const
          ).map(([label, rows]) => {
            const okCount = rows.filter((r) => r.ok && !r.skipped).length;
            const failCount = rows.filter((r) => !r.ok && !r.skipped).length;
            return (
              <p key={label} className="flex items-center gap-1.5">
                {failCount === 0 ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <CircleOff className="h-3.5 w-3.5 text-destructive" />
                )}
                {label}: {okCount} {t("applied")}
                {failCount > 0 ? `, ${failCount} ${t("failed")}` : ""}
              </p>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
