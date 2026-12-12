// The local service: the single in-process module that owns the open business
// file and is the only holder of its data key. Every surface (the desktop
// window, the MCP bridge, the later browser view) is a thin adapter over its
// lifecycle operations and its one dispatch operation. See AGENTS.md, "Local
// service", for how to port a module onto it.
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { drawPublicIdsFrom, type RandomBytes } from "../lib/publicIds";
import { isRpcError, RpcError, toRpcError } from "../lib/rpc-error";
import { createJsonFile, readFileIfExists, writeFileAtomic } from "../lib/state-file";
import { isChangeSource } from "../../../src/shared/agent-access";
import { dateInTimeZone } from "../../../src/shared/business-dates";
import { changeKindOf, isRpcName, isWriteRpc, type ChangeKind } from "../../../src/shared/rpc-catalogue";
import { localRpcHandlers } from "../routes/registry";
import { type CountrySetup, countrySettings, createSettings, readSettings } from "./business-settings";
import type { ChangeSource, LocalRpcHandler, LocalSession, LoggedChange } from "../routes/types";
import { formatArgsError, rpcSchemas } from "../../../src/shared/rpc-schemas";
import { isLongEnough, TOO_SHORT } from "../../../src/shared/passphrase";
import { AUTOMATIC_BACKUPS_KEPT, BACKUP_EXTENSION, BUSINESS_FILE, businessFileName } from "../../../src/shared/business-file";
import { checkRestoredDatabase, readBackup, writeBackup } from "./backup";
import {
  connectionSettings,
  exclusive,
  openConnection,
  readOnlyPool,
  writePool,
  type Connection,
  type LocalPool,
} from "./database";
import {
  createEnvelope,
  measureArgon2,
  newKeyringSlot,
  newRecoverySlot,
  parseEnvelope,
  passphraseSlot,
  unwrapWithKeyringSecret,
  unwrapWithPassphrase,
  unwrapWithRecoveryKey,
  type Argon2Params,
  type KeyEnvelope,
  type RecoverySlot,
  type SlotName,
} from "./envelope";
import { createAgentAccess } from "./agents";
import { markBusinessFileFolder } from "./folder-look";
import { checkBusinessFile, readMigrations, schemaVersion, upgrade } from "./upgrade";

const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../drizzle", import.meta.url).href);

export type UnlockSecret = { passphrase: string } | { recoveryKey: string };
/** "Remember on this computer": the keyring slot's secret, which only unlocks (it proves nothing else). */
export type KeyringSecret = { keyringSecret: string };
/** Announced after an RPC committed a change, so every surface can refresh what it shows. */
export type LocalChange = {
  kind: ChangeKind;
  changeSource: ChangeSource;
  /** The History entries the committed call wrote. */
  changes?: LoggedChange[];
};
export type LocalService = ReturnType<typeof createLocalService>;

/** One backup attempt: where it went, or why it failed. */
export type BackupRecord = { at: string; ok: boolean; automatic: boolean; path?: string; message?: string };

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

const noBackups = (): BackupState => ({ folder: null, last: null, automatic: [] });

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

const backupStateFile = (path: string) => createJsonFile<Partial<BackupState>>(join(path, BUSINESS_FILE.backups));

/** The backup settings beside the business file; none until a backup folder is chosen. */
async function readBackupState(path: string): Promise<BackupState> {
  try {
    return { ...noBackups(), ...(await backupStateFile(path).read()) };
  } catch (cause) {
    // Read as none, the backup folder and the automatic backups to prune would be forgotten without a word.
    throw new RpcError({
      status: 422,
      code: "BACKUP_SETTINGS_DAMAGED",
      message: "This business file's backup settings (backups.json) can't be read.",
      cause,
    });
  }
}

/** Removes an automatic backup the folder no longer keeps; whether it is gone. */
const pruned = (path: string) =>
  rm(path, { force: true }).then(
    () => true,
    (error) => {
      console.error("[local service] an old automatic backup could not be removed:", error);
      return false;
    },
  );

