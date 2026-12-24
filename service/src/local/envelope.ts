// The key envelope: the business file's random 256-bit data key, wrapped with
// AES-256-GCM in independent slots (ADR-0002). Changing a passphrase or
// reissuing the recovery key only rewraps its own slot.
//  - passphrase slot: Argon2id (WebAssembly, so it also runs in Electron, whose
//    BoringSSL-based Node has no Argon2), never below the RFC 9106 floor;
//  - recovery slot: HKDF-SHA256 over a printed 256-bit secret;
//  - keyring slot (optional, "Remember on this computer" on Linux): HKDF-SHA256
//    over a random 256-bit secret that the desktop keyring keeps.
import { argon2id } from "hash-wasm";

import { RpcError } from "../lib/rpc-error";
import { businessFileDamaged, businessFileTooOld, TOO_NEW_MESSAGE } from "./file-errors";

export type Argon2Params = {
  memoryKiB: number;
  iterations: number;
  parallelism: number;
};

/** RFC 9106 §4, second recommended option. Calibration never goes below it. */
export const ARGON2_FLOOR: Argon2Params = { memoryKiB: 65_536, iterations: 3, parallelism: 4 };

const TARGET_MS = 750; // middle of the 0.5–1 s unlock budget
const MAX_MEMORY_KIB = 262_144; // 256 MiB keeps unlock safe on 4 GB machines

/**
 * Parameters that make one derivation take about 0.5–1 s, given how long the
 * floor took on this computer. Memory grows first (doubling, up to 256 MiB),
 * then iterations; a computer slower than the target keeps the floor.
 */
export function calibrateArgon2(floorMs: number): Argon2Params {
  let { memoryKiB, iterations } = ARGON2_FLOOR;
  let ms = floorMs;
  while (ms * 2 <= TARGET_MS && memoryKiB * 2 <= MAX_MEMORY_KIB) {
    memoryKiB *= 2;
    ms *= 2;
  }
  iterations = Math.max(iterations, Math.floor((iterations * TARGET_MS) / ms));
  return { memoryKiB, iterations, parallelism: ARGON2_FLOOR.parallelism };
}

/** Times one floor-cost derivation here and calibrates from it. */
export async function measureArgon2(): Promise<Argon2Params> {
  const started = performance.now();
  await deriveArgon2("calibration", crypto.getRandomValues(new Uint8Array(16)), ARGON2_FLOOR);
  return calibrateArgon2(performance.now() - started);
}

type WrappedKey = { salt: string; iv: string; wrappedKey: string };
export type PassphraseSlot = WrappedKey & { kdf: "argon2id" } & Argon2Params;
export type RecoverySlot = WrappedKey & { kdf: "hkdf-sha256" };
export type KeyringSlot = WrappedKey & { kdf: "hkdf-sha256" };

const FORMAT = "kleaf-key-envelope";

export type KeyEnvelope = {
  format: typeof FORMAT;
  version: 1;
  fileId: string;
  slots: { passphrase: PassphraseSlot; recovery: RecoverySlot; keyring?: KeyringSlot };
};

export type SlotName = keyof KeyEnvelope["slots"];

const encoder = new TextEncoder();
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const aad = (fileId: string, slot: SlotName) =>
  encoder.encode(`kleaf/key-envelope/v1/${fileId}/${slot}`);

function deriveArgon2(passphrase: string, salt: Uint8Array, params: Argon2Params) {
  return argon2id({
    password: passphrase.normalize("NFC"),
    salt,
    iterations: params.iterations,
    parallelism: params.parallelism,
    memorySize: params.memoryKiB,
    hashLength: 32,
    outputType: "binary",
  });
}

/** For WebCrypto: every array here is backed by an ArrayBuffer, which the DOM's typings (the window's and the shell's checks) insist on. */
const bytes = (array: Uint8Array) => array as Uint8Array<ArrayBuffer>;

