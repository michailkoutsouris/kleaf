import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { DetailSkeleton, PageSkeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/state";
import { cn } from "@/lib/utils";

/* ── THE page shell (DESIGN.md, "Recipes") ─────────────────────────────
   Every module page is one of these. It hands the title to the page head
   and lays the page out in a fixed order: the metric tiles, then the
   content. `state` replaces both: "loading" shows the page's shape as a
   skeleton (`skeleton`, else the list or detail page's default), "error"
   one message and Try again (`onRetry`).

   • A LIST page passes `title`: the page head shows it as the h1. Its
     primary action goes to the head through `useSetPageActions`.
   • A DETAIL page also passes `breadcrumbs` (`<Breadcrumbs>`): the head
     shows the trail and the record's heading stays in the page, with
     `media` (its avatar) beside it and `description` (`<DetailFacts>`,
     one line of key facts) under it. A record that is not there is a
     `ZeroState` in the content, not an error.
   • A page and its content share a centered width limit in the panel.
     `width="narrow"` is available for short, text-focused pages. */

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
  /** A detail page's one status badge, after its heading. */
  badge?: ReactNode;
  metrics?: ReactNode;
  /** The first load is running, or it failed: shown instead of the metrics and the content. */
  state?: "ready" | "loading" | "error";
  /** The page's own loading shape, when it is not a list or a detail page. */
  skeleton?: ReactNode;
  onRetry?: () => void;
  /** "content": the content column (`--content-max`); "narrow": a readable column for settings and step-by-step pages. */
  width?: "content" | "narrow";
  className?: string;
  children?: ReactNode;
}

const ServicePageShell = ({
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
    <PageHeader title={title} description={description} actions={actions} breadcrumbs={breadcrumbs} media={media} badge={badge} />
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
