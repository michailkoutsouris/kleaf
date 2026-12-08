// Argument schemas for service/src/routes/fiscalDocuments.ts. A record names its
// channel, number and authority mark; a new one covers a sale or a business
// document (the handler requires exactly one), an edit keeps what it covers.
import { idArg, mutationBase, optionalIdArg, z } from "./common";
import type { RpcTable } from "../routes/types";

const required = z.string().trim().min(1).max(200);

const upsert = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    channel: z.enum(["authority_app", "provider", "fiscal_device"]),
    documentNumber: required,
    authorityMark: required,
    saleId: optionalIdArg,
    invoiceId: optionalIdArg,
  })
  .passthrough()
  .refine((args) => !(args.saleId && args.invoiceId), { message: "A fiscal document covers a sale or a business document, not both" });

export const fiscalDocumentsSchemas = {
  "fiscalDocuments.listFiscalDocuments": z.object({ saleId: optionalIdArg, invoiceId: optionalIdArg }).passthrough(),
  "fiscalDocuments.upsertFiscalDocument": upsert,
  "fiscalDocuments.deleteFiscalDocument": z.object({ ...mutationBase, id: idArg }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
