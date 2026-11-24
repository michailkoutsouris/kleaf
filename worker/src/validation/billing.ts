import { z } from "zod";
import { mutationBase, noArgs } from "./common";

export const billingSchemas: Record<string, z.ZodTypeAny> = {
  "billing.getEntitlements": noArgs,
  "billing.getCreditMeter": noArgs,
  "billing.listLedger": z
    .object({ limit: z.number().int().positive().max(200).optional() })
    .passthrough(),
  "billing.createCheckout": z
    .object({
      ...mutationBase,
      plan: z.enum(["starter", "growth", "business"]),
      billingPeriod: z.enum(["monthly", "annual"]).optional(),
    })
    .passthrough(),
  "billing.createPortalSession": z.object({ ...mutationBase }).passthrough(),
  "billing.cancelSubscription": z
    .object({
      ...mutationBase,
      mode: z.enum(["period_end", "immediate"]),
    })
    .passthrough(),
  "billing.createTopUp": z.object({ ...mutationBase }).passthrough(),
};
