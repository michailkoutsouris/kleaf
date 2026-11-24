// Client data layer for billing. Reads (entitlements, credit meter, ledger) go
// through useRpcQuery in the pages; the writes below are awaited RPC mutations
// that return a Polar URL the caller redirects to. Checkout/portal are external
// redirects; the Billing page reconciles its server cache after Polar returns.
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import type { BillingPeriod, CheckoutPlan } from "@/lib/plans";

export interface Entitlements {
  plan: string;
  status: string;
  seats: number;
  orgs: number;
  creditAllowance: number;
  features: Record<string, boolean>;
  periodEnd: number | null;
  isActive: boolean;
  billingPeriod: "monthly" | "annual" | null;
  hasBillingPortal: boolean;
  seatsUsed: number;
}

export interface CreditMeter {
  plan: string;
  allowance: number | null; // null = unlimited (dormant)
  topupRemaining: number;
  remaining: number | null;
  periodEnd: number | null;
  paused: boolean;
}

export interface EnterpriseLeadInput {
  companyName: string;
  contactName?: string | null;
  email: string;
  phone?: string | null;
  message?: string | null;
  seatsEstimate?: number | null;
  orgsEstimate?: number | null;
  source?: string;
  turnstileToken?: string | null;
}

async function checkoutUrl(fnRef: unknown, args: Record<string, unknown>): Promise<string> {
  const res = await rpcMutation<{ url: string }>(fnRef, {
    ...args,
    clientMutationId: createClientMutationId(),
  });
  return res.url;
}

export const startCheckout = (
  plan: CheckoutPlan,
  billingPeriod: BillingPeriod = "monthly",
): Promise<string> =>
  checkoutUrl(rpcApi.billing.createCheckout, { plan, billingPeriod });

export const openBillingPortal = (): Promise<string> =>
  checkoutUrl(rpcApi.billing.createPortalSession, {});

export const cancelSubscription = (
  mode: "period_end" | "immediate",
): Promise<{
  ok: true;
  plan: string;
  status: string;
  cancelAtPeriodEnd: boolean;
  periodEnd?: number | null;
}> =>
  rpcMutation(rpcApi.billing.cancelSubscription, {
    mode,
    clientMutationId: createClientMutationId(),
  });

export const startTopUp = (): Promise<string> =>
  checkoutUrl(rpcApi.billing.createTopUp, {});

export const submitEnterpriseLead = (payload: EnterpriseLeadInput) =>
  rpcMutation<{ ok: true; publicId: string }>(rpcApi.enterprise.submitLead, {
    ...payload,
    source: payload.source ?? "pricing",
    clientMutationId: createClientMutationId(),
  });
