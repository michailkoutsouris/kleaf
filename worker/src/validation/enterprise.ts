import { z } from "zod";
import { clientMutationId } from "./common";

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().nullable();

export const enterpriseSubmitLeadSchema = z
  .object({
    companyName: z.string().trim().min(1).max(200),
    contactName: optionalText(200),
    email: z.string().trim().email().max(320),
    phone: optionalText(80),
    message: optionalText(5_000),
    seatsEstimate: z.number().int().min(1).max(100_000).optional().nullable(),
    orgsEstimate: z.number().int().min(1).max(100_000).optional().nullable(),
    source: z.string().trim().max(120).optional(),
    turnstileToken: z.string().max(4_096).optional().nullable(),
    clientMutationId,
  })
  .passthrough();
