import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { DetailSkeleton, PageSkeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/state";
import { t } from "@/lib/i18n";
import { MODULES, type ModuleId } from "@/lib/modules";
import { cn } from "@/lib/utils";

/* ── THE page shell (DESIGN.md, "Recipes") ─────────────────────────────
   Every module page is one of these. It hands the title to the page head
   and lays the page out in a fixed order: the metric tiles, then the
   content. `state` replaces both: "loading" shows the page's shape as a
   skeleton (`skeleton`, else the list or detail page's default), "error"
   one message and Try again (`onRetry`).

   • A module's page passes its `module` id: the head's h1 is the module's
     registry label, as in the sidebar. A page that is no module (Not
     found) passes `title` instead.
   • On a LIST page the h1 is the title. Its
     primary action goes to the head through `useSetPageActions`.
   • A DETAIL page also passes `breadcrumbs` (`<Breadcrumbs>`): the head
     shows the trail and the record's heading stays in the page, with
     `media` (its avatar) beside it and `description` (`<DetailFacts>`,
     one line of key facts) under it. Its `state` is `pageState(reads)`:
     loading while a read is pending, error (with `onRetry`) when one
     failed with nothing cached, ready otherwise; a record that is not
     there (the read succeeded without it) is a `ZeroState` in the
     content, not an error.
   • A page and its content share a centered width limit in the panel.
     `width="narrow"` is available for short, text-focused pages. */

type PageState = "ready" | "loading" | "error";

/** What a page shows for its reads (useRpcQuery results): a failure without data, then a first load, else the page. */
export const pageState = (...reads: { data: unknown; isPending: boolean; isError: boolean }[]): PageState =>
  reads.some((read) => read.data === undefined && read.isError)
    ? "error"
    : reads.some((read) => read.data === undefined && read.isPending)
      ? "loading"
      : "ready";

type ServicePageShellProps = ({ module: ModuleId; title?: never } | { title: ReactNode; module?: never }) & {
  /** A detail page's line under its heading. A list page has none. */
  description?: ReactNode;
  /** In-page actions beside a detail page's heading. */
  actions?: ReactNode;
  /** A detail page's trail, shown in the page head. */
  breadcrumbs?: ReactNode;
  /** A detail page's avatar or icon tile, beside its heading. */
  media?: ReactNode;
  /** A detail page's one status badge, after its heading. */
  badge?: ReactNode;
  metrics?: ReactNode;
  /** The first load is running, or it failed: shown instead of the metrics and the content. */
  state?: PageState;
  /** The page's own loading shape, when it is not a list or a detail page. */
  skeleton?: ReactNode;
  onRetry?: () => void;
  /** "content": the content column (`--content-max`); "narrow": a readable column for settings and step-by-step pages. */
  width?: "content" | "narrow";
  className?: string;
  children?: ReactNode;
};

const ServicePageShell = ({
  module,
  title,
  description,
  actions,
  breadcrumbs,
  media,
  badge,
  metrics,
  state = "ready",
  skeleton,
  onRetry,
  width = "content",
  className,
  children,
}: ServicePageShellProps) => (
  <div className={cn("kleaf-page kleaf-page-in w-full", className)} data-width={width}>
    <PageHeader title={module ? t(MODULES[module].label) : title} description={description} actions={actions} breadcrumbs={breadcrumbs} media={media} badge={badge} />
    {state === "loading" ? (skeleton ?? (breadcrumbs ? <DetailSkeleton /> : <PageSkeleton />)) : null}
    {state === "error" ? (
      <Card>
        <ErrorState className="py-10" onRetry={onRetry} />
      </Card>
    ) : null}
    {state === "ready" ? (
      <>
        {metrics ? <div>{metrics}</div> : null}
        {children}
      </>
    ) : null}
  </div>
);

export { ServicePageShell };
