// Argument schemas for service/src/routes/files.ts, and the avatar upload the
// customer and supplier avatar mutations carry. Files travel as base64 in the
// RPC's JSON and are stored as rows in the business file.
import { z, idArg, mutationBase } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import { AVATAR_MIME_TYPES, RECORD_FILE_MAX, RECORD_FILE_TYPES } from "../field-limits";

/** A file's bytes as base64, at most `megabytes` of them. */
const base64 = (megabytes: number) =>
  z
    .string()
    .min(1)
    .max(Math.ceil((megabytes * 1024 * 1024) / 3) * 4)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "must be base64");

/** A PNG, JPEG or WebP image of at most 5 MiB, base64-encoded; null removes the avatar. */
export const avatarUpload = z.object({ mimeType: z.enum(AVATAR_MIME_TYPES), data: base64(5) }).nullable();

/** A record that can hold files: a customer, supplier, vehicle, repair order, purchase order or expense, or rental. */
const recordId = z.string().regex(/^(CUS|SUP|VEH|ROR|POR|RNT)-[A-Z0-9]{8}$/);

export const filesSchemas = {
  "files.getFile": z.object({ id: idArg }),
  "files.listRecordFiles": z.object({ recordId }),
  "files.addRecordFile": z.object({
    ...mutationBase,
    recordId,
    name: z.string().trim().min(1).max(RECORD_FILE_MAX.name),
    file: z.object({ mimeType: z.enum(RECORD_FILE_TYPES), data: base64(RECORD_FILE_MAX.megabytes) }),
  }),
  "files.deleteRecordFile": z.object({ ...mutationBase, id: idArg }),
} satisfies RpcTable<z.ZodTypeAny>;
