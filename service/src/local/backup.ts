// Backups (ADR-0002): one file that restores a business file on any computer
// with its passphrase or recovery key, and the backup policy of a business
// file (createBackups: its folder, naming, one automatic backup a day and
// pruning). The local service only says when to back up. It never holds a device slot, so a
// fingerprint, face or PIN can't open it. Layout:
//
//   "KLEAF-BACKUP\n"     13-byte magic
//   uint32 BE            format version
//   uint32 BE            header length
//   header               JSON: { createdAt, envelope } (the passphrase and recovery slots)
//   snapshot             a VACUUM INTO copy of the database, still encrypted with the data key
//   32 bytes             SHA-256 of everything before it
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { isRpcError, RpcError } from "../lib/rpc-error";
import { createJsonFile, writeFileAtomic } from "../lib/state-file";
import { AUTOMATIC_BACKUPS_KEPT, BACKUP_EXTENSION, BUSINESS_FILE, businessFileName } from "../../../src/shared/business-file";
import { openConnection, type Connection } from "./database";
import { parseEnvelope, type KeyEnvelope } from "./envelope";
import { upgrade, type Migrations } from "./upgrade";

const BACKUP_FORMAT_VERSION = 1;

const MAGIC = Buffer.from("KLEAF-BACKUP\n");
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
  const dir = await mkdtemp(join(tmpdir(), "kleaf-backup-"));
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
 * Writes a backup of the open database to `destination`, atomically: an
 * interrupted backup never leaves a partial file under the final name.
 */
async function writeBackup(reader: Connection, envelope: KeyEnvelope, destination: string, createdAt: Date) {
  const header = Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), envelope: backupEnvelope(envelope) }));
  const prefix = Buffer.alloc(PREFIX_BYTES);
  MAGIC.copy(prefix);
  prefix.writeUInt32BE(BACKUP_FORMAT_VERSION, MAGIC.length);
  prefix.writeUInt32BE(header.length, MAGIC.length + 4);
  const data = await snapshot(reader);
  const hash = createHash("sha256").update(prefix).update(header).update(data).digest();

  await writeFileAtomic(destination, [prefix, header, data, hash]);
}

/**
 * Reads a backup, refusing anything that is not one, an unknown format
 * version and a bad checksum, before any key is tried.
 */