const saveBackupState = (path: string, state: BackupState) => backupStateFile(path).write(state);

/** The file manager's icon and type name for a new business file; only cosmetic, so a failure is logged, never thrown. */
const markFolder = (path: string) =>
  markBusinessFileFolder(path).catch((error) =>
    console.error("[local service] the business file folder's icon could not be set:", error),
  );

/** Refuses a folder that exists and is not empty: a new business file never overwrites anything. */
async function requireNewFolder(path: string) {
  const existing = await readdir(path).catch((error) => {
    if (error?.code === "ENOENT") return [];
    throw error;
  });
  if (existing.length > 0) {
    throw new RpcError({
      status: 409,
      code: "BUSINESS_FILE_EXISTS",
      message: "A business file needs a new or empty folder.",
    });
  }
}

function unwrapDataKey(envelope: KeyEnvelope, secret: UnlockSecret) {
  return "passphrase" in secret
    ? unwrapWithPassphrase(envelope, secret.passphrase)
    : unwrapWithRecoveryKey(envelope, secret.recoveryKey);
}

function backupFailure(error: unknown) {
  if (isRpcError(error)) return error.message;
  const code = (error as { code?: string })?.code;
  if (code === "ENOENT") return "The backup folder can't be found. Connect its drive or choose another folder.";
  if (code === "ENOSPC") return "The backup folder's drive is full.";
  if (code === "EACCES" || code === "EPERM") return "kleaf may not write to the backup folder.";
  return `The backup could not be written: ${(error as Error)?.message ?? String(error)}`;
}

const requirePassphrase = (passphrase: string) => {
  if (!passphrase) {
    throw new RpcError({ status: 400, code: "PASSPHRASE_REQUIRED", message: "Choose a passphrase." });
  }
  if (!isLongEnough(passphrase)) {
    throw new RpcError({ status: 400, code: "PASSPHRASE_TOO_SHORT", ...TOO_SHORT });
  }
};

/** Replaces the key envelope atomically: an interruption leaves the old envelope or the new one, never neither. */
const writeEnvelope = (folder: string, envelope: KeyEnvelope) =>
  writeFileAtomic(join(folder, BUSINESS_FILE.envelope), JSON.stringify(envelope, null, 2));

/**
 * `argon2` pins the passphrase-slot cost instead of calibrating it to this
 * computer (about 0.5–1 s); tests pin the RFC 9106 floor to stay fast.
 * `now` is the clock that decides the day of an automatic backup.
 * `migrationsFolder` is the migration chain (tests run older and newer ones).
 * `agentCallsPerMinute` is each agent grant's rate limit (tests raise it).
 */
