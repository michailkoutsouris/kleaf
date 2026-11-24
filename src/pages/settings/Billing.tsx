import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import PageTransition from "@/components/PageTransition";
import { PageHeader } from "@/components/ui/glass";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/section-header";
import { Button } from "@/components/ui/button";
import { PlanTierCards } from "@/components/billing/PlanTierCards";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { useToast } from "@/hooks/use-toast";
import { useOrgRole } from "@/hooks/useOrgRole";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  BILLING_NOTE,
  CREDIT_NOTE,
  FEATURE_PLAN_BADGES,
  planLabel,
} from "@/lib/plans";
import type { CreditMeter, Entitlements } from "@/lib/billing-storage";
import { openBillingPortal, startTopUp } from "@/lib/billing-storage";
import {
  hasSuccessfulBillingCheckout,
  reconcileBillingCheckout,
} from "@/lib/billing-reconciliation";

const STATUS_COPY: Record<string, { label: string; tone: string; help: string }> = {
  active: {
    label: "Active",
    tone: "bg-primary/10 text-primary",
    help: "Your subscription is active.",
  },
  trialing: {
    label: "Trial",
    tone: "bg-primary/10 text-primary",
    help: "Your trial is active until the listed reset date.",
  },
  past_due: {
    label: "Past due",
    tone: "bg-destructive/10 text-destructive",
    help: "Update your payment method to avoid interrupted billing features.",
  },
  canceled: {
    label: "Canceled",
    tone: "bg-muted text-muted-foreground",
    help: "Your subscription has been canceled. Choose a plan to reactivate.",
  },
  paused: {
    label: "Paused",
    tone: "bg-destructive/10 text-destructive",
    help: "Billing is paused. Manage billing or choose a plan to resume.",
  },
};

