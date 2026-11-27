// Backups (ADR-0002): one file that restores a business file on any computer
// with its passphrase or recovery key. It never holds a device slot, so a
// fingerprint, face or PIN can't open it. Layout:
//
//   "LMKORVIN-BACKUP\n"  16-byte magic
//   uint32 BE            format version
//   uint32 BE            header length
//   header               JSON: { createdAt, envelope } (the passphrase and recovery slots)
//   snapshot             a VACUUM INTO copy of the database, still encrypted with the data key
//   32 bytes             SHA-256 of everything before it
import { createHash } from "node:crypto";
import { mkdtemp, open, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { RpcError } from "../lib/rpc-error";
import { openConnection, type Connection } from "./database";
import { parseEnvelope, type KeyEnvelope } from "./envelope";
import { upgrade, type Migrations } from "./upgrade";

export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_EXTENSION = ".korvin-backup";

const MAGIC = Buffer.from("LMKORVIN-BACKUP\n");
const PREFIX_BYTES = MAGIC.length + 8;
const HASH_BYTES = 32;

const damaged = (cause?: unknown) =>
  new RpcError({
    status: 422,
    code: "BACKUP_DAMAGED",
    message: "This backup is damaged and can't be restored. Try another backup.",
    cause,
  });

/** Only the passphrase and recovery slots go into a backup, whatever else the envelope holds. */
function backupEnvelope({ format, version, fileId, slots }: KeyEnvelope): KeyEnvelope {
  return { format, version, fileId, slots: { passphrase: slots.passphrase, recovery: slots.recovery } };
}

/**
 * A consistent, compacted copy of the open database that passed an integrity
 * check. VACUUM INTO reads in one transaction, so a write still running on the
 * writer connection is either wholly in the copy or not at all.
 */
async function snapshot(reader: Connection) {
  const dir = await mkdtemp(join(tmpdir(), "korvin-backup-"));
  const file = join(dir, "snapshot.db");
  try {
    // The read connection refuses writes. VACUUM INTO writes only the new
    // file, and it is synchronous, so no handler statement runs meanwhile.
    reader.raw.pragma("query_only = OFF");
    try {
      reader.raw.prepare("VACUUM INTO ?").run(file);
    } finally {
      reader.raw.pragma("query_only = ON");
    }
    // Attached without a key, the copy is read with the main database's key.
    reader.raw.prepare("ATTACH ? AS snapshot").run(file);
    try {
      const result = reader.raw.pragma("snapshot.integrity_check", { simple: true });
      if (result !== "ok") throw new Error(`The copy failed its integrity check: ${result}`);
    } finally {
      reader.raw.exec("DETACH snapshot");
    }
    // shortcut: the backup is built in memory; stream it if business files grow past a few hundred MB.
    return await readFile(file);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Writes a backup of the open database to `destination`. It goes to a
 * temporary name first, is flushed to disk, then renamed, so an interrupted
 * backup never leaves a partial file under the final name.
 */
export async function writeBackup(reader: Connection, envelope: KeyEnvelope, destination: string, createdAt: Date) {
  const header = Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), envelope: backupEnvelope(envelope) }));
  const prefix = Buffer.alloc(PREFIX_BYTES);
  MAGIC.copy(prefix);
  prefix.writeUInt32BE(BACKUP_FORMAT_VERSION, MAGIC.length);
  prefix.writeUInt32BE(header.length, MAGIC.length + 4);
  const data = await snapshot(reader);
  const hash = createHash("sha256").update(prefix).update(header).update(data).digest();

  const partial = join(dirname(destination), `.${basename(destination)}.partial`);
  try {
    const handle = await open(partial, "w", 0o600);
    try {
      for (const part of [prefix, header, data, hash]) await handle.write(part);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(partial, destination);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
  // Make the rename itself durable. Windows can't open a folder for this.
  await open(dirname(destination), "r")
    .then(async (folder) => {
      await folder.sync().catch(() => undefined);
      await folder.close();
    })
    .catch(() => undefined);
}

/**
 * Reads a backup, refusing anything that is not one, an unknown format
 * version and a bad checksum, before any key is tried.
 */
export async function readBackup(file: string): Promise<{ envelope: KeyEnvelope; snapshot: Buffer }> {
  const bytes = await readFile(file).catch((cause) => {
    throw new RpcError({ status: 404, code: "BACKUP_NOT_FOUND", message: "The backup file can't be read.", cause });
  });
  if (bytes.length < PREFIX_BYTES + HASH_BYTES || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new RpcError({ status: 422, code: "NOT_A_BACKUP", message: "This file is not an LM Korvin backup." });
  }
  const version = bytes.readUInt32BE(MAGIC.length);
  if (version !== BACKUP_FORMAT_VERSION) {
    throw new RpcError({
      status: 422,
      code: "BACKUP_VERSION_UNSUPPORTED",
      message: "This backup was made in a format this version of LM Korvin can't read.",
    });
  }
  const end = bytes.length - HASH_BYTES;
  const hash = createHash("sha256").update(bytes.subarray(0, end)).digest();
  if (!hash.equals(bytes.subarray(end))) throw damaged();
  const headerEnd = PREFIX_BYTES + bytes.readUInt32BE(MAGIC.length + 4);
  if (headerEnd > end) throw damaged();
  try {
    const header = JSON.parse(bytes.subarray(PREFIX_BYTES, headerEnd).toString("utf8"));
    return { envelope: parseEnvelope(JSON.stringify(header.envelope)), snapshot: bytes.subarray(headerEnd, end) };
  } catch (cause) {
    throw damaged(cause);
  }
}

/**
 * Throws BACKUP_DAMAGED unless the restored database at `file` passes SQLite's
 * integrity check, then upgrades it as opening a business file does, so one
 * from a newer version or one whose upgrade fails is refused before the
 * restored business file exists.
 */
export function checkRestoredDatabase(file: string, dataKey: Uint8Array, migrations: Migrations) {
  let conn: Connection | undefined;
  try {
    conn = openConnection(file, dataKey);
    const result = conn.raw.pragma("integrity_check", { simple: true });
    if (result !== "ok") throw new Error(String(result));
  } catch (cause) {
    conn?.raw.close();
    throw damaged(cause);
  }
  try {
    upgrade(conn.raw, migrations);
  } finally {
    conn.raw.close();
  }
}
