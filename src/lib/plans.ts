// Client-side plan display catalog. Mirrors PLAN_CATALOG in
// worker/src/lib/entitlements.ts — keep prices / credits / features in sync.
// Strings are passed through t() at render time.
export type PlanKey = "free" | "starter" | "growth" | "business" | "enterprise";
export type CheckoutPlan = "starter" | "growth" | "business";
export type BillingPeriod = "monthly" | "annual";
export type PremiumFeatureKey =
  | "reportBuilder"
  | "myData"
  | "accountingExport"
  | "multiOrg"
  | "bulkIngest"
  | "sso";

export interface PlanTier {
  key: PlanKey;
  name: string;
  monthlyPriceLabel: string; // "€0" | "€25" | "Custom"
  annualPriceLabel: string; // "€0" | "€250" | "Custom"
  monthlyPeriod: string | null; // "/mo" | null (enterprise)
  annualPeriod: string | null; // "/yr" | null (enterprise)
  credits: string; // "100" | "2,500" | "Custom"
  seats: string; // "2" | "10" | "Custom"
  features: string[]; // additive over the previous tier
  highlight?: boolean;
}

export const PLAN_TIERS: PlanTier[] = [
  {
    key: "free",
    name: "Free",
    monthlyPriceLabel: "€0",
    annualPriceLabel: "€0",
    monthlyPeriod: "/mo",
    annualPeriod: "/yr",
    credits: "100",
    seats: "2",
    features: ["Core operations modules", "CSV export"],
  },
  {
    key: "starter",
    name: "Starter",
    monthlyPriceLabel: "€25",
    annualPriceLabel: "€250",
    monthlyPeriod: "/mo",
    annualPeriod: "/yr",
    credits: "600",
    seats: "3",
    features: ["All core modules", "Standard reports"],
  },
  {
    key: "growth",
    name: "Growth",
    monthlyPriceLabel: "€69",
    annualPriceLabel: "€690",
    monthlyPeriod: "/mo",
    annualPeriod: "/yr",
    credits: "2,500",
    seats: "10",
    features: [
      "Report builder",
      "myDATA / AADE submission",
      "Accounting export",
      "Priority support",
    ],
    highlight: true,
  },
  {
    key: "business",
    name: "Business",
    monthlyPriceLabel: "€179",
    annualPriceLabel: "€1,790",
    monthlyPeriod: "/mo",
    annualPeriod: "/yr",
    credits: "7,000",
    seats: "25",
    features: ["Multi-organization", "Bulk B.R.O. ingest", "Basic SSO"],
  },
  {
    key: "enterprise",
    name: "Enterprise",
    monthlyPriceLabel: "Custom",
    annualPriceLabel: "Custom",
    monthlyPeriod: null,
    annualPeriod: null,
    credits: "Custom",
    seats: "Custom",
    features: ["SSO / SAML", "SLA + dedicated support", "Custom limits & invoicing"],
  },
];

export const CHECKOUT_PLANS: CheckoutPlan[] = ["starter", "growth", "business"];
export const isCheckoutPlan = (key: string): key is CheckoutPlan =>
  (CHECKOUT_PLANS as string[]).includes(key);

export const PLAN_ORDER: Record<PlanKey, number> = {
  free: 0,
  starter: 1,
  growth: 2,
  business: 3,
  enterprise: 4,
};

export const FEATURE_PLAN_BADGES: Array<{
  key: PremiumFeatureKey;
  label: string;
  plan: PlanKey;
}> = [
  { key: "reportBuilder", label: "Report builder", plan: "growth" },
  { key: "myData", label: "myDATA / AADE submission", plan: "growth" },
  { key: "accountingExport", label: "Accounting export", plan: "growth" },
  { key: "multiOrg", label: "Multi-organization", plan: "business" },
  { key: "bulkIngest", label: "Bulk B.R.O. ingest", plan: "business" },
  { key: "sso", label: "Basic SSO", plan: "business" },
];

export const planLabel = (plan: string | null | undefined) => {
  if (plan === "unlimited") return "Unlimited";
  const tier = PLAN_TIERS.find((item) => item.key === plan);
  return tier?.name ?? plan ?? "—";
};

export const priceLabelForPeriod = (tier: PlanTier, period: BillingPeriod) =>
  period === "annual" ? tier.annualPriceLabel : tier.monthlyPriceLabel;

export const periodLabelForPeriod = (tier: PlanTier, period: BillingPeriod) =>
  period === "annual" ? tier.annualPeriod : tier.monthlyPeriod;

// Annual = 2 months free; billing is monthly by default.
export const BILLING_NOTE = "Prices include VAT.";
export const CREDIT_NOTE = "B.R.O. usage is measured in agent credits.";
export const ANNUAL_NOTE = "Annual billing includes two months free.";
