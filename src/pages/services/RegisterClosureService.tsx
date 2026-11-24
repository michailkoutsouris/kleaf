import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  CreditCard,
  Upload,
  Euro,
  Plus,
  type LucideIcon,
} from "@/components/ui/phosphor-icons";

import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import RegisterClosuresTable from "@/components/register-closure/RegisterClosuresTable";
import RegisterClosureDialog, {
  type RegisterClosureRecord,
  type RegisterClosureReconciliationData,
} from "@/components/register-closure/RegisterClosureDialog";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MetricTile } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { EmptyState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useAuth } from "@/context/AuthContext";
import { useOrgRole } from "@/hooks/useOrgRole";
import { downloadCsv } from "@/lib/csv-export";
import { getLanguage, t } from "@/lib/i18n";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { formatMoney, getCurrencyLocale } from "@/shared/currency";
import { api } from "@/lib/rpc-api";

const REGISTER_CLOSURE_ACCENT =
  "korvin-page-accent korvin-page-accent-register-closure";

interface RegisterClosureMetricProjection {
  key:
    | "totalCashSales"
    | "totalDeclaredSales"
    | "totalCardSales"
    | "totalCashMismatch";
  title: string;
  value: string;
  icon: LucideIcon;
}

type RegisterClosurePageMetrics = {
  totalCashSales: number;
  totalDeclaredSales: number;
  totalCardSales: number;
  totalCashMismatch: number;
};

