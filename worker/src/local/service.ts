// The local service: the single in-process module that owns the open business
// file and is the only holder of its data key. Every surface (the desktop
// window, the MCP bridge, the later browser view) is a thin adapter over its
// lifecycle operations and its one dispatch operation. See AGENTS.md, "Local
// service", for how to port a module onto it.
import { mkdir, open as openFile, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

import { requireClientMutationId } from "../lib/mutation-contract";
import { isRpcError, RpcError } from "../lib/rpc-error";
import { AWAITING_LOCAL_PORT, isRegisteredRpc, localRpcHandlers, MUTATION_NAMES } from "../routes/registry";
import type { ChangeSource, LocalSession } from "../routes/types";
import { HttpError } from "../session";
import { formatArgsError, rpcSchemas } from "../validation";
import { connectionSettings, exclusive, openConnection, readOnlyPool, writePool, type Connection } from "./database";
import {
  createEnvelope,
  measureArgon2,
  newRecoverySlot,
  parseEnvelope,
  passphraseSlot,
  unwrapWithPassphrase,
  unwrapWithRecoveryKey,
  type Argon2Params,
  type KeyEnvelope,
  type RecoverySlot,
  type SlotName,
} from "./envelope";

/** A business file is a folder holding these (plus the database's -wal/-shm while open). */
export const BUSINESS_FILE = { database: "business.db", envelope: "key-envelope.json" } as const;

/** The one organization every business file holds, so org-scoped handlers run unchanged. */
export const LOCAL_ORGANIZATION_ID = "local";

const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../drizzle-local", import.meta.url).href);
const CHANGE_SOURCE = /^(desktop|browser|mcp:.+)$/;

export type UnlockSecret = { passphrase: string } | { recoveryKey: string };
export type LocalService = ReturnType<typeof createLocalService>;

const unwrapWith = (envelope: KeyEnvelope, secret: UnlockSecret) =>
  "passphrase" in secret
    ? unwrapWithPassphrase(envelope, secret.passphrase)
    : unwrapWithRecoveryKey(envelope, secret.recoveryKey);

const requirePassphrase = (passphrase: string) => {
  if (!passphrase) {
    throw new RpcError({ status: 400, code: "PASSPHRASE_REQUIRED", message: "Choose a passphrase." });
  }
};

/**
 * Replaces the key envelope atomically: the new one is written and flushed
 * beside it, then renamed over it, so an interruption leaves the old envelope
 * or the new one, never neither.
 */
async function writeEnvelope(folder: string, envelope: KeyEnvelope) {
  const target = join(folder, BUSINESS_FILE.envelope);
  const next = `${target}.next`;
  await writeFile(next, JSON.stringify(envelope, null, 2), { mode: 0o600, flush: true });
  try {
    await rename(next, target);
  } catch (error) {
    await rm(next, { force: true });
    throw error;
  }
  // The rename is durable once the folder itself is flushed (Windows can't open a folder for that).
  if (process.platform !== "win32") {
    const dir = await openFile(folder, "r");
    await dir.sync().finally(() => dir.close());
  }
}

/**
 * `argon2` pins the passphrase-slot cost instead of calibrating it to this
 * computer (about 0.5–1 s); tests pin the RFC 9106 floor to stay fast.
 */
export function createLocalService(options: { argon2?: Argon2Params } = {}) {
  let file: { path: string; envelope: KeyEnvelope } | null = null;
  let open: { writer: Connection; reader: Connection } | null = null;
  /** A recovery slot shown to the person but not stored until they confirm it. */
  let issued: { path: string; slot: RecoverySlot } | null = null;

  const lockedError = () =>
    new RpcError({ status: 423, code: "LOCKED", message: "LM Korvin is locked." });

  function selected() {
    if (!file) {
      throw new RpcError({ status: 409, code: "NO_BUSINESS_FILE", message: "Open a business file first." });
    }
    return file;
  }

  /** Rewraps one slot on disk, then in memory. Runs alone, so two changes can't undo each other. */
  function replaceSlot<S extends SlotName>(path: string, name: S, slot: KeyEnvelope["slots"][S]) {
    return exclusive(async () => {
      if (file?.path !== path) {
        throw new RpcError({ status: 409, code: "NO_BUSINESS_FILE", message: "Open a business file first." });
      }
      const envelope = { ...file.envelope, slots: { ...file.envelope.slots, [name]: slot } };
      await writeEnvelope(path, envelope);
      if (file?.path === path) file = { path, envelope };
    });
  }

  /**
   * Opens the writer (running pending migrations), then the read-only reader.
   * The service never keeps the data key: it is zeroed once both connections
   * hold it, so closing them on lock leaves no key in the service.
   */
  function openDatabase(path: string, dataKey: Uint8Array) {
    const databasePath = join(path, BUSINESS_FILE.database);
    try {
      const writer = openConnection(databasePath, dataKey);
      try {
        migrate(writer.db, { migrationsFolder: MIGRATIONS_FOLDER });
        open = { writer, reader: openConnection(databasePath, dataKey, { readOnly: true }) };
      } catch (error) {
        writer.raw.close();
        throw error;
      }
    } finally {
      dataKey.fill(0);
    }
  }

  /** Drops access at once, then closes the database when no write transaction is running. */
  async function lock() {
    const closing = open;
    open = null;
    issued = null; // its key left the screen with the lock
    if (closing) {
      await exclusive(() => {
        closing.reader.raw.close();
        closing.writer.raw.close();
      });
    }
  }

  return {
    /** Creates a business file in an empty or new folder and leaves it unlocked. */
    async create(path: string, passphrase: string): Promise<{ recoveryKey: string }> {
      requirePassphrase(passphrase);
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
      await lock();
      file = null;
      await mkdir(path, { recursive: true, mode: 0o700 });
      const dataKey = crypto.getRandomValues(new Uint8Array(32));
      const { envelope, recoveryKey } = await createEnvelope(
        dataKey,
        passphrase,
        options.argon2 ?? (await measureArgon2()),
      );
      await writeEnvelope(path, envelope);
      file = { path, envelope };
      openDatabase(path, dataKey);
      return { recoveryKey };
    },

    /** Selects an existing business file, locked. Closes the previous one first. */
    async open(path: string) {
      await lock();
      file = null;
      const text = await readFile(join(path, BUSINESS_FILE.envelope), "utf8").catch(() => "");
      file = { path, envelope: parseEnvelope(text) };
    },

    /** Unlocks the selected business file with its passphrase or recovery key. */
    async unlock(secret: UnlockSecret) {
      const { path, envelope } = selected();
      const dataKey = await unwrapWith(envelope, secret);
      if (open || file?.path !== path) {
        dataKey.fill(0); // already unlocked meanwhile, or another file was opened
        return;
      }
      openDatabase(path, dataKey);
    },

    lock,

    /**
     * Sets a new passphrase, proven by the current passphrase or the recovery
     * key. Only the passphrase slot is rewrapped: the data key, the database
     * and every other slot stay as they are.
     */
    async changePassphrase(current: UnlockSecret, newPassphrase: string) {
      requirePassphrase(newPassphrase);
      const { path, envelope } = selected();
      const dataKey = await unwrapWith(envelope, current);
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
      const { path, envelope } = selected();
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
      const { path, envelope } = selected();
      const pending = issued?.path === path ? issued : null;
      // Only the key on screen opens the issued slot, so an older issue (another window's) can't be stored by mistake.
      const dataKey = pending
        ? await unwrapWithRecoveryKey({ ...envelope, slots: { ...envelope.slots, recovery: pending.slot } }, recoveryKey).catch(
            () => null,
          )
        : null;
      if (!pending || !dataKey) {
        throw new RpcError({ status: 409, code: "RECOVERY_KEY_NOT_ISSUED", message: "Issue a new recovery key first." });
      }
      dataKey.fill(0);
      await replaceSlot(path, "recovery", pending.slot);
      if (issued === pending) issued = null; // after the write, so a failed one can be confirmed again
    },

    /**
     * The raw data key, as hex, for opening the database in standard SQLCipher
     * tools. Only the passphrase proves it (not the recovery key or a device
     * unlock). It is never stored or logged; changing the passphrase keeps it.
     */
    async revealKey(passphrase: string): Promise<{ databaseKey: string }> {
      const dataKey = await unwrapWithPassphrase(selected().envelope, passphrase);
      const databaseKey = Buffer.from(dataKey).toString("hex");
      dataKey.fill(0);
      return { databaseKey };
    },

    status() {
      return {
        path: file?.path ?? null,
        locked: open === null,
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
      if (!isRegisteredRpc(name)) {
        throw new RpcError({ status: 404, code: "RPC_NOT_FOUND", message: `Unknown RPC: ${name}` });
      }
      const handler = AWAITING_LOCAL_PORT.has(name) ? undefined : localRpcHandlers[name];
      if (!handler) {
        throw new RpcError({
          status: 501,
          code: "RPC_NOT_AVAILABLE",
          message: `${name} does not run on the business file yet.`,
        });
      }
      if (typeof changeSource !== "string" || !CHANGE_SOURCE.test(changeSource)) {
        throw new RpcError({ status: 400, code: "INVALID_CHANGE_SOURCE", message: "Unknown change source." });
      }
      const parsed = rpcSchemas[name].safeParse(args ?? {});
      if (!parsed.success) {
        throw new RpcError({
          status: 400,
          code: "VALIDATION_ERROR",
          message: `Invalid arguments: ${formatArgsError(parsed.error)}`,
        });
      }
      const validArgs = parsed.data as Record<string, any>;
      const isMutation = MUTATION_NAMES.has(name);
      if (isMutation) requireClientMutationId(validArgs);

      const session: LocalSession = {
        organizationId: LOCAL_ORGANIZATION_ID,
        userId: null,
        changeSource,
      };
      try {
        const result = await handler({
          db: current.reader.db,
          pool: isMutation ? writePool(current.writer) : readOnlyPool,
          session,
          args: validArgs,
        });
        return result ?? null;
      } catch (error) {
        if (isRpcError(error)) throw error;
        if (open !== current) throw lockedError(); // locked while the call ran
        if (error instanceof HttpError) {
          throw new RpcError({ status: error.status, code: "HTTP_ERROR", message: error.message });
        }
        console.error(`[local service] ${name} failed:`, error);
        throw new RpcError({
          status: 500,
          code: "INTERNAL_ERROR",
          message: "Something went wrong. Please try again.",
          cause: error,
        });
      }
    },
  };
}
