import {
  NEUTRAL_PAGE_ACCENT,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { PlanTierCards } from "@/components/billing/PlanTierCards";
import { t } from "@/lib/i18n";
import { BILLING_NOTE, CREDIT_NOTE } from "@/lib/plans";

export default function Pricing() {
  return (
    <ServicePageShell
      backgroundClassName={NEUTRAL_PAGE_ACCENT}
      kicker={t("Billing")}
      title={t("Plans & pricing")}
      description={t(
        "Pick the plan that fits your team. Every plan includes B.R.O. AI credits — upgrade any time.",
      )}
    >
      <PlanTierCards />
      <p className="mt-4 text-center text-xs text-muted-foreground">
        {t(CREDIT_NOTE)} {t(BILLING_NOTE)}
      </p>
    </ServicePageShell>
  );
}