async function deriveHkdf(secret: Uint8Array, salt: Uint8Array, slot: "recovery" | "keyring") {
  const ikm = await crypto.subtle.importKey("raw", bytes(secret), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: bytes(salt), info: encoder.encode(`kleaf ${slot} slot v1`) },
    ikm,
    256,
  );
  return new Uint8Array(bits);
}

async function wrap(kek: Uint8Array, dataKey: Uint8Array, additionalData: Uint8Array, salt: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", bytes(kek), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bytes(additionalData) }, key, bytes(dataKey));
  kek.fill(0);
  return { salt: toBase64(salt), iv: toBase64(iv), wrappedKey: toBase64(new Uint8Array(wrapped)) };
}

/** Null when the key-encryption key is wrong (the GCM tag does not verify). */
async function unwrap(kek: Uint8Array, slot: WrappedKey, additionalData: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", bytes(kek), "AES-GCM", false, ["decrypt"]);
  kek.fill(0);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(slot.iv), additionalData: bytes(additionalData) },
      key,
      fromBase64(slot.wrappedKey),
    );
    return new Uint8Array(plain);
  } catch {
    return null;
  }
}

// Recovery key text: 32 secret bytes + 3 checksum bytes, base32, in groups of 4.
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

async function checksum(secret: Uint8Array) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes(secret))).slice(0, 3);
}

async function formatRecoveryKey(secret: Uint8Array) {
  const bytes = new Uint8Array([...secret, ...(await checksum(secret))]);
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  const chars = bits.match(/.{5}/g)!.map((chunk) => BASE32[parseInt(chunk, 2)]);
  return chars.join("").match(/.{4}/g)!.join("-");
}

/** The 32 secret bytes, or null when the text is not a well-formed recovery key. */
async function parseRecoveryKey(text: string) {
  const chars = text.toUpperCase().replace(/[\s-]/g, "");
  if (chars.length !== 56 || [...chars].some((c) => !BASE32.includes(c))) return null;
  let bits = "";
  for (const c of chars) bits += BASE32.indexOf(c).toString(2).padStart(5, "0");
  const bytes = Uint8Array.from(bits.match(/.{8}/g)!, (b) => parseInt(b, 2));
  const secret = bytes.slice(0, 32);
  const expected = await checksum(secret);
  return expected.every((b, i) => b === bytes[32 + i]) ? secret : null;
}

/** A passphrase slot for `dataKey` with a fresh salt. */
export async function passphraseSlot(
  fileId: string,
  dataKey: Uint8Array,
  passphrase: string,
  argon2: Argon2Params,
): Promise<PassphraseSlot> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const kek = await deriveArgon2(passphrase, salt, argon2);
  return { kdf: "argon2id", ...argon2, ...(await wrap(kek, dataKey, aad(fileId, "passphrase"), salt)) };
}

/**
 * A recovery slot over a new printed secret, and that secret's text. Only the
 * sample business file passes its own (public) `secret`; it is zeroed after.
 */
export async function newRecoverySlot(
  fileId: string,
  dataKey: Uint8Array,
  secret: Uint8Array = crypto.getRandomValues(new Uint8Array(32)),
): Promise<{ slot: RecoverySlot; recoveryKey: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const kek = await deriveHkdf(secret, salt, "recovery");
  const slot: RecoverySlot = { kdf: "hkdf-sha256", ...(await wrap(kek, dataKey, aad(fileId, "recovery"), salt)) };
  const recoveryKey = await formatRecoveryKey(secret);
  secret.fill(0);
  return { slot, recoveryKey };
}

/** A keyring slot over a new random secret, and that secret (base64) for the desktop keyring to keep. */
export async function newKeyringSlot(
  fileId: string,
  dataKey: Uint8Array,
): Promise<{ slot: KeyringSlot; keyringSecret: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const kek = await deriveHkdf(secret, salt, "keyring");
  const slot: KeyringSlot = { kdf: "hkdf-sha256", ...(await wrap(kek, dataKey, aad(fileId, "keyring"), salt)) };
  const keyringSecret = toBase64(secret);
  secret.fill(0);
  return { slot, keyringSecret };
}

