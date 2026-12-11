// Attachments on a business file: uploaded files are rows in the encrypted
// database (`files`), never files on disk, so they are protected with the
// records that point at them. Records hold a file's id (e.g. `avatarKey`) and
// the UI reads it through `GET /api/files/<id>` (see http-adapter.ts).
import { and, eq } from "drizzle-orm";

import type { LocalDb } from "./database";
import { files } from "./schema";

export type FileUpload = { mimeType: string; data: string };

/** Where a window reads stored files from: `<FILES_PATH><id>`. */
export const FILES_PATH = "/api/files/";

/** The URL a window reads a stored file from. */
export const fileUrl = (id: string | null | undefined) => (id ? `${FILES_PATH}${id}` : null);

/**
 * Stores `upload` (base64) in place of the file `previousId`, inside the
 * caller's write transaction, and deletes the superseded row, so a replaced or
 * removed file never stays behind. Returns the new id, or null for a removal.
 */
export async function replaceFile(
  tx: LocalDb,
  previousId: string | null,
  upload: FileUpload | null,
): Promise<string | null> {
  if (previousId) {
    await tx.delete(files).where(and(eq(files.id, previousId)));
  }
  if (!upload) return null;
  const [stored] = await tx
    .insert(files)
    .values({
      createdAt: Date.now(),
      mimeType: upload.mimeType,
      data: Buffer.from(upload.data, "base64"),
    })
    .returning({ id: files.id });
  return stored.id;
}

export async function readFile(db: LocalDb, id: string) {
  const [row] = await db
    .select({ mimeType: files.mimeType, data: files.data })
    .from(files)
    .where(and(eq(files.id, id)))
    .limit(1);
  return row ?? null;
}
