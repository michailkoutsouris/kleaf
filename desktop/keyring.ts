// "Remember on this computer" (Linux only, spec stories 24 and 25): the
// business file's keyring slot opens with a random secret, which Electron's
// safeStorage encrypts with a key the desktop keyring holds. The encrypted
// secret is the business file's keyring entry, kept in the user-data folder,
// one per business file, never beside the business file or in a backup.
//
// It is offered only when the keyring is positively a real one: the backend is
// GNOME libsecret or KWallet, and the async encryptor's ciphertext carries a
// keyring key's tag. Chromium tags each ciphertext with the key that made it
// (components/os_crypt/async/browser): "v11" the Secret Service, "v12" the
// Secret portal, and "v10" its fallback's hard-coded key, which protects
// nothing. Both have to hold, since getSelectedStorageBackend() follows the
// desktop name, not whether a keyring daemon answers
// (docs/offline-research/native-unlock.md §4, encrypted-local-database.md §5).
import type { SafeStorage } from "electron";

import { createJsonFile } from "../service/src/lib/state-file";
import { refuse as refused, type Reply } from "./reply";

export type SafeStorageApi = Pick<SafeStorage, "getSelectedStorageBackend" | "encryptStringAsync" | "decryptStringAsync">;
type Call = (request: { op: string } & Record<string, unknown>) => Promise<Reply>;
/** A business file's keyring entry: which keyring encrypted the secret, and the encrypted secret (base64). */
type Entry = { keyring: string; secret: string };

const REAL_KEYRINGS = ["gnome_libsecret", "kwallet", "kwallet5", "kwallet6"];
const KEYRING_TAGS = ["v11", "v12"];

const unavailable = (status = 409) => refused(status, "KEYRING_UNAVAILABLE", "Your desktop keyring is locked or not available.");
const damaged = () =>
  refused(
    409,
    "KEYRING_FILE_DAMAGED",
    "The keyring entries on this computer can't be read. Turn Remember on this computer off and on again.",
  );
const OK: Reply = { status: 200, body: null };

export function createRemember({
  call,
  safeStorage,
  platform,
  file,
}: {
  call: Call;
  safeStorage: SafeStorageApi;
  platform: NodeJS.Platform;
  /** The keyring entries' file in the user-data folder. */
  file: string;
}) {
  let lockedThisRun = false;

  /** "backend/tag" of a real keyring, or null: anything not positively identified hides the option. */
  async function identify() {
    if (platform !== "linux") return null;
    const backend = safeStorage.getSelectedStorageBackend();
    if (!REAL_KEYRINGS.includes(backend)) return null;
    const probe = await safeStorage.encryptStringAsync("kleaf keyring probe").catch(() => null);
    const tag = probe?.subarray(0, 3).toString("latin1");
    return tag && KEYRING_TAGS.includes(tag) ? `${backend}/${tag}` : null;
  }

  const entries = createJsonFile<Record<string, Entry>>(file);
  /** The keyring entries, or null when keyring.json exists but can't be read or parsed. */
  const readEntries = () =>
    entries.read().catch((error: unknown) => {
      console.error("[desktop] the keyring entries could not be read:", error);
      return null;
    });

  /** The service's selected business file and whether its envelope has a keyring slot. */
  const selected = async () => (await call({ op: "status" })).body as { path: string | null; keyringSlot: boolean };

  return {
    /** Settings: offered with a real keyring; on when this business file is remembered with this keyring. */
    async settings() {
      const keyring = await identify();
      const { path, keyringSlot } = await selected();
      const all = await readEntries();
      // With the entries unreadable, a file with a slot shows as on, so it can be turned off.
      const remembered = all === null ? keyringSlot : keyringSlot && path !== null && all[path]?.keyring === keyring;
      return { offered: keyring !== null, on: keyring !== null && remembered };
    },

    /** Adds the keyring slot (the passphrase proves it) and keeps its secret, encrypted by the keyring. */
    async turnOn(passphrase: string): Promise<Reply> {
      const keyring = await identify();
      const { path } = await selected();
      if (!keyring || !path) return unavailable();
      const reply = await call({ op: "addKeyringSlot", passphrase });
      if (reply.status !== 200) return reply;
      try {
        const secret = await safeStorage.encryptStringAsync((reply.body as { keyringSecret: string }).keyringSecret);
        // A damaged entries file is replaced: none of its entries can open anything.
        await entries.write({ ...(await readEntries()), [path]: { keyring, secret: secret.toString("base64") } });
        return OK;
      } catch (error) {
        console.error("[desktop] the keyring entry could not be saved:", error);
        await call({ op: "removeKeyringSlot" }); // a slot nobody can open is no use
        return unavailable(500);
      }
    },

    /** Removes the slot first (that is what opens the file), then deletes the keyring entry. */
    async turnOff(): Promise<Reply> {
      const { path } = await selected();
      const reply = await call({ op: "removeKeyringSlot" });
      if (reply.status !== 200 || !path) return reply;
      const { [path]: _deleted, ...rest } = (await readEntries()) ?? {};
      await entries.write(rest);
      return OK;
    },

    /**
     * Whether the unlock screen tries the keyring: only on Linux, only for a
     * business file with a keyring slot, and only until the first lock of this
     * run (native-unlock.md §4: after a lock, the passphrase again).
     */
    offersUnlock: (keyringSlot: boolean) => platform === "linux" && keyringSlot && !lockedThisRun,

    locked() {
      lockedThisRun = true;
    },

    /** Unlocks with the kept secret, or says why the passphrase is needed instead. */
    async unlock(): Promise<Reply> {
      const { path } = await selected();
      const all = await readEntries();
      const keyring = await identify();
      if (!keyring) return unavailable();
      if (all === null) return damaged();
      const entry = path ? all[path] : undefined;
      if (!entry) {
        return refused(409, "KEYRING_ENTRY_MISSING", "The keyring entry for this business file is missing on this computer.");
      }
      if (entry.keyring !== keyring) {
        return refused(
          409,
          "KEYRING_CHANGED",
          "Your desktop keyring has changed since you turned on Remember on this computer.",
        );
      }
      // shortcut: shouldReEncrypt (a rotated keyring key) is ignored; turning the option on again re-encrypts.
      const keyringSecret = await safeStorage
        .decryptStringAsync(Buffer.from(entry.secret, "base64"))
        .then(({ result }) => result, () => null);
      if (keyringSecret === null) return unavailable();
      // Checked last, so a lock while the keyring answered still wins.
      if (lockedThisRun) {
        return refused(423, "KEYRING_AFTER_LOCK", "After a lock, kleaf needs the passphrase until it restarts.");
      }
      return call({ op: "unlock", secret: { keyringSecret } });
    },
  };
}