/** Wraps `dataKey` in a passphrase slot and a new recovery slot. */
export async function createEnvelope(
  dataKey: Uint8Array,
  passphrase: string,
  argon2: Argon2Params,
  recoverySecret?: Uint8Array,
): Promise<{ envelope: KeyEnvelope; recoveryKey: string }> {
  const fileId = crypto.randomUUID();
  const { slot: recovery, recoveryKey } = await newRecoverySlot(fileId, dataKey, recoverySecret);
  const envelope: KeyEnvelope = {
    format: FORMAT,
    version: 1,
    fileId,
    slots: { passphrase: await passphraseSlot(fileId, dataKey, passphrase, argon2), recovery },
  };
  return { envelope, recoveryKey };
}

export async function unwrapWithPassphrase(envelope: KeyEnvelope, passphrase: string) {
  const slot = envelope.slots.passphrase;
  const kek = await deriveArgon2(passphrase, fromBase64(slot.salt), slot);
  const dataKey = await unwrap(kek, slot, aad(envelope.fileId, "passphrase"));
  if (!dataKey) {
    throw new RpcError({
      status: 401,
      code: "WRONG_PASSPHRASE",
      message: "The passphrase is not correct.",
    });
  }
  return dataKey;
}

export async function unwrapWithRecoveryKey(envelope: KeyEnvelope, recoveryKey: string) {
  const secret = await parseRecoveryKey(recoveryKey);
  const slot = envelope.slots.recovery;
  const dataKey = secret
    ? await unwrap(await deriveHkdf(secret, fromBase64(slot.salt), "recovery"), slot, aad(envelope.fileId, "recovery"))
    : null;
  secret?.fill(0);
  if (!dataKey) {
    throw new RpcError({
      status: 401,
      code: "WRONG_RECOVERY_KEY",
      message: secret
        ? "This recovery key does not open this business file."
        : "This is not a valid recovery key. Check it for typing mistakes.",
    });
  }
  return dataKey;
}

/** Refuses a business file without a keyring slot exactly as a secret that does not open it. */
export async function unwrapWithKeyringSecret(envelope: KeyEnvelope, keyringSecret: string) {
  const slot = envelope.slots.keyring;
  let secret: Uint8Array | null = null;
  try {
    secret = fromBase64(keyringSecret);
  } catch {
    // not base64: refused below
  }
  const dataKey =
    slot && secret?.length === 32
      ? await unwrap(await deriveHkdf(secret, fromBase64(slot.salt), "keyring"), slot, aad(envelope.fileId, "keyring"))
      : null;
  secret?.fill(0);
  if (!dataKey) {
    throw new RpcError({
      status: 401,
      code: "WRONG_KEYRING_SECRET",
      message: "The keyring no longer opens this business file.",
    });
  }
  return dataKey;
}

/** Parses a key envelope read from disk, refusing unknown formats and versions. */
export function parseEnvelope(text: string): KeyEnvelope {
  let parsed: Partial<KeyEnvelope> | null = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // reported below
  }
  if (!parsed?.slots?.passphrase || !parsed.slots.recovery) throw businessFileDamaged();
  if (parsed.format !== FORMAT) {
    // A whole envelope under another name is one from before the app was called kleaf (1.0.3 and earlier), not a damaged one.
    throw String(parsed.format).endsWith("-key-envelope") ? businessFileTooOld() : businessFileDamaged();
  }
  if (parsed.version !== 1) {
    throw new RpcError({
      status: 422,
      code: "BUSINESS_FILE_TOO_NEW",
      message: TOO_NEW_MESSAGE,
    });
  }
  return parsed as KeyEnvelope;
}
