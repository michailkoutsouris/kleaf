// Argument schemas for service/src/routes/fiscalDocuments.ts. A record names its
// channel, number and authority mark; a new one covers a sale or a business
// document (the handler requires exactly one), an edit keeps what it covers.
import { deleteArgs, mutationBase, optionalIdArg, z } from "./common";
import type { RpcTable } from "../routes/types";
import { FISCAL_DOCUMENT_MAX } from "../../../src/shared/field-limits";
import { FISCAL_DOCUMENT_CHANNELS } from "../../../src/shared/vocabularies";

const upsert = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    channel: z.enum(FISCAL_DOCUMENT_CHANNELS.values),
    documentNumber: z.string().trim().min(1).max(FISCAL_DOCUMENT_MAX.documentNumber),
    authorityMark: z.string().trim().min(1).max(FISCAL_DOCUMENT_MAX.authorityMark),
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
