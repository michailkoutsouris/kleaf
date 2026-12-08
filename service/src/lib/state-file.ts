// Files kept beside the data (key envelopes, backups, small JSON settings):
// written whole or not at all, and read back as empty only when they don't
// exist yet. A file that exists but can't be read or parsed is an error, never
// a silent reset to defaults.
import { open, readFile, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { serialQueue } from "./serial-queue";

/**
 * Replaces `file` atomically: the data goes to a hidden partial file beside
 * it, is flushed, then renamed over it, so an interruption leaves the old
 * file or the new one, never half of one.
 */
export async function writeFileAtomic(file: string, data: string | Uint8Array | Uint8Array[]) {
  const partial = join(dirname(file), `.${basename(file)}.partial`);
  try {
    const handle = await open(partial, "w", 0o600);
    try {
      for (const part of typeof data === "string" ? [Buffer.from(data)] : data instanceof Uint8Array ? [data] : data) {
        await handle.write(part);
      }
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(partial, file);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
  // Flushing the folder makes the rename itself durable. It is best effort: Windows can't
  // open a folder for it and some network drives refuse it, and the file is complete either way.
  await open(dirname(file), "r")
    .then((folder) => folder.sync().finally(() => folder.close()))
    .catch(() => undefined);
}

/** The file's text, or null when it doesn't exist. Any other failure is thrown. */
export async function readFileIfExists(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as { code?: string })?.code === "ENOENT") return null;
    throw error;
  }
}

/**
 * A small JSON file holding one object. It reads as `{}` until first saved;
 * saves are atomic and run one after another, so a read-modify-write never
 * loses another save's field.
 */
export function createJsonFile<T extends object>(file: string) {
  const inTurn = serialQueue();

  async function read(): Promise<T> {
    const text = await readFileIfExists(file);
    return text === null ? ({} as T) : ((JSON.parse(text) as T | null) ?? ({} as T));
  }

  const replace = (value: T) => writeFileAtomic(file, JSON.stringify(value, null, 2));

  return {
    read,
    /** Replaces the whole file. */
    write: (value: T) => inTurn(() => replace(value)),
    /** Merges `change` into what the file holds. */
    update: (change: Partial<T>) => inTurn(async () => replace({ ...(await read()), ...change })),
  };
}
