import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* ── Reconciliation primitives ─────────────────────────────────────────
   THE declared / expected / variance vocabulary. Anything that compares a
   user-declared amount against a system-expected amount renders through
   these, so the sign convention (+ = over = success tint, − = short =
   destructive tint) and the mono/tabular numerals live in exactly one
   place. Consumers: RegisterClosureDialog (inline hints under inputs)
   and RegisterClosureWarningDialog (read-only triples). */

const EPSILON = 0.005;

const formatAmount = (value: number, currencyCode?: string | null) =>
  formatNumber(value, {
    style: "currency",
    currency: currencyCode || "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/* ------------------------------------------------------------------ */
/*  VarianceText — signed, tinted amount                               */
/* ------------------------------------------------------------------ */

export function VarianceText({
  variance,
  currencyCode,
  className,
}: {
  variance: number;
  currencyCode?: string | null;
  className?: string;
}) {
  const balanced = Math.abs(variance) < EPSILON;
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
  if (Math.abs(variance) < EPSILON) {
    return <Badge variant="success">{t("Balanced")}</Badge>;
  }
  return (
    <Badge variant="warning">{variance > 0 ? t("Over") : t("Short")}</Badge>
  );
}

/* ------------------------------------------------------------------ */
/*  ReconciliationHint — compact "Expected €X · ±€Y" under an input    */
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
        <span className="font-mono tabular-nums">
          {formatAmount(expected, currencyCode)}
        </span>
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
      className={cn("grid grid-cols-1 gap-3 text-sm sm:grid-cols-3", className)}
    >
      <div>
        <p className="korvin-eyebrow">{t("Declared")}</p>
        <p className="font-mono font-medium tabular-nums">
          {formatAmount(declared, currencyCode)}
        </p>
      </div>
      <div>
        <p className="korvin-eyebrow">{t("Expected")}</p>
        <p className="font-mono font-medium tabular-nums">
          {formatAmount(expected, currencyCode)}
        </p>
      </div>
      <div>
        <p className="korvin-eyebrow">{t("Variance")}</p>
        <p>
          <VarianceText variance={variance} currencyCode={currencyCode} />
        </p>
      </div>
    </div>
  );
}