export function createLocalService(
  options: { argon2?: Argon2Params; now?: () => Date; migrationsFolder?: string; agentCallsPerMinute?: number } = {},
) {
  const now = options.now ?? (() => new Date());
  const migrations = readMigrations(options.migrationsFolder ?? MIGRATIONS_FOLDER);
  let file: { path: string; envelope: KeyEnvelope; backups: BackupState } | null = null;
  /** The open database; `changed` once a call committed a change since this unlock's last automatic backup. */
  let open: { writer: Connection; reader: Connection; changed?: boolean } | null = null;
  const changeListeners = new Set<(change: LocalChange) => void>();
  /** A recovery slot shown to the person but not stored until they confirm it. */
  let issued: { path: string; slot: RecoverySlot } | null = null;
  /** How many locks so far, so an unlock can tell that one came while it derived the key. */
  let locks = 0;
  const agents = createAgentAccess({
    now,
    callsPerMinute: options.agentCallsPerMinute,
    announce: (changeSource) => announce({ kind: "agents", changeSource }),
  });

  const lockedError = () =>
    new RpcError({ status: 423, code: "LOCKED", message: "kleaf is locked." });
  const noBackupFolder = () =>
    new RpcError({ status: 409, code: "NO_BACKUP_FOLDER", message: "Choose a backup folder first." });

  function selectedFile() {
    if (!file) {
      throw new RpcError({ status: 409, code: "NO_BUSINESS_FILE", message: "Open a business file first." });
    }
    return file;
  }

  /**
   * Rewraps one slot on disk, then in memory (an undefined slot removes it).
   * Runs alone, so two changes can't undo each other.
   */
  function replaceSlot<S extends SlotName>(path: string, name: S, slot: KeyEnvelope["slots"][S]) {
    return exclusive(async () => {
      if (file?.path !== path) {
        throw new RpcError({ status: 409, code: "NO_BUSINESS_FILE", message: "Open a business file first." });
      }
      const slots = { ...file.envelope.slots, [name]: slot };
      if (slot === undefined) delete slots[name];
      const envelope = { ...file.envelope, slots };
      await writeEnvelope(path, envelope);
      if (file?.path === path) file.envelope = envelope; // in place: a backup under way then writes the new slots
    });
  }

  /**
   * Opens the writer and the read-only reader, checks the business file and
   * upgrades it (upgrade.ts). Before an upgrade a backup of the file as it was
   * is written ("before upgrade", never pruned; see backUpBeforeUpgrade) and
   * returned; without one the upgrade is refused, and an upgrade changes
   * nothing unless it completes. The service never
   * keeps the data key: it is zeroed once both connections hold it, so
   * closing them on lock leaves no key in the service.
   */
  async function openDatabase(path: string, dataKey: Uint8Array): Promise<BackupRecord | null> {
    const locksBefore = locks;
    const selected = file!;
    const databasePath = join(path, BUSINESS_FILE.database);
    let writer: Connection | undefined;
    let reader: Connection;
    try {
      writer = openConnection(databasePath, dataKey);
      reader = openConnection(databasePath, dataKey, { readOnly: true });
    } catch (error) {
      writer?.raw.close();
      throw error;
    } finally {
      dataKey.fill(0);
    }
    const close = () => {
      reader.raw.close();
      writer.raw.close();
    };
    try {
      const version = checkBusinessFile(writer.raw, migrations);
      // A new business file (version 0) has nothing to back up before its first migrations.
      const backup = version > 0 && version < migrations.length ? await backUpBeforeUpgrade({ reader }, selected) : null;
      // A lock while the backup was written wins over this open.
      if (locks !== locksBefore) throw lockedError();
      if (open || file !== selected) {
        close(); // already unlocked meanwhile, or another file was opened
        return null;
      }
      upgrade(writer.raw, migrations, version);
      open = { writer, reader };
      return backup;
    } catch (error) {
      close();
      throw error;
    }
  }

  /**
   * The backup a business file gets before this version upgrades it: into the
   * backup folder, or beside the business file when none is chosen or it
   * can't be reached. When neither can be written the upgrade is refused, so
   * no version ever migrates a business file without a backup first.
   */
  async function backUpBeforeUpgrade(connections: { reader: Connection }, selected: NonNullable<typeof file>) {
    const chosen = selected.backups.folder ? await backUp(connections, selected, "before upgrade") : null;
    const record = chosen?.ok ? chosen : await backUp(connections, selected, "before upgrade", dirname(selected.path));
    if (!record.ok) {
      throw new RpcError({
        status: 500,
        code: "BUSINESS_FILE_UPGRADE_FAILED",
        message: "This version of kleaf upgrades the business file only after backing it up, and could not back it up, so nothing was changed. {{reason}}",
        params: { reason: record.message ?? "" },
      });
    }
    return record;
  }

  /**
   * Writes a backup of the open database into `folder` (the backup folder
   * unless given) and records the attempt. An automatic one also prunes the automatic backups beyond
   * the newest AUTOMATIC_BACKUPS_KEPT; manual backups and other files are never touched.
   */
  async function backUp(
    connections: { reader: Connection },
    selected: NonNullable<typeof file>,
    kind: "on demand" | "automatic" | "before upgrade",
    folder = selected.backups.folder,
  ): Promise<BackupRecord> {
    const automatic = kind === "automatic";
    const at = now();
    const state = selected.backups;
    let record: BackupRecord;
    try {
      if (!folder) throw noBackupFolder();
      const name = `${businessFileName(selected.path)} ${localDay(at)} ${localTime(at)}${kind === "on demand" ? "" : ` ${kind}`}`;
      let target = join(folder, name + BACKUP_EXTENSION);
      for (let n = 2; existsSync(target); n++) target = join(folder, `${name} (${n})${BACKUP_EXTENSION}`);
      await writeBackup(connections.reader, selected.envelope, target, at);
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
    await saveBackupState(selected.path, state).catch((error) =>
      console.error("[local service] the backup record could not be saved:", error),
    );
    return record;
  }

  /**
   * Drops access at once, then closes the database when no write transaction
   * is running. Closing is the last moment the data key is held, so it first
   * writes the day's automatic backup when a backup folder is chosen and the
   * day has none yet, the last attempt failed, or something changed since this
   * unlock's last one (which then replaces the day's backup, so the folder
   * keeps one a day and it holds everything entered before the close). It
   * returns that attempt, or null when none was due.
   */
  async function lock(): Promise<BackupRecord | null> {
    const closing = open;
    const selected = file;
    open = null;
    locks++;
    issued = null; // its key left the screen with the lock
    if (!closing) return null;
    return exclusive(async () => {
      try {
        if (!selected?.backups.folder) return null;
        const { automatic, last } = selected.backups;
        const latest = automatic.at(-1);
        const due =
          closing.changed ||
          !latest ||
          localDay(new Date(latest.at)) !== localDay(now()) ||
          (last?.automatic && !last.ok);
        return due ? await backUp(closing, selected, "automatic") : null;
      } finally {
        closing.reader.raw.close();
        closing.writer.raw.close();
      }
    });
  }

  return {
    /**
     * Creates a business file in an empty or new folder and leaves it
     * unlocked. `setup` names its business country, whose preset seeds the
     * settings: there is no business file without one.
     * `sample` is the sample business file's (sample-business.ts): a fixed
     * recovery secret and the source its public ids are drawn from while
     * it stays open.
     */
    async create(
      path: string,
      passphrase: string,
      setup: CountrySetup,
      sample?: { recoverySecret: Uint8Array; publicIdBytes: RandomBytes },
    ): Promise<{ recoveryKey: string }> {
      requirePassphrase(passphrase);
      const seeded = countrySettings(setup);
      await requireNewFolder(path);
      await lock();
      file = null;
      await mkdir(path, { recursive: true, mode: 0o700 });
      const dataKey = crypto.getRandomValues(new Uint8Array(32));
      const { envelope, recoveryKey } = await createEnvelope(
        dataKey,
        passphrase,
        options.argon2 ?? (await measureArgon2()),
        sample?.recoverySecret,
      );
      await writeEnvelope(path, envelope);
      file = { path, envelope, backups: noBackups() };
      await openDatabase(path, dataKey);
      if (sample) drawPublicIdsFrom(open!.writer.db, sample.publicIdBytes);
      await createSettings(open!.writer.db, seeded);
      await markFolder(path);
      return { recoveryKey };
    },

    /** Selects an existing business file, locked. Closes the previous one first. */
    async open(path: string) {
      await lock();
      file = null;
      const text = await readFileIfExists(join(path, BUSINESS_FILE.envelope));
      if (text === null && !existsSync(join(path, BUSINESS_FILE.database))) {
        throw new RpcError({ status: 404, code: "NOT_A_BUSINESS_FILE", message: "This folder is not a kleaf business file." });
      }
      file = { path, envelope: parseEnvelope(text ?? ""), backups: await readBackupState(path) };
    },

    /**
     * Unlocks the selected business file with its passphrase, recovery key or
     * keyring secret. Returns the backup written before an upgrade, if any.
     */
    async unlock(secret: UnlockSecret | KeyringSecret): Promise<BackupRecord | null> {
      const { path, envelope } = selectedFile();
      const locksBefore = locks;
      const dataKey =
        "keyringSecret" in secret
          ? await unwrapWithKeyringSecret(envelope, secret.keyringSecret)
          : await unwrapDataKey(envelope, secret);
      // A lock that came while the key was derived wins over this unlock.
      if (locks !== locksBefore) {
        dataKey.fill(0);
        throw lockedError();
      }
      if (open || file?.path !== path) {
        dataKey.fill(0); // already unlocked meanwhile, or another file was opened
        return null;
      }
      return openDatabase(path, dataKey);
    },

    lock,

    /** Where backups go from now on: an existing folder (an external drive, a NAS, a synced folder). */
    async setBackupFolder(folder: string) {
      const selected = file;
      if (!open || !selected) throw lockedError();
      const isFolder = await stat(folder).then((s) => s.isDirectory(), () => false);
      if (!isFolder) {
        throw new RpcError({ status: 400, code: "BACKUP_FOLDER_UNAVAILABLE", message: "Choose an existing folder." });
      }
      selected.backups.folder = folder;
      await saveBackupState(selected.path, selected.backups);
    },

    /** Backs up the open business file into the backup folder now. Never pruned. */
    async backUp() {
      const current = open;
      const selected = file;
      if (!current || !selected) throw lockedError();
      if (!selected.backups.folder) throw noBackupFolder();
      const record = await backUp(current, selected, "on demand");
      if (!record.ok) throw new RpcError({ status: 500, code: "BACKUP_FAILED", message: record.message! });
      return record;
    },

    /**
     * Restores a backup as a new business file at `path`, a new or empty
     * folder, and leaves it unlocked in place of the open one. Unknown format
     * versions, bad checksums, wrong secrets and failed integrity checks are
     * refused before anything is created; the open business file is only
     * closed, as `lock` closes it, and its automatic backup attempt is returned.
     */
    async restore(backupFile: string, secret: UnlockSecret, path: string): Promise<BackupRecord | null> {
      await requireNewFolder(path);
      const { envelope, snapshot } = await readBackup(backupFile);
      const dataKey = await unwrapDataKey(envelope, secret);
      const staging = join(dirname(path), `.${basename(path)}.restoring`);
      try {
        await rm(staging, { recursive: true, force: true }); // left by an interrupted restore
        await mkdir(staging, { recursive: true, mode: 0o700 });
        await writeFile(join(staging, BUSINESS_FILE.database), snapshot, { mode: 0o600, flush: true });
        checkRestoredDatabase(join(staging, BUSINESS_FILE.database), dataKey, migrations);
        await writeFile(join(staging, BUSINESS_FILE.envelope), JSON.stringify(envelope, null, 2), {
          mode: 0o600,
          flush: true,
        });
        if (existsSync(path)) await rmdir(path); // empty, checked above
        await rename(staging, path);
      } catch (error) {
        dataKey.fill(0);
        await rm(staging, { recursive: true, force: true });
        throw error;
      }
      const closed = await lock();
      file = { path, envelope, backups: noBackups() };
      await openDatabase(path, dataKey);
      await markFolder(path);
      return closed;
    },

    /** Calls `listener` after every RPC that committed a change; returns the unsubscribe. */
    onChange(listener: (change: LocalChange) => void) {
      changeListeners.add(listener);
      return () => void changeListeners.delete(listener);
    },

    /**
     * Sets a new passphrase, proven by the current passphrase or the recovery
     * key. Only the passphrase slot is rewrapped: the data key, the database
     * and every other slot stay as they are.
     */
    async changePassphrase(current: UnlockSecret, newPassphrase: string) {
      requirePassphrase(newPassphrase);
      const { path, envelope } = selectedFile();
      const dataKey = await unwrapDataKey(envelope, current);
      try {
        const argon2 = options.argon2 ?? (await measureArgon2());
        await replaceSlot(path, "passphrase", await passphraseSlot(envelope.fileId, dataKey, newPassphrase, argon2));
      } finally {
        dataKey.fill(0);
      }
    },

    /**
     * Makes a new recovery key, proven by the passphrase, and shows it. The old
     * key keeps working until the person confirms they have stored the new one.
     */
    async reissueRecoveryKey(passphrase: string): Promise<{ recoveryKey: string }> {
      const { path, envelope } = selectedFile();
      const dataKey = await unwrapWithPassphrase(envelope, passphrase);
      try {
        const { slot, recoveryKey } = await newRecoverySlot(envelope.fileId, dataKey);
        issued = { path, slot };
        return { recoveryKey };
      } finally {
        dataKey.fill(0);
      }
    },

    /** Stores the recovery key just issued, which retires the old one. */
    async confirmRecoveryKey(recoveryKey: string) {
      const { path, envelope } = selectedFile();
      const pending = issued?.path === path ? issued : null;
      // Only the key on screen opens the issued slot, so an older issue (another window's) can't be stored by mistake.
      const dataKey = pending
        ? await unwrapWithRecoveryKey({ ...envelope, slots: { ...envelope.slots, recovery: pending.slot } }, recoveryKey).catch(
            (error) => {
              // Another key than the one issued is "not issued"; any other failure keeps its own code.
              if (isRpcError(error) && error.code === "WRONG_RECOVERY_KEY") return null;
              throw error;
            },
          )
        : null;
      if (!pending || !dataKey) {
        throw new RpcError({ status: 409, code: "RECOVERY_KEY_NOT_ISSUED", message: "Issue a new recovery key first." });
      }
      dataKey.fill(0);
      await replaceSlot(path, "recovery", pending.slot);
      if (issued === pending) issued = null; // after the write, so a failed one can be confirmed again
    },

    /** Whether `passphrase` is the business file's. It opens nothing and gives nothing back: discreet mode asks it before turning off. */
    async checkPassphrase(passphrase: string): Promise<{ ok: true }> {
      (await unwrapWithPassphrase(selectedFile().envelope, passphrase)).fill(0);
      return { ok: true };
    },

    /**
     * The raw data key, as hex, for opening the database in standard SQLCipher
     * tools. Only the passphrase proves it (not the recovery key or a device
     * unlock). It is never stored or logged; changing the passphrase keeps it.
     */
    async revealKey(passphrase: string): Promise<{ databaseKey: string }> {
      const dataKey = await unwrapWithPassphrase(selectedFile().envelope, passphrase);
      const databaseKey = Buffer.from(dataKey).toString("hex");
      dataKey.fill(0);
      return { databaseKey };
    },

    /**
     * "Remember on this computer" (Linux): adds a keyring slot, proven by the
     * passphrase, in place of any earlier one, and returns its secret for the
     * desktop keyring to keep. Backups never carry it.
     */
    async addKeyringSlot(passphrase: string): Promise<{ keyringSecret: string }> {
      const { path, envelope } = selectedFile();
      const dataKey = await unwrapWithPassphrase(envelope, passphrase);
      try {
        const { slot, keyringSecret } = await newKeyringSlot(envelope.fileId, dataKey);
        await replaceSlot(path, "keyring", slot);
        return { keyringSecret };
      } finally {
        dataKey.fill(0);
      }
    },

    /** Removes the keyring slot, so its secret no longer opens the business file. Taking access away needs no proof. */
    async removeKeyringSlot() {
      const { path, envelope } = selectedFile();
      if (envelope.slots.keyring) await replaceSlot(path, "keyring", undefined);
    },

    /**
     * Checks an agent grant's token against the open business file (agents.ts):
     * the grant, its switches and the change source its calls carry.
     */
    async authorizeAgent(token: string, clientLabel?: string | null) {
      const current = open;
      if (!current) throw lockedError();
      return agents.authorize(
        { reader: current.reader.db, writer: current.writer.db },
        () => open === current,
        token,
        clientLabel,
      );
    },

    /** A bridge attached with `token`: its grant's agent shows as connected until what this returns is called. */
    agentConnected: agents.connected,

    /** Counts a change the agent of `grantId` just made, for the day and in all. */
    async noteAgentChange(grantId: string) {
      const current = open;
      if (!current) return;
      const today = dateInTimeZone((await readSettings(current.reader.db)).timeZone, now());
      await agents.noteChange(current.writer.db, grantId, today);
    },

    status() {
      return {
        path: file?.path ?? null,
        locked: open === null,
        keyringSlot: Boolean(file?.envelope.slots.keyring),
        schemaVersion: open ? schemaVersion(open.reader.raw) : null,
        backup: file ? { folder: file.backups.folder, last: file.backups.last } : null,
        connections: open
          ? { writer: connectionSettings(open.writer), reader: connectionSettings(open.reader) }
          : null,
      };
    },

    /**
     * Runs one RPC as the fixed local owner. Refuses unknown names and
     * arguments that fail the handler's zod schema before the handler runs.
     * Mutations (per the registry) need a clientMutationId and get the write
     * pool; reads get a pool that refuses to write. Errors are RpcErrors.
     */
    async dispatch(name: string, args: unknown, changeSource: ChangeSource): Promise<unknown> {
      const current = open;
      if (!current) throw lockedError();
      if (!isRpcName(name)) {
        throw new RpcError({ status: 404, code: "RPC_NOT_FOUND", message: `Unknown RPC: ${name}` });
      }
      const handler: LocalRpcHandler = localRpcHandlers[name];
      if (!isChangeSource(changeSource)) {
        throw new RpcError({ status: 400, code: "INVALID_CHANGE_SOURCE", message: "Unknown change source." });
      }
      const parsed = rpcSchemas[name].safeParse(args ?? {});
      if (!parsed.success) {
        throw new RpcError({
          status: 400,
          code: "VALIDATION_ERROR",
          message: "Invalid arguments: {{problems}}",
          params: { problems: formatArgsError(parsed.error) },
        });
      }
      const validArgs = parsed.data as Record<string, any>;
      const isMutation = isWriteRpc(name);
      // The one place a write's identity is checked: its receipt is kept under it (local/mutations.ts).
      if (isMutation && !String(validArgs.clientMutationId ?? "").trim()) {
        throw new RpcError({
          status: 400,
          code: "MUTATION_IDENTITY_REQUIRED",
          message: "clientMutationId is required for every business change.",
        });
      }

      const { timeZone, country: businessCountry } = await readSettings(current.reader.db);
      const session: LocalSession = {
        changeSource,
        timeZone,
        today: dateInTimeZone(timeZone, now()),
        businessCountry,
        agents: agents.activity,
        logged: [],
      };
      let committed = false;
      let receipted = false;
      const writes = writePool(current.writer);
      const pool: LocalPool = {
        operation: name,
        // Only runMutation opens it, so an opened transaction means the write kept its receipt.
        transaction: async (work) => {
          receipted = true;
          const before = session.logged!.length;
          try {
            const result = await writes.transaction(work);
            committed = true;
            return result;
          } catch (error) {
            session.logged!.length = before; // rolled back: those entries were never written
            throw error;
          }
        },
      };
      try {
        const result = await handler({
          db: current.reader.db,
          pool: isMutation ? pool : readOnlyPool,
          session,
          args: validArgs,
        });
        // A write that never went through runMutation has no idempotency receipt: a retry would repeat it.
        if (isMutation && !receipted) {
          throw new RpcError({
            status: 500,
            code: "MUTATION_WITHOUT_RECEIPT",
            message: `${name} changed nothing through the mutation executor.`,
          });
        }
        return result ?? null;
      } catch (error) {
        if (isRpcError(error)) throw error;
        if (open !== current) throw lockedError(); // locked while the call ran
        throw toRpcError(error, `[local service] ${name}`);
      } finally {
        // Also after a failure: a handler may have committed before it threw.
        if (committed) {
          const kind = changeKindOf(name);
          // Notifications are no records: a toast alone doesn't call for an automatic backup.
          if (kind === "records") current.changed = true;
          announce({ kind, changeSource, changes: session.logged });
        }
      }
    },
  };

  function announce(change: LocalChange) {
    for (const listener of changeListeners) {
      try {
        listener(change);
      } catch (error) {
        console.error("[local service] a change listener failed:", error); // the change itself is committed
      }
    }
  }
}
