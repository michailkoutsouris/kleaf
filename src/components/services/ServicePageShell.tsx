import type { ReactNode } from "react";
import { AlertCircle, RefreshCw } from "@/components/ui/phosphor-icons";

import PageTransition from "@/components/PageTransition";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/glass";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { useSetPageBackground } from "@/context/PageBackgroundContext";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const OPERATION_PAGE_ACCENTS = {
  operations: "korvin-page-accent korvin-page-accent-operations",
  accommodation: "korvin-page-accent korvin-page-accent-accommodation",
  inventory: "korvin-page-accent korvin-page-accent-inventory",
  productsServices: "korvin-page-accent korvin-page-accent-products-services",
  customers: "korvin-page-accent korvin-page-accent-customers",
  personnel: "korvin-page-accent korvin-page-accent-personnel",
  locations: "korvin-page-accent korvin-page-accent-locations",
  quotes: "korvin-page-accent korvin-page-accent-quotes",
  crm: "korvin-page-accent korvin-page-accent-crm",
  invoicing: "korvin-page-accent korvin-page-accent-invoicing",
  sales: "korvin-page-accent korvin-page-accent-sales",
  suppliersOrders: "korvin-page-accent korvin-page-accent-suppliers-orders",
  registerClosure: "korvin-page-accent korvin-page-accent-register-closure",
  vehicles: "korvin-page-accent korvin-page-accent-vehicles",
  appointments: "korvin-page-accent korvin-page-accent-appointments",
  calendar: "korvin-page-accent korvin-page-accent-calendar",
  reports: "korvin-page-accent korvin-page-accent-reports",
  history: "korvin-page-accent korvin-page-accent-history",
} as const;

const NEUTRAL_PAGE_ACCENT = "korvin-page-accent korvin-page-accent-neutral";

interface ServicePageShellProps {
  kicker?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: ReactNode;
  metrics?: ReactNode;
  loadError?: string | null;
  onRetry?: () => void;
  showInitialSkeleton?: boolean;
  initialSkeleton?: ReactNode;
  showFatalError?: boolean;
  fatalErrorTitle?: string;
  fatalErrorDescription?: ReactNode;
  fatalErrorIcon?: ReactNode;
  fatalErrorAction?: ReactNode;
  showEmptyState?: boolean;
  emptyState?: ReactNode;
  backgroundClassName?: string;
  backgroundGradient?: string;
  className?: string;
  children?: ReactNode;
}

interface ServicePageInitialSkeletonProps {
  metricsCount?: number;
  metricsGridClassName?: string;
  contentHeightClassName?: string;
}

const ServicePageInitialSkeleton = ({
  metricsCount = 4,
  metricsGridClassName = "korvin-metric-grid",
  contentHeightClassName = "h-[320px]",
}: ServicePageInitialSkeletonProps) => {
  return (
    <div className="space-y-4">
      <div className={metricsGridClassName}>
        {Array.from({ length: metricsCount }).map((_, index) => (
          <Card key={`service-metric-loading-${index}`}>
            <CardHeader className="space-y-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-7 w-28" />
            </CardHeader>
          </Card>
        ))}
      </div>
      <Card>
        <CardContent className="space-y-3 py-5">
          <Skeleton className="h-10 w-full" />
          <Skeleton className={cn("w-full", contentHeightClassName)} />
        </CardContent>
      </Card>
    </div>
  );
};

const ServicePageShell = ({
  kicker,
  title,
  description,
  actions,
  breadcrumbs,
  metrics,
  loadError,
  onRetry,
  showInitialSkeleton = false,
  initialSkeleton,
  showFatalError = false,
  fatalErrorTitle,
  fatalErrorDescription,
  fatalErrorIcon,
  fatalErrorAction,
  showEmptyState = false,
  emptyState,
  backgroundClassName,
  backgroundGradient,
  className,
  children,
}: ServicePageShellProps) => {
  // Layout is hoisted above the routes (App.tsx). Pages register their accent
  // through the page-background context instead of the old Layout prop, and
  // the persistent Layout's <main> picks it up.
  useSetPageBackground(backgroundClassName, backgroundGradient);

  return (
    <PageTransition>
      <div className={cn("korvin-page w-full", className)}>
        {breadcrumbs ? (
          <div className="text-sm text-muted-foreground">{breadcrumbs}</div>
        ) : null}

        <PageHeader
          kicker={kicker}
          title={title}
          description={description}
          actions={actions}
        />

        {loadError && !showFatalError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>{t("Error")}</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-3">
              <span>{loadError}</span>
              {onRetry ? (
                <Button variant="outline" size="sm" onClick={onRetry}>
                  {t("Refresh")}
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        {showInitialSkeleton
          ? initialSkeleton || <ServicePageInitialSkeleton />
          : null}

        {showFatalError ? (
          <Card>
            <CardContent className="py-10">
              <EmptyState
                icon={fatalErrorIcon || <AlertCircle className="h-5 w-5" />}
                title={
                  fatalErrorTitle ||
                  t("Unable to load this page right now.")
                }
                description={fatalErrorDescription}
                action={
                  fatalErrorAction ||
                  (onRetry ? (
                    <Button onClick={onRetry}>
                      <RefreshCw className="h-4 w-4" />
                      {t("Refresh")}
                    </Button>
                  ) : null)
                }
              />
            </CardContent>
          </Card>
        ) : null}

        {!showInitialSkeleton && !showFatalError ? (
          <>
            {metrics ? <div>{metrics}</div> : null}
            {showEmptyState && emptyState ? emptyState : children}
          </>
        ) : null}
      </div>
    </PageTransition>
  );
};

export { ServicePageShell, ServicePageInitialSkeleton };
export { OPERATION_PAGE_ACCENTS };
export { NEUTRAL_PAGE_ACCENT };
