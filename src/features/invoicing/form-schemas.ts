// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import { argsOf } from "@/lib/validation";

// A fiscal document the owner issued outside the app: its channel is picked, its number and mark typed.
export const fiscalDocumentSchema = argsOf("fiscalDocuments.upsertFiscalDocument").pick({ channel: true, documentNumber: true, authorityMark: true });

/** A delivery note: every field may be left empty, the service fills the addresses on file. */
export const deliveryNoteSchema = argsOf("invoices.createDeliveryNote").pick({ vehiclePlate: true, loadingAddress: true, unloadingAddress: true });
