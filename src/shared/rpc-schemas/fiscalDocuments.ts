// Argument schemas for service/src/routes/fiscalDocuments.ts. A record names its
// channel, number and authority mark; a new one covers a sale or a business
// document (the handler requires exactly one), an edit keeps what it covers.
import { deleteArgs, mutationBase, optionalIdArg, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import { FISCAL_DOCUMENT_MAX } from "../field-limits";
import { FISCAL_DOCUMENT_CHANNELS } from "../vocabularies";

const upsert = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    channel: z.enum(FISCAL_DOCUMENT_CHANNELS.values),
    documentNumber: z.string().trim().min(1, "Document number is required").max(FISCAL_DOCUMENT_MAX.documentNumber),
    authorityMark: z.string().trim().min(1, "Authority mark is required").max(FISCAL_DOCUMENT_MAX.authorityMark),
    saleId: optionalIdArg,
    invoiceId: optionalIdArg,
  })
  .passthrough()
  .refine((args) => !(args.saleId && args.invoiceId), { message: "A fiscal document covers a sale or a business document, not both" });

export const fiscalDocumentsSchemas = {
  "fiscalDocuments.listFiscalDocuments": z.object({ saleId: optionalIdArg, invoiceId: optionalIdArg }).passthrough(),
  "fiscalDocuments.upsertFiscalDocument": upsert,
  "fiscalDocuments.deleteFiscalDocument": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
