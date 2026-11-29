import type { ReactNode } from "react";
import { AlertCircle, RefreshCw } from "@/components/ui/phosphor-icons";

import PageTransition from "@/components/PageTransition";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { DetailSkeleton, PageSkeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* ── THE page shell (DESIGN.md, "Recipes") ─────────────────────────────
   Every module page is one of these. It hands the title to the page head
   and lays the page out in a fixed order: a refresh error, then the
   metric tiles, then the content. While the first load runs it shows
   the page's shape as a skeleton; a load that failed outright shows one
   message and a way to retry.

   • A LIST page passes `title`: the page head shows it as the h1. Its
     primary action goes to the head through `useSetPageActions`.
   • A DETAIL page also passes `breadcrumbs` (`<Breadcrumbs>`): the head
     shows the trail and the record's heading stays in the page, with
     `media` (its avatar) beside it and `description` (`<DetailFacts>`,
     one line of key facts) under it.
   • A page keeps to the content column, centred in the panel; only its
     one wide component leaves it (`DataTable wide`, `.korvin-bleed`).
     `width="narrow"` keeps a settings or step-by-step page to a readable
     column. */

interface ServicePageShellProps {
  title: ReactNode;
  /** A detail page's line under its heading. A list page has none. */
  description?: ReactNode;
  /** In-page actions beside a detail page's heading. */
  actions?: ReactNode;
  /** A detail page's trail, shown in the page head. */
  breadcrumbs?: ReactNode;
  /** A detail page's avatar or icon tile, beside its heading. */
  media?: ReactNode;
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
  /** "content": the content column (`--content-max`); "narrow": a readable column for settings and step-by-step pages. */
  width?: "content" | "narrow";
  className?: string;
  children?: ReactNode;
}

interface ServicePageInitialSkeletonProps {
  metricsCount?: number;
}

/** A list page's first load: tiles, the toolbar's place and the table. */
const ServicePageInitialSkeleton = ({ metricsCount = 4 }: ServicePageInitialSkeletonProps) => (
  <PageSkeleton metrics={metricsCount} />
);

const ServicePageShell = ({
  title,
  description,
  actions,
  breadcrumbs,
  media,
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
  width = "content",
  className,
  children,
}: ServicePageShellProps) => {
  return (
    <PageTransition>
      <div className={cn("korvin-page w-full", className)} data-width={width}>
        <PageHeader title={title} description={description} actions={actions} breadcrumbs={breadcrumbs} media={media} />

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

        {showInitialSkeleton ? initialSkeleton || (breadcrumbs ? <DetailSkeleton /> : <PageSkeleton />) : null}

        {showFatalError ? (
          <Card>
            <CardContent className="py-10">
              <EmptyState
                icon={fatalErrorIcon || <AlertCircle className="h-5 w-5" />}
                title={fatalErrorTitle || t("Unable to load this page right now.")}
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
