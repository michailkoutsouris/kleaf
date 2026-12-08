import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Figure } from "@/components/ui/figure";
import { RECONCILIATION_EPSILON } from "@/shared/register-closure";

/* ── Reconciliation primitives ─────────────────────────────────────────
   THE declared / expected / variance vocabulary. Anything that compares a
   user-declared amount against a system-expected amount renders through
   these, so the sign convention (+ = over = success tint, − = short =
   destructive tint) and the mono/tabular numerals live in exactly one
   place. Consumers: RegisterClosureDialog (inline hints under inputs)
   and RegisterClosureWarningDialog (read-only triples). */


const formatAmount = (value: number, currencyCode?: string | null) =>
  formatMoney(value, currencyCode, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ------------------------------------------------------------------ */
/*  VarianceText — signed, tinted amount                               */
/* ------------------------------------------------------------------ */

function VarianceText({
  variance,
  currencyCode,
  className,
}: {
  variance: number;
  currencyCode?: string | null;
  className?: string;
}) {
  const balanced = Math.abs(variance) < RECONCILIATION_EPSILON;
  return (
    <span
      className={cn(
        "font-mono font-semibold tabular-nums",
        balanced
          ? "text-muted-foreground"
          : variance > 0
            ? "text-success"
            : "text-destructive",
        className,
      )}
    >
      {variance > 0 ? "+" : ""}
      {formatAmount(variance, currencyCode)}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/*  VarianceStatusBadge — Over / Short / Balanced chip                 */
/* ------------------------------------------------------------------ */

export function VarianceStatusBadge({ variance }: { variance: number }) {
  if (Math.abs(variance) < RECONCILIATION_EPSILON) {
    return <Badge tone="success">{t("Balanced")}</Badge>;
  }
  return (
    <Badge tone="warning">{variance > 0 ? t("Over") : t("Short")}</Badge>
  );
}

/* ------------------------------------------------------------------ */
/*  ReconciliationHint — compact "Expected X · ±Y" under an input      */
/* ------------------------------------------------------------------ */

export function ReconciliationHint({
  expected,
  variance,
  currencyCode,
  className,
}: {
  /** `null` renders nothing — no expectation known in this context. */
  expected: number | null;
  /** `null` hides the variance part (declared value not entered yet). */
  variance: number | null;
  currencyCode?: string | null;
  className?: string;
}) {
  if (expected == null) return null;
  return (
    <p
      className={cn(
        "flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground",
        className,
      )}
    >
      <span>
        {t("Expected")}{" "}
        <Figure>
          {formatAmount(expected, currencyCode)}
        </Figure>
      </span>
      {variance != null ? (
        <VarianceText
          variance={variance}
          currencyCode={currencyCode}
          className="text-xs"
        />
      ) : null}
    </p>
  );
}

/* ------------------------------------------------------------------ */
/*  ReconciliationTriple — read-only Declared | Expected | Variance    */
/* ------------------------------------------------------------------ */

export function ReconciliationTriple({
  declared,
  expected,
  variance,
  currencyCode,
  className,
}: {
  declared: number;
  expected: number;
  variance: number;
  currencyCode?: string | null;
  className?: string;
}) {
  return (
    <div
      className={cn("grid grid-cols-3 gap-3 text-sm", className)}
    >
      <div>
        <p className="kleaf-eyebrow">{t("Declared")}</p>
        <p className="font-mono font-medium tabular-nums">
          {formatAmount(declared, currencyCode)}
        </p>
      </div>
      <div>
        <p className="kleaf-eyebrow">{t("Expected")}</p>
        <p className="font-mono font-medium tabular-nums">
          {formatAmount(expected, currencyCode)}
        </p>
      </div>
      <div>
        <p className="kleaf-eyebrow">{t("Variance")}</p>
        <p>
          <VarianceText variance={variance} currencyCode={currencyCode} />
        </p>
      </div>
    </div>
  );
}
