import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Lock } from "@/components/ui/phosphor-icons";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { FEATURE_PLAN_BADGES, planLabel, type PremiumFeatureKey } from "@/lib/plans";
import type { Entitlements } from "@/lib/billing-storage";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const featureByKey = new Map(FEATURE_PLAN_BADGES.map((feature) => [feature.key, feature]));

export function usePremiumFeatureAccess() {
  const query = useRpcQuery<Entitlements>(api.billing.getEntitlements, {}, {
    staleTime: 30_000,
  });

  return {
    ...query,
    isResolved: Boolean(query.data) && !query.isPending && !query.isError,
    hasFeature: (feature: PremiumFeatureKey) =>
      Boolean(query.data?.features?.[feature]),
  };
}

interface PremiumFeatureBadgeProps {
  feature: PremiumFeatureKey;
  className?: string;
}

export function PremiumFeatureBadge({ feature, className }: PremiumFeatureBadgeProps) {
  const { hasFeature, isResolved } = usePremiumFeatureAccess();
  const definition = featureByKey.get(feature);

  if (!definition || !isResolved || hasFeature(feature)) return null;

  return (
    <Badge
      icon={Lock}
      variant="warning"
      className={cn("max-w-full gap-1.5", className)}
    >
      <span className="truncate">{t(definition.label)}</span>
      <span className="shrink-0 text-foreground/70">{planLabel(definition.plan)}</span>
    </Badge>
  );
}

interface PremiumFeatureLockedStateProps {
  feature: PremiumFeatureKey;
  className?: string;
}

export function PremiumFeatureLockedState({
  feature,
  className,
}: PremiumFeatureLockedStateProps) {
  const definition = featureByKey.get(feature);

  if (!definition) return null;

  return (
    <Card className={cn("border-dashed", className)}>
      <CardContent className="flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-warning/12 text-foreground">
            <Lock className="h-4 w-4" />
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium">{t(definition.label)}</p>
            <p className="text-sm text-muted-foreground">{t("Upgrade to unlock")}</p>
            <PremiumFeatureBadge feature={feature} className="w-fit" />
          </div>
        </div>
        <Button asChild variant="outline" className="shrink-0">
          <Link to="/settings/billing">{t("View plans")}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
