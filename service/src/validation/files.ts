// Argument schemas for service/src/routes/files.ts, and the avatar upload the
// customer and supplier avatar mutations carry. Files travel as base64 in the
// RPC's JSON and are stored as rows in the business file.
import { z } from "./common";
import type { RpcTable } from "../routes/types";
import { AVATAR_MIME_TYPES } from "../../../src/shared/field-limits";

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

/** A PNG, JPEG or WebP image of at most 5 MiB, base64-encoded; null removes the avatar. */
export const avatarUpload = z
  .object({
    mimeType: z.enum(AVATAR_MIME_TYPES),
    data: z
      .string()
      .min(1)
      .max(Math.ceil(MAX_AVATAR_BYTES / 3) * 4)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/, "must be base64"),
  })
  .nullable();

export const filesSchemas = {
  "files.getFile": z.object({ id: z.string().min(1).max(64) }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
