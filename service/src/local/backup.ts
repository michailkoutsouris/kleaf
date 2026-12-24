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
import { createReadStream, existsSync } from "node:fs";
import { mkdtemp, open, readdir, rm, stat, writeFile, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { isRpcError, RpcError } from "../lib/rpc-error";
import { serialQueue } from "../lib/serial-queue";
import { createJsonFile, writeFileAtomic } from "../lib/state-file";
import { AUTOMATIC_BACKUPS_KEPT, BACKUP_EXTENSION, BUSINESS_FILE, businessFileName } from "../../../src/shared/business-file";
import { openConnection, type Connection } from "./database";
import { parseEnvelope, type KeyEnvelope } from "./envelope";
import { schemaVersion, upgrade, type Migrations } from "./upgrade";

const BACKUP_FORMAT_VERSION = 1;

const MAGIC = Buffer.from("KLEAF-BACKUP\n");
const PREFIX_BYTES = MAGIC.length + 8;
const HASH_BYTES = 32;

/** Where a backup's copy of the database waits, as large as the business file: many Linux systems keep /tmp in memory. */
export const TEMP_FOLDER = process.platform === "linux" ? "/var/tmp" : tmpdir();

/**
 * One backup at a time: two at once would take the same name and write into the
 * same partial file. For the whole process, as a business file opened again has
 * another createBackups.
 */
const inTurn = serialQueue();

/** Settles once every backup asked for so far is written or has failed. */
export const backupsDone = () => inTurn(() => undefined);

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
 * Writes a consistent, compacted copy of the open database to `file` and runs
 * an integrity check on it. VACUUM INTO reads in one transaction, so a write
 * still running on the writer connection is either wholly in the copy or not at all.
 */
function snapshot(reader: Connection, file: string) {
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
}

const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0); // signal 0 only asks
  } catch (error) {
    return (error as { code?: string }).code !== "ESRCH";
  }
};

/**
 * Removes the copies left by a kleaf that crashed or was ended during a backup.
 * A copy's folder names the process that made it: one still running may be
 * another kleaf at its own backup.
 */
async function removeOldCopies() {
  for (const name of await readdir(TEMP_FOLDER).catch(() => [])) {
    const pid = /^kleaf-backup-(\d+)-\w{6}$/.exec(name)?.[1];
    // Best effort: another account's copies can't be removed, and none of it may stop the backup.
    if (pid && !isRunning(Number(pid))) await rm(join(TEMP_FOLDER, name), { recursive: true, force: true }).catch(() => undefined);
  }
}

/** A backup's bytes: `opening`, the database copied to `file` a piece at a time, and the SHA-256 of both. */
async function* backupBytes(opening: Uint8Array, file: string): AsyncGenerator<Uint8Array> {
  const hash = createHash("sha256").update(opening);
  yield opening;
  for await (const piece of createReadStream(file)) {
    hash.update(piece);
    yield piece;
  }
  yield hash.digest();
}

/**
 * Writes a backup of the open database to `destination`, atomically: an
 * interrupted backup never leaves a partial file under the final name. The
 * database is never whole in memory: its photos and PDFs can make it larger than that.
 */
async function writeBackup(reader: Connection, envelope: KeyEnvelope, destination: string, createdAt: Date) {
  const header = Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), envelope: backupEnvelope(envelope) }));
  const prefix = Buffer.alloc(PREFIX_BYTES);
  MAGIC.copy(prefix);
  prefix.writeUInt32BE(BACKUP_FORMAT_VERSION, MAGIC.length);
  prefix.writeUInt32BE(header.length, MAGIC.length + 4);
  await removeOldCopies();
  const dir = await mkdtemp(join(TEMP_FOLDER, `kleaf-backup-${process.pid}-`));
  try {
    const file = join(dir, "snapshot.db");
    snapshot(reader, file);
    await writeFileAtomic(destination, backupBytes(Buffer.concat([prefix, header]), file));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const unreadable = (cause: unknown) =>
  new RpcError({ status: 404, code: "BACKUP_NOT_FOUND", message: "The backup file can't be read.", cause });

/**
 * Opens a backup to restore it, refusing anything that is not one, an unknown
 * format version and a bad checksum, before any key is tried. The file stays
 * open until `close`, so what is copied is the file that was checked, also when
 * it is pruned or replaced meanwhile.
 */
export async function openBackup(path: string) {
  const file = await open(path).catch((cause) => {
    throw unreadable(cause);
  });
  const close = () => file.close().catch(() => undefined); // only read: closing loses nothing, also when its drive is gone
  try {
    return { ...(await checkBackup(file)), close };
  } catch (error) {
    await close();
    throw isRpcError(error) ? error : unreadable(error);
  }
}

async function checkBackup(file: FileHandle) {
  const { size } = await file.stat();
  const read = async (start: number, length: number) => {
    const { bytesRead, buffer } = await file.read(Buffer.alloc(length), 0, length, start);
    return buffer.subarray(0, bytesRead);
  };
  const opening = await read(0, 32);
  const unsupported = () =>
    new RpcError({
      status: 422,
      code: "BACKUP_VERSION_UNSUPPORTED",
      message: "This backup was made in a format this version of kleaf can't read.",
    });
  if (size < PREFIX_BYTES + HASH_BYTES || !opening.subarray(0, MAGIC.length).equals(MAGIC)) {
    // A backup under another name is one from before the app was called kleaf (1.0.3 and earlier).
    if (/^[A-Z]+-BACKUP\n/.test(opening.toString("latin1"))) throw unsupported();
    throw new RpcError({ status: 422, code: "NOT_A_BACKUP", message: "This file is not a kleaf backup." });
  }
  if (opening.readUInt32BE(MAGIC.length) !== BACKUP_FORMAT_VERSION) throw unsupported();
  const end = size - HASH_BYTES;
  const checksum = await read(end, HASH_BYTES);
  /** What follows the backup's `first` bytes, a piece at a time; refused at the end unless the checksum is that of both. */
  async function* checked(first: Buffer): AsyncGenerator<Uint8Array> {
    const hash = createHash("sha256").update(first);
    try {
      for await (const piece of file.createReadStream({ start: first.length, end: end - 1, autoClose: false })) {
        hash.update(piece);
        yield piece;
      }
    } catch (cause) {
      throw unreadable(cause); // its drive is gone
    }
    if (!hash.digest().equals(checksum)) throw damaged();
  }
  for await (const piece of checked(Buffer.alloc(0))) void piece;
  const headerEnd = PREFIX_BYTES + opening.readUInt32BE(MAGIC.length + 4);
  if (headerEnd >= end) throw damaged();
  const first = await read(0, headerEnd);
  let envelope: KeyEnvelope;
  try {
    envelope = parseEnvelope(JSON.stringify(JSON.parse(first.toString("utf8", PREFIX_BYTES)).envelope));
  } catch (cause) {
    throw damaged(cause);
  }
  return {
    envelope,
    /** Copies the database to the new file `target`. The checksum is checked again, on the bytes as they are written. */
    copyDatabase: (target: string) => writeFile(target, checked(first), { mode: 0o600, flush: true }),
  };
}

/**
 * Throws BACKUP_DAMAGED unless the restored database at `file` holds a business
 * file (SQLite takes an empty one for a new database) and passes SQLite's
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
    if (schemaVersion(conn.raw) === 0) throw new Error("It holds no business file");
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
  const write = (reader: Connection, envelope: KeyEnvelope, kind: BackupKind, folder = state.folder) => inTurn(async (): Promise<BackupRecord> => {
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
  });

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

