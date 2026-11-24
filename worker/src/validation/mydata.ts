// Argument schemas for worker/src/routes/mydata.ts.
import { idArg, mutationBase, noArgs, z } from "./common";

export const mydataSchemas: Record<string, z.ZodTypeAny> = {
  "mydata.getSettings": noArgs,
  "mydata.saveCredentials": z
    .object({
      ...mutationBase,
      aadeUserId: z.string().min(1).max(200),
      subscriptionKey: z.string().min(1).max(500),
      environment: z.enum(["sandbox", "production"]),
    })
    .passthrough(),
  "mydata.submitInvoice": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "mydata.cancelInvoice": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "mydata.listTransmissions": z.object({ id: idArg }).passthrough(),
};
