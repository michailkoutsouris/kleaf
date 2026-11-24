import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Check, CircleOff, Clock, Sparkles } from "@/components/ui/phosphor-icons";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ACTION_ACCENTS,
  ActionsDialog,
} from "@/components/ui/actions-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/context/AuthContext";
import { useOrgRole } from "@/hooks/useOrgRole";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  ANNUAL_NOTE,
  PLAN_TIERS,
  PLAN_ORDER,
  isCheckoutPlan,
  periodLabelForPeriod,
  priceLabelForPeriod,
  type BillingPeriod,
  type PlanKey,
} from "@/lib/plans";
import { cancelSubscription, startCheckout } from "@/lib/billing-storage";
import { EnterpriseLeadDialog } from "@/components/billing/EnterpriseLeadDialog";

/** The plan tier grid + subscribe flow. Shared by the public /pricing page and
 *  the in-app Billing settings section. Pass `currentPlan` to badge the active
 *  tier and disable its button. */
export function PlanTierCards({
  currentPlan,
  currentBillingPeriod,
  onPlanChanged,
}: {
  currentPlan?: string;
  currentBillingPeriod?: BillingPeriod | null;
  onPlanChanged?: () => void | Promise<void>;
}) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const { authResolution } = useAuth();
  const { canManage } = useOrgRole();
  const [busy, setBusy] = useState<string | null>(null);
  const [leadOpen, setLeadOpen] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [downgradeMode, setDowngradeMode] = useState<
    "period_end" | "immediate" | null
  >(null);
  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>("monthly");
  const currentPlanKey = PLAN_ORDER[currentPlan as PlanKey] != null
    ? (currentPlan as PlanKey)
    : "free";
  const isPaidCurrentPlan = PLAN_ORDER[currentPlanKey] > PLAN_ORDER.free;

  const planActionLabel = (tierKey: PlanKey) => {
    if (
      currentPlan === tierKey &&
      (currentBillingPeriod ?? "monthly") === billingPeriod
    ) {
      return t("Current plan");
    }
    if (tierKey === "free") {
      return isPaidCurrentPlan ? t("Downgrade") : t("Included");
    }
    const currentRank = PLAN_ORDER[currentPlanKey];
    const targetRank = PLAN_ORDER[tierKey];
    if (targetRank > currentRank) return t("Upgrade");
    if (targetRank < currentRank) return t("Downgrade");
    if ((currentBillingPeriod ?? "monthly") === "annual" && billingPeriod === "monthly") {
      return t("Downgrade");
    }
    return t("Upgrade");
  };

  const changePlan = async (planKey: string) => {
    if (!isCheckoutPlan(planKey)) return;
    if (authResolution !== "authenticated") {
      navigate("/login");
      return;
    }
    if (!canManage) {
      toast({
        title: t("Only owners and admins can change the plan"),
        description: t("Ask an owner or admin to change the plan."),
        variant: "destructive",
      });
      return;
    }
    setBusy(planKey);
    try {
      window.location.href = await startCheckout(planKey, billingPeriod);
    } catch (err) {
      toast({
        title: t("Couldn't start checkout"),
        description: t(err instanceof Error ? err.message : "Please try again."),
        variant: "destructive",
      });
      setBusy(null);
    }
  };

  const downgradeToFree = async (mode: "period_end" | "immediate") => {
    if (authResolution !== "authenticated") {
      navigate("/login");
      return;
    }
    if (!canManage) {
      toast({
        title: t("Only owners and admins can change the plan"),
        description: t("Ask an owner or admin to change the plan."),
        variant: "destructive",
      });
      return;
    }
    setBusy(`free-${mode}`);
    try {
      await cancelSubscription(mode);
      toast({
        title: mode === "period_end" ? t("Cancellation scheduled") : t("Subscription canceled"),
        description:
          mode === "period_end"
            ? t("Your paid plan stays active until the current billing period ends.")
            : t("Your organization is now on the Free plan."),
      });
      setCancelDialogOpen(false);
      await onPlanChanged?.();
    } catch (err) {
      toast({
        title: t("Couldn't change plan"),
        description: t(err instanceof Error ? err.message : "Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="mb-4 space-y-2">
        <Tabs
          value={billingPeriod}
          onValueChange={(value) => setBillingPeriod(value as BillingPeriod)}
          className="w-full"
        >
          <TabsList aria-label={t("Billing period")} className="w-full">
            {(["monthly", "annual"] as const).map((period) => (
              <TabsTrigger
                key={period}
                value={period}
              >
                {period === "monthly" ? t("Monthly") : t("Annual")}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {billingPeriod === "annual" ? (
          <p className="text-xs text-muted-foreground">{t(ANNUAL_NOTE)}</p>
        ) : null}
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {PLAN_TIERS.map((tier) => {
          const isCurrent =
            currentPlan === tier.key &&
            (currentBillingPeriod ?? "monthly") === billingPeriod;
          const priceLabel = priceLabelForPeriod(tier, billingPeriod);
          const periodLabel = periodLabelForPeriod(tier, billingPeriod);
          return (
            <Card
              key={tier.key}
              className={cn(
                "relative flex flex-col",
                tier.highlight && "border-primary/50 shadow-md",
                isCurrent && "border-primary shadow-md",
              )}
            >
              {!isCurrent && tier.highlight ? (
                <span className="absolute right-4 top-4 inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[0.68rem] font-medium text-primary">
                  <Sparkles className="h-3 w-3" />
                  {t("Most popular")}
                </span>
              ) : null}
              <CardHeader className="space-y-1">
                {/* Tier names are brand names — not translated. */}
                <p className="text-sm font-semibold">{tier.name}</p>
                <p className="flex items-baseline gap-1">
                  <span className="text-2xl font-semibold tracking-[-0.02em]">{priceLabel}</span>
                  {periodLabel ? (
                    <span className="text-xs text-muted-foreground">{t(periodLabel)}</span>
                  ) : null}
                </p>
                {tier.key !== "enterprise" ? (
                  <p className="text-xs text-muted-foreground">{t("VAT included")}</p>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  {tier.credits} {t("credits/mo")} · {tier.seats} {t("seats")}
                </p>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <ul className="space-y-1.5 text-sm">
                  {tier.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <span>{t(f)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-auto">
                  {isCurrent ? (
                    <Button variant="outline" className="w-full" disabled>
                      {t("Current plan")}
                    </Button>
                  ) : tier.key === "free" ? (
                    <Button
                      variant="outline"
                      className="w-full"
                      disabled={busy !== null || !isPaidCurrentPlan}
                      onClick={() => {
                        setDowngradeMode(null);
                        setCancelDialogOpen(true);
                      }}
                    >
                      {planActionLabel(tier.key)}
                    </Button>
                  ) : tier.key === "enterprise" ? (
                    <Button
                      variant="outline"
                      className="w-full"
                      onClick={() => setLeadOpen(true)}
                    >
                      {t("Contact sales")}
                    </Button>
                  ) : (
                    <Button
                      className="w-full"
                      onClick={() => changePlan(tier.key)}
                      disabled={busy !== null}
                    >
                      {busy === tier.key ? t("Redirecting…") : planActionLabel(tier.key)}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
      <EnterpriseLeadDialog open={leadOpen} onOpenChange={setLeadOpen} />
      {/* Universal actions-dialog format: pick a downgrade mode, commit via
          Apply. xl width keeps the long Greek footer labels comfortable. */}
      <ActionsDialog
        open={cancelDialogOpen}
        onClose={() => setCancelDialogOpen(false)}
        contentClassName="sm:max-w-xl"
        busy={busy !== null}
        title={t("Downgrade to Free")}
        description={t(
          "Choose when the paid plan should end. You can keep paid access until the current billing period ends, or cancel immediately.",
        )}
        aria-label={t("Downgrade to Free")}
        sections={[
          {
            key: "mode",
            options: [
              {
                key: "period_end",
                icon: Clock,
                accent: ACTION_ACCENTS.amber,
                title: t("Cancel at period end"),
                description: t(
                  "Keep paid access until the current billing period ends.",
                ),
              },
              {
                key: "immediate",
                icon: CircleOff,
                accent: ACTION_ACCENTS.rose,
                title: t("Cancel immediately"),
                description: t(
                  "End the paid plan now. The workspace drops to Free right away.",
                ),
              },
            ],
          },
        ]}
        selectedKey={downgradeMode}
        onSelect={(key) => setDowngradeMode(key as "period_end" | "immediate")}
        onSubmit={() => {
          if (downgradeMode) void downgradeToFree(downgradeMode);
        }}
        submitLabel={busy !== null ? t("Saving…") : t("Apply")}
        cancelLabel={t("Keep current plan")}
      />
    </>
  );
}