const RegisterClosureService = () => {
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();
  const [closureDialog, setClosureDialog] = useState<{
    open: boolean;
    closure?: RegisterClosureRecord;
  }>({ open: false });

  useEffect(() => {
    const appName = "LM Korvin";
    const pageTitle = t("Register Closure");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  // ── Server data (stale-while-revalidate) ────────────────────────────
  const { data: pageData, isPending: registerClosureInitialLoading } =
    useRpcQuery<{
      closures?: RegisterClosureRecord[];
      suggestions?: Array<{
        date: string;
        cashSales: number;
        cardSales: number;
        totalSales: number;
      }>;
      baseRegisterAmount?: number;
      currency?: string;
    }>(
      api.pageData.getRegisterClosurePageData,
      {},
      { enabled: hasOrganization },
    );

  const closures = useMemo(
    () => pageData?.closures ?? [],
    [pageData?.closures],
  );

  // Location names for the line under each closure's date (one closure per
  // location per day, so the location is part of the row's identity).
  const { data: locations } = useRpcQuery<
    Array<{ publicId: string; name: string }>
  >(api.locations.listLocations, {}, { enabled: hasOrganization });
  const locationNames = useMemo(() => {
    const map: Record<string, string> = {};
    const list = Array.isArray(locations) ? locations : [];
    for (const location of list) {
      map[location.publicId] = location.name;
    }
    return map;
  }, [locations]);
  const suggestions = useMemo(
    () => pageData?.suggestions ?? [],
    [pageData?.suggestions],
  );
  const baseRegisterAmount = pageData?.baseRegisterAmount;
  const currency = pageData?.currency;

  // Per-date reconciliation context for the dialog's live Expected/Variance
  // columns — derived from data this page already holds (closures carry the
  // server-computed expected* for their date; suggestions cover dates with
  // recorded sales but no closure yet). Keyed by date because the user can
  // change the date inside the dialog.
  const reconciliation = useMemo<RegisterClosureReconciliationData>(() => {
    const expectedByDate: RegisterClosureReconciliationData["expectedByDate"] =
      {};
    const closuresByDate: RegisterClosureReconciliationData["closuresByDate"] =
      {};
    for (const closure of closures) {
      expectedByDate[closure.date] = {
        totalSales: closure.expectedTotalSales,
        cashSales: closure.expectedCashSales,
        cardSales: closure.expectedCardSales,
      };
      (closuresByDate[closure.date] ??= []).push({
        id: closure.id,
        totalSales: closure.totalSales,
        cardSales: closure.cardSales,
      });
    }
    for (const suggestion of suggestions) {
      expectedByDate[suggestion.date] ??= {
        totalSales: suggestion.totalSales,
        cashSales: suggestion.cashSales,
        cardSales: suggestion.cardSales,
      };
    }
    return { expectedByDate, closuresByDate };
  }, [closures, suggestions]);
  const isLoading = registerClosureInitialLoading;
  const hasResolvedRegisterClosurePage =
    pageData !== undefined;
  const locale = getCurrencyLocale(getLanguage());

  const handleAddClosure = useCallback(() => {
    if (!canEdit) return;
    setClosureDialog({ open: true });
  }, [canEdit]);

  const handleEditClosure = useCallback(
    (closure: RegisterClosureRecord) => {
      if (!canEdit) return;
      setClosureDialog({ open: true, closure });
    },
    [canEdit],
  );

  const handleCloseDialog = useCallback(() => {
    setClosureDialog({ open: false });
  }, []);

  const handleExportCsv = useCallback(() => {
    downloadCsv(
      `lm-korvin-register-closures-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        t("Date"),
        t("Cash Sales"),
        t("Card Sales"),
        t("Total Sales"),
        t("Closing Cash"),
        t("Notes"),
      ],
      closures.map((closure) => [
        closure.date,
        Number(closure.cashSales).toFixed(2),
        Number(closure.cardSales).toFixed(2),
        Number(closure.totalSales).toFixed(2),
        Number(closure.closingCash).toFixed(2),
        closure.notes ?? "",
      ]),
    );
  }, [closures]);

  useSetPageActions(
    hasOrganization && canEdit ? (
      <>
        <Button onClick={handleAddClosure}>
          <AnimatedAddIcon />
          {t("Add Closure")}
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="!h-10 !w-10 shrink-0 grow-0 rounded-md"
          aria-label={t("Export CSV")}
          title={t("Export CSV")}
          onClick={handleExportCsv}
          disabled={closures.length === 0}
        >
          <Upload className="h-4 w-4" />
        </Button>
      </>
    ) : null,
  );

  const metrics = useMemo<RegisterClosurePageMetrics>(() => {
    return {
      totalCashSales: closures.reduce(
        (sum, closure) => sum + closure.cashSales,
        0,
      ),
      totalDeclaredSales: closures.reduce(
        (sum, closure) => sum + closure.totalSales,
        0,
      ),
      totalCardSales: closures.reduce(
        (sum, closure) => sum + closure.cardSales,
        0,
      ),
      totalCashMismatch: closures.reduce(
        (sum, closure) =>
          sum +
          closure.warnings.reduce((warningSum, warning) => {
            if (warning.type !== "cash_total_mismatch") {
              return warningSum;
            }

            return warningSum + Math.abs(warning.variance);
          }, 0),
        0,
      ),
    };
  }, [closures]);

  const formatMetricAmount = useCallback(
    (amount: number) => formatMoney(amount, currency, { locale }),
    [currency, locale],
  );

  const registerClosureMetrics: RegisterClosureMetricProjection[] = [
    {
      key: "totalDeclaredSales",
      title: t("Total Declared Sales"),
      value: isLoading ? "-" : formatMetricAmount(metrics.totalDeclaredSales),
      icon: Euro,
    },
    {
      key: "totalCardSales",
      title: t("Total Card Sales"),
      value: isLoading ? "-" : formatMetricAmount(metrics.totalCardSales),
      icon: CreditCard,
    },
    {
      key: "totalCashSales",
      title: t("Total Cash Sales"),
      value: isLoading ? "-" : formatMetricAmount(metrics.totalCashSales),
      icon: Banknote,
    },
    {
      key: "totalCashMismatch",
      title: t("Total Cash Mismatch"),
      value: isLoading ? "-" : formatMetricAmount(metrics.totalCashMismatch),
      icon: AlertTriangle,
    },
  ];

  const hasRegisterClosureRows = closures.length > 0 || suggestions.length > 0;
  const showInitialSkeleton = registerClosureInitialLoading;

  return (
    <>
      <ServicePageShell
        backgroundClassName={REGISTER_CLOSURE_ACCENT}
        kicker={t("Daily register reconciliation")}
        title={t("Register Closure")}
        description={t(
          "Record and reconcile daily register closings against recorded sales.",
        )}
        showInitialSkeleton={showInitialSkeleton}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
          />
        }
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState
            description={t(
              "Create your organization first to unlock register closure tracking.",
            )}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            {registerClosureMetrics.map((metric) => (
              <MetricTile
                key={metric.key}
                title={metric.title}
                value={
                  <span className="font-mono tabular-nums">{metric.value}</span>
                }
                icon={metric.icon}
              />
            ))}
          </div>
        }
      >
        <div className="space-y-4 section-change">
          <SectionHeader title={t("Closing log")} />

          {!hasRegisterClosureRows && hasResolvedRegisterClosurePage && !isLoading ? (
            <Card>
              <CardContent className="py-10">
                <EmptyState
                  icon={<StaticModuleIcon module="register-closure" className="h-10 w-10" />}
                  title={t("No register closures yet")}
                  description={t(
                    "Add your first register closure to start tracking daily reconciliation.",
                  )}
                />
              </CardContent>
            </Card>
          ) : (
            <RegisterClosuresTable
              closures={closures}
              suggestions={suggestions}
              baseRegisterAmount={baseRegisterAmount ?? 100}
              locationNames={locationNames}
              onEdit={handleEditClosure}
              canManage={canEdit}
            />
          )}
        </div>
      </ServicePageShell>

      <RegisterClosureDialog
        open={closureDialog.open}
        onClose={handleCloseDialog}
        closure={closureDialog.closure}
        baseRegisterAmount={baseRegisterAmount}
        reconciliation={reconciliation}
        isMultiLocation={(locations?.length ?? 0) > 1}
      />
    </>
  );
};

export default RegisterClosureService;
