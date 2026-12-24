// Attachments on a business file: uploaded files are rows in the encrypted
// database (`files`), never files on disk, so they are protected with the
// records that point at them. Records hold a file's id (`avatarKey`), or have
// a list of them (`record_files`, routes/files.ts), and the UI reads one
// through `GET /api/files/<id>` (see http-adapter.ts).
import { and, eq } from "drizzle-orm";

import type { LocalDb } from "./database";
import { files } from "./schema";

export type FileUpload = { mimeType: string; data: string };

/** Where a window reads stored files from: `<FILES_PATH><id>`. */
export const FILES_PATH = "/api/files/";

export const fileUrl = (id: string | null | undefined) => (id ? `${FILES_PATH}${id}` : null);

/** Stores a file's bytes inside the caller's write transaction and returns its id. */
export async function storeFile(tx: LocalDb, file: { mimeType: string; data: Buffer }): Promise<string> {
  const [stored] = await tx
    .insert(files)
    .values({ createdAt: Date.now(), ...file })
    .returning({ id: files.id });
  return stored.id;
}

/** Deletes a file's bytes, for good, inside the caller's write transaction. */
export const removeFile = async (tx: LocalDb, id: string) => void (await tx.delete(files).where(eq(files.id, id)));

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
  if (previousId) await removeFile(tx, previousId);
  if (!upload) return null;
  return storeFile(tx, { mimeType: upload.mimeType, data: Buffer.from(upload.data, "base64") });
}

export async function readFile(db: LocalDb, id: string) {
  const [row] = await db
    .select({ mimeType: files.mimeType, data: files.data })
    .from(files)
    .where(and(eq(files.id, id)))
    .limit(1);
  return row ?? null;
}