export default function Billing() {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const { canManage } = useOrgRole();
  const [busy, setBusy] = useState<"portal" | "topup" | null>(null);
  const [isReconcilingCheckout, setIsReconcilingCheckout] = useState(false);

  const { data: ent, refetch: refetchEntitlements } = useRpcQuery<Entitlements>(
    api.billing.getEntitlements,
  );
  const { data: meter, refetch: refetchCreditMeter } = useRpcQuery<CreditMeter>(
    api.billing.getCreditMeter,
  );

  const manageBilling = async () => {
    setBusy("portal");
    try {
      window.location.href = await openBillingPortal();
    } catch (err) {
      toast({
        title: t("Couldn't open the billing portal"),
        description: t(err instanceof Error ? err.message : "Please try again."),
        variant: "destructive",
      });
      setBusy(null);
    }
  };

  const buyTopUp = async () => {
    setBusy("topup");
    try {
      window.location.href = await startTopUp();
    } catch (err) {
      toast({
        title: t("Couldn't start top-up"),
        description: t(err instanceof Error ? err.message : "Please try again."),
        variant: "destructive",
      });
      setBusy(null);
    }
  };

  const allowance = meter?.allowance ?? null;
  const topupRemaining = meter?.topupRemaining ?? 0;
  const remaining = meter?.remaining ?? null;
  const totalAvailable = allowance != null ? allowance + topupRemaining : null;
  const pct =
    totalAvailable && remaining != null
      ? Math.max(0, Math.min(100, Math.round((remaining / totalAvailable) * 100)))
      : null;
  const seatsUnlimited = !Number.isFinite(ent?.seats ?? Infinity);
  const status = ent?.status ?? "active";
  const statusCopy = STATUS_COPY[status] ?? {
    label: status,
    tone: "bg-muted text-muted-foreground",
    help: "Review your billing status.",
  };
  const seatsUsed = ent?.seatsUsed ?? 0;
  const seatLimit = ent?.seats ?? null;
  const seatsLeft =
    seatLimit != null && Number.isFinite(seatLimit)
      ? Math.max(0, seatLimit - seatsUsed)
      : null;
  const canOpenPortal = Boolean(ent?.hasBillingPortal || (ent?.plan && ent.plan !== "free"));
  const refreshBilling = useCallback(async () => {
    await Promise.all([refetchEntitlements(), refetchCreditMeter()]);
  }, [refetchCreditMeter, refetchEntitlements]);

  const returnedFromSuccessfulCheckout = hasSuccessfulBillingCheckout(location.search);
  useEffect(() => {
    if (!returnedFromSuccessfulCheckout) return;

    let cancelled = false;
    setIsReconcilingCheckout(true);
    void reconcileBillingCheckout(refreshBilling, {
      isCancelled: () => cancelled,
    }).finally(() => {
      if (cancelled) return;
      setIsReconcilingCheckout(false);
      navigate(
        { pathname: location.pathname, hash: location.hash },
        { replace: true },
      );
    });

    return () => {
      cancelled = true;
    };
  }, [location.hash, location.pathname, navigate, refreshBilling, returnedFromSuccessfulCheckout]);

  return (
    <PageTransition>
      <div className="korvin-page">
        <PageHeader
          kicker={t("Subscriptions & usage")}
          title={t("Subscriptions & usage")}
          description={t("Your plan, B.R.O. AI credits, and payment management.")}
        />

        {isReconcilingCheckout ? (
          <p className="text-sm text-muted-foreground" role="status">
            {t("Updating your subscription and credit balance…")}
          </p>
        ) : null}

        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="korvin-eyebrow">{t("Current plan")}</p>
              <p className="text-2xl font-semibold tracking-[-0.02em]">
                {planLabel(ent?.plan ?? "free")}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", statusCopy.tone)}>
                  {t(statusCopy.label)}
                </span>
                <p className="text-xs text-muted-foreground">{t(statusCopy.help)}</p>
              </div>
            </div>
            {canManage ? (
              <div className="flex flex-wrap gap-2">
                {canOpenPortal ? (
                  <Button onClick={manageBilling} disabled={busy !== null}>
                    {busy === "portal" ? t("Opening…") : t("Manage subscription")}
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    onClick={() => document.getElementById("plans")?.scrollIntoView({ behavior: "smooth" })}
                  >
                    {t("Choose a paid plan")}
                  </Button>
                )}
              </div>
            ) : null}
          </CardHeader>
        </Card>

        <Card>
          <CardContent className="space-y-3 py-5">
            <div className="flex items-center justify-between gap-3">
              <p className="korvin-eyebrow">{t("B.R.O. AI credits")}</p>
              <p className="text-sm text-muted-foreground">
                {remaining == null
                  ? t("Unlimited")
                  : `${remaining.toLocaleString()} ${t("credits remaining")}`}
              </p>
            </div>
            {pct != null ? (
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={cn("h-full rounded-full", pct > 20 ? "bg-primary" : "bg-destructive")}
                  style={{ width: `${pct}%` }}
                />
              </div>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {meter?.paused
                ? t("Credits exhausted — B.R.O. is paused until you top up or upgrade.")
                : t("B.R.O. usage is measured in agent credits.")}
              {ent?.periodEnd
                ? ` · ${t("Resets")} ${new Date(ent.periodEnd).toLocaleDateString()}`
                : ""}
            </p>
            {topupRemaining > 0 ? (
              <p className="text-xs text-muted-foreground">
                {`${topupRemaining.toLocaleString()} ${t("top-up credits remaining")}`}
              </p>
            ) : null}
            {canManage ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  variant={meter?.paused ? "default" : "outline"}
                  onClick={buyTopUp}
                  disabled={busy !== null}
                >
                  {busy === "topup" ? t("Opening…") : t("Buy top-up")}
                </Button>
                {meter?.paused ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={manageBilling}
                    disabled={busy !== null || !canOpenPortal}
                  >
                    {t("Manage subscription")}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between gap-3 py-5">
            <div className="space-y-1">
              <p className="korvin-eyebrow">{t("Seats")}</p>
              <p className="text-sm text-muted-foreground">
                {seatsUnlimited
                  ? t("Unlimited")
                  : `${seatsUsed.toLocaleString()} / ${seatLimit?.toLocaleString() ?? "—"} ${t("used")}`}
                {!seatsUnlimited && seatsLeft != null
                  ? ` · ${seatsLeft.toLocaleString()} ${t("left")}`
                  : ""}
              </p>
            </div>
            <Button variant="outline" onClick={() => navigate("/settings/organization")}>
              {t("Manage team")}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <p className="korvin-eyebrow">{t("Premium features")}</p>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURE_PLAN_BADGES.map((feature) => {
                const enabled = Boolean(ent?.features?.[feature.key]);
                return (
                  <div
                    key={feature.key}
                    className={cn(
                      "flex min-h-16 items-center justify-between gap-3 rounded-md border border-border p-3",
                      enabled ? "bg-primary/5" : "bg-muted/20",
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{t(feature.label)}</p>
                      <p className="text-xs text-muted-foreground">
                        {enabled ? t("Available in your plan") : t("Upgrade to unlock")}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[0.68rem] font-medium",
                        enabled ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {planLabel(feature.plan)}
                    </span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {canManage ? (
          <section id="plans" className="space-y-4">
            <SectionHeader
              title={t("Choose a plan")}
              description={t("Upgrade, downgrade, or switch plans any time.")}
            />
            <PlanTierCards
              currentPlan={ent?.plan}
              currentBillingPeriod={ent?.billingPeriod}
              onPlanChanged={refreshBilling}
            />
            <p className="text-xs text-muted-foreground">
              {t(CREDIT_NOTE)} {t(BILLING_NOTE)}
            </p>
          </section>
        ) : null}
      </div>
    </PageTransition>
  );
}
