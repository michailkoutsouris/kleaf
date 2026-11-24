// The local service: the single in-process module that owns the open business
// file and is the only holder of its data key. Every surface (the desktop
// window, the MCP bridge, the later browser view) is a thin adapter over its
// lifecycle operations and its one dispatch operation. See AGENTS.md, "Local
// service", for how to port a module onto it.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

import { requireClientMutationId } from "../lib/mutation-contract";
import { isRpcError, RpcError } from "../lib/rpc-error";
import { AWAITING_LOCAL_PORT, isRegisteredRpc, localRpcHandlers, MUTATION_NAMES } from "../routes/registry";
import type { ChangeSource, LocalSession } from "../routes/types";
import { HttpError } from "../session";
import { formatArgsError, rpcSchemas } from "../validation";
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
  parseEnvelope,
  unwrapWithPassphrase,
  unwrapWithRecoveryKey,
  type Argon2Params,
  type KeyEnvelope,
} from "./envelope";

/** A business file is a folder holding these (plus the database's -wal/-shm while open). */
export const BUSINESS_FILE = { database: "business.db", envelope: "key-envelope.json" } as const;

/** The one organization every business file holds, so org-scoped handlers run unchanged. */
export const LOCAL_ORGANIZATION_ID = "local";

const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../drizzle-local", import.meta.url).href);
const CHANGE_SOURCE = /^(desktop|browser|mcp:.+)$/;

export type UnlockSecret = { passphrase: string } | { recoveryKey: string };
/** Announced after an RPC committed a change, so every surface can refresh what it shows. */
export type LocalChange = { rpc: string; changeSource: ChangeSource };
export type LocalService = ReturnType<typeof createLocalService>;

/**
 * `argon2` pins the passphrase-slot cost instead of calibrating it to this
 * computer (about 0.5–1 s); tests pin the RFC 9106 floor to stay fast.
 */
export function createLocalService(options: { argon2?: Argon2Params } = {}) {
  let file: { path: string; envelope: KeyEnvelope } | null = null;
  let open: { writer: Connection; reader: Connection } | null = null;
  const changeListeners = new Set<(change: LocalChange) => void>();

  const lockedError = () =>
    new RpcError({ status: 423, code: "LOCKED", message: "LM Korvin is locked." });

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
      if (!passphrase) {
        throw new RpcError({ status: 400, code: "PASSPHRASE_REQUIRED", message: "Choose a passphrase." });
      }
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
      await writeFile(join(path, BUSINESS_FILE.envelope), JSON.stringify(envelope, null, 2), {
        mode: 0o600,
        flush: true,
      });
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
      if (!file) {
        throw new RpcError({ status: 409, code: "NO_BUSINESS_FILE", message: "Open a business file first." });
      }
      const { path, envelope } = file;
      const dataKey =
        "passphrase" in secret
          ? await unwrapWithPassphrase(envelope, secret.passphrase)
          : await unwrapWithRecoveryKey(envelope, secret.recoveryKey);
      if (open || file?.path !== path) {
        dataKey.fill(0); // already unlocked meanwhile, or another file was opened
        return;
      }
      openDatabase(path, dataKey);
    },

    lock,

    /** Calls `listener` after every RPC that committed a change; returns the unsubscribe. */
    onChange(listener: (change: LocalChange) => void) {
      changeListeners.add(listener);
      return () => void changeListeners.delete(listener);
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
      let committed = false;
      const writes = writePool(current.writer);
      const pool: LocalPool = {
        transaction: async (work) => {
          const result = await writes.transaction(work);
          committed = true;
          return result;
        },
      };
      try {
        const result = await handler({
          db: current.reader.db,
          pool: isMutation ? pool : readOnlyPool,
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
      } finally {
        // Also after a failure: a handler may have committed before it threw.
        if (committed) announce({ rpc: name, changeSource });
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