export async function readBackup(file: string): Promise<{ envelope: KeyEnvelope; snapshot: Buffer }> {
  const bytes = await readFile(file).catch((cause) => {
    throw new RpcError({ status: 404, code: "BACKUP_NOT_FOUND", message: "The backup file can't be read.", cause });
  });
  const unsupported = () =>
    new RpcError({
      status: 422,
      code: "BACKUP_VERSION_UNSUPPORTED",
      message: "This backup was made in a format this version of kleaf can't read.",
    });
  if (bytes.length < PREFIX_BYTES + HASH_BYTES || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) {
    // A backup under another name is one from before the app was called kleaf (1.0.3 and earlier).
    if (/^[A-Z]+-BACKUP\n/.test(bytes.subarray(0, 32).toString("latin1"))) throw unsupported();
    throw new RpcError({ status: 422, code: "NOT_A_BACKUP", message: "This file is not a kleaf backup." });
  }
  if (bytes.readUInt32BE(MAGIC.length) !== BACKUP_FORMAT_VERSION) throw unsupported();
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

/** One backup attempt: where it went, or why it failed. */
export type BackupRecord = { at: string; ok: boolean; automatic: boolean; path?: string; message?: string };

/** Why a backup is written: on request, at the day's close, or before this version upgrades the file. */
export type BackupKind = "on demand" | "automatic" | "before upgrade";

/**
 * A business file's backup settings and history, kept beside its database
 * (no records, so not encrypted). `automatic` lists the automatic backups this
 * business file wrote, oldest first: the only files pruning ever deletes.
 */
type BackupState = {
  folder: string | null;
  last: BackupRecord | null;
  automatic: Array<{ path: string; at: string }>;
};

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

const noBackupFolder = () =>
  new RpcError({ status: 409, code: "NO_BACKUP_FOLDER", message: "Choose a backup folder first." });

/** Removes an automatic backup the folder no longer keeps; whether it is gone. */
const pruned = (path: string) =>
  rm(path, { force: true }).then(
    () => true,
    (error) => {
      console.error("[local service] an old automatic backup could not be removed:", error);
      return false;
    },
  );

function backupFailure(error: unknown) {
  if (isRpcError(error)) return error.message;
  const code = (error as { code?: string })?.code;
  if (code === "ENOENT") return "The backup folder can't be found. Connect its drive or choose another folder.";
  if (code === "ENOSPC") return "The backup folder's drive is full.";
  if (code === "EACCES" || code === "EPERM") return "kleaf may not write to the backup folder.";
  return `The backup could not be written: ${(error as Error)?.message ?? String(error)}`;
}

/**
 * The backups of the business file at `path`. `existing` reads its saved
 * settings (refused when they can't be read: read as none, the backup folder
 * and the automatic backups to prune would be forgotten without a word); a new
 * or restored business file starts with none. `now` decides the day of an
 * automatic backup.
 */
export async function createBackups(path: string, { now, existing }: { now: () => Date; existing: boolean }) {
  const stateFile = createJsonFile<Partial<BackupState>>(join(path, BUSINESS_FILE.backups));
  let state: BackupState = { folder: null, last: null, automatic: [] };
  if (existing) {
    try {
      state = { ...state, ...(await stateFile.read()) };
    } catch (cause) {
      throw new RpcError({
        status: 422,
        code: "BACKUP_SETTINGS_DAMAGED",
        message: "This business file's backup settings (backups.json) can't be read.",
        cause,
      });
    }
  }

  /**
   * Writes a backup of the open database into `folder` (the backup folder
   * unless given) and records the attempt. An automatic one also prunes the automatic backups beyond
   * the newest AUTOMATIC_BACKUPS_KEPT; manual backups and other files are never touched.
   */
  async function write(reader: Connection, envelope: KeyEnvelope, kind: BackupKind, folder = state.folder): Promise<BackupRecord> {
    const automatic = kind === "automatic";
    const at = now();
    let record: BackupRecord;
    try {
      if (!folder) throw noBackupFolder();
      const name = `${businessFileName(path)} ${localDay(at)} ${localTime(at)}${kind === "on demand" ? "" : ` ${kind}`}`;
      let target = join(folder, name + BACKUP_EXTENSION);
      for (let n = 2; existsSync(target); n++) target = join(folder, `${name} (${n})${BACKUP_EXTENSION}`);
      await writeBackup(reader, envelope, target, at);
      record = { at: at.toISOString(), ok: true, automatic, path: target };
      if (automatic) {
        // One automatic backup a day: a later one that day replaces it, once it is written.
        const earlier = state.automatic.at(-1);
        if (earlier && localDay(new Date(earlier.at)) === localDay(at) && (await pruned(earlier.path))) state.automatic.pop();
        state.automatic.push({ path: target, at: record.at });
        // A backup that could not be removed stays listed, so the next backup tries again;
        // it never blocks pruning the ones after it.
        const stuck = [];
        for (const old of state.automatic.slice(0, -AUTOMATIC_BACKUPS_KEPT)) if (!(await pruned(old.path))) stuck.push(old);
        state.automatic = [...stuck, ...state.automatic.slice(-AUTOMATIC_BACKUPS_KEPT)];
      }
    } catch (error) {
      record = { at: at.toISOString(), ok: false, automatic, message: backupFailure(error) };
    }
    state.last = record;
    await stateFile.write(state).catch((error) =>
      console.error("[local service] the backup record could not be saved:", error),
    );
    return record;
  }

  return {
    status: () => ({ folder: state.folder, last: state.last }),

    /** Where backups go from now on: an existing folder (an external drive, a NAS, a synced folder). */
    async setFolder(folder: string) {
      const isFolder = await stat(folder).then((s) => s.isDirectory(), () => false);
      if (!isFolder) {
        throw new RpcError({ status: 400, code: "BACKUP_FOLDER_UNAVAILABLE", message: "Choose an existing folder." });
      }
      state.folder = folder;
      await stateFile.write(state);
    },

    /** A backup into the backup folder now. Never pruned. */
    async onDemand(reader: Connection, envelope: KeyEnvelope) {
      if (!state.folder) throw noBackupFolder();
      const record = await write(reader, envelope, "on demand");
      if (!record.ok) throw new RpcError({ status: 500, code: "BACKUP_FAILED", message: record.message! });
      return record;
    },

    /**
     * The day's automatic backup, written as the business file closes: when a
     * backup folder is chosen and the day has none yet, the last attempt
     * failed, or something `changed` since this unlock's last one (which then
     * replaces the day's backup, so the folder keeps one a day and it holds
     * everything entered before the close). Null when none was due.
     */
    async atClose(reader: Connection, envelope: KeyEnvelope, changed: boolean) {
      if (!state.folder) return null;
      const latest = state.automatic.at(-1);
      const due =
        changed || !latest || localDay(new Date(latest.at)) !== localDay(now()) || (state.last?.automatic && !state.last.ok);
      return due ? write(reader, envelope, "automatic") : null;
    },

    /**
     * The backup a business file gets before this version upgrades it: into the
     * backup folder, or beside the business file when none is chosen or it
     * can't be reached. When neither can be written the upgrade is refused, so
     * no version ever migrates a business file without a backup first.
     */
    async beforeUpgrade(reader: Connection, envelope: KeyEnvelope) {
      const chosen = state.folder ? await write(reader, envelope, "before upgrade") : null;
      const record = chosen?.ok ? chosen : await write(reader, envelope, "before upgrade", dirname(path));
      if (!record.ok) {
        throw new RpcError({
          status: 500,
          code: "BUSINESS_FILE_UPGRADE_FAILED",
          message: "This version of kleaf upgrades the business file only after backing it up, and could not back it up, so nothing was changed. {{reason}}",
          params: { reason: record.message ?? "" },
        });
      }
      return record;
    },
  };
}

export type Backups = Awaited<ReturnType<typeof createBackups>>;

