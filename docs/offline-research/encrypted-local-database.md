> Fact-checked 2026-11-24: `@journeyapps/sqlcipher` Windows/prebuild exclusion restored to the README's "in this phase" wording and its bundled SQLCipher (4.14.0) noted; Electron `safeStorage` Linux providers split by sync/async API, since the `basic_text` detection is documented only for the deprecated sync API in Electron 45; added a source for "Turso points new projects elsewhere". Confirmed unchanged: bs3mc 13.2.0 versions/targets/MIT, `bun:sqlite` `setCustomSQLite` macOS-only, PGlite 0.6.0 single connection and no encryption, libSQL SQLite3MC 1.9.0, SQLCipher 5 beta `cipher_compatibility`, Node `crypto.argon2` in 24.7.0.

# Encrypted local database for the business file

Research note, 2026-11-24. Question: which local engine and encryption scheme should hold one business file (about 85 relational tables plus attachments), with passphrase unlock, a printable recovery key, optional OS-keychain unlock, and backups that restore on another computer? Web facts cite primary sources. "Local test" means a measurement run for this note (method in §2).

**Summary**
1. Use SQLite with SQLite3 Multiple Ciphers (SQLite3MC) through `better-sqlite3-multiple-ciphers` 13.2.0. It is MIT-licensed and ships prebuilt binaries for 8 OS/arch targets (Node 22 and later, Electron 35 and later). In local tests it encrypted under Node 26.13 and Bun 1.4.5, and Drizzle's `better-sqlite3` driver accepted it.
2. Open the database with a random 256-bit data key passed as a raw key. Wrap that key with AES-256-GCM in three kinds of key slot: passphrase (Argon2id), recovery key (HKDF) and an optional device slot (OS keychain). A passphrase change re-wraps one slot. Rotating the data key rewrites the file, which took 0.6 to 2.0 s per 200 MB in local tests.
3. Back up with `VACUUM INTO`. In a local test its output was a consistent, compacted copy encrypted with the same key. Package it with the passphrase and recovery slots (never the device slot) as one backup file. Restoring then needs only the passphrase or the recovery key.
4. Keep attachments as BLOBs inside the encrypted database; today's upload cap is 5 MiB. Separate encrypted files are worth their cost only for large media.
5. Rejected options:
   - PGlite: no encryption at rest, a single connection, and a directory as its data store.
   - `bun:sqlite`: cannot load an encrypting build on Linux or Windows.
   - `@journeyapps/sqlcipher`: no Windows support and no prebuilt binaries "in this phase" (source build only, macOS and Linux).
   - libSQL: vendors SQLite 3.45.1 and SQLite3MC 1.9.0, and Turso points new projects elsewhere: "If you're starting a new project, you probably want to look into Turso", which "is currently in beta" ([libSQL README](https://github.com/tursodatabase/libsql)).

---

## 1. Candidates

| Option | Version, date | License | Encryption | Runtimes / platforms | Drizzle |
|---|---|---|---|---|---|
| **SQLite3MC via `better-sqlite3-multiple-ciphers`** | 13.2.0, 2026-11-16. Bundles SQLite 3.54.1 and SQLite3MC 2.7.1 ([release](https://github.com/m4heshd/better-sqlite3-multiple-ciphers/releases/tag/v13.2.0)); SQLite3MC 2.7.1 dated 2026-11-15 ([release](https://github.com/utelle/SQLite3MultipleCiphers/releases/tag/v2.7.1)) | MIT (package.json; [repo](https://github.com/utelle/SQLite3MultipleCiphers)) | Ciphers `aes128cbc`, `aes256cbc`, `chacha20` (default), `sqlcipher` (SQLCipher v1 to v4 compatible), `rc4`, `ascon128`, `aegis` ([pragmas](https://utelle.github.io/SQLite3MultipleCiphers/docs/configuration/config_sql_pragmas/), [overview](https://utelle.github.io/SQLite3MultipleCiphers/)) | Prebuilds for Windows, Linux, Alpine and macOS on x64 and arm64; Node 22 and later; Electron 35 and later ([release](https://github.com/m4heshd/better-sqlite3-multiple-ciphers/releases/tag/v13.2.0)). Node-API build (npm package file `binding.gyp:21`, `NAPI_VERSION=10`). Local test: Bun 1.4.5 works, Bun 1.3.10 panics | `drizzle-orm/better-sqlite3` accepts an existing client ([docs](https://orm.drizzle.team/docs/get-started-sqlite)); local test passed |
| SQLCipher (Zetetic) | 4.20.0, Oct 2026, on SQLite 3.54.1. 5.0.0-beta.1 tagged 2026-10-21 ([CHANGELOG](https://github.com/sqlcipher/sqlcipher/blob/master/CHANGELOG.md)) | BSD-3-style Community Edition license ([repo](https://github.com/sqlcipher/sqlcipher)) | v4: AES-256-CBC plus per-page HMAC-SHA512, PBKDF2-HMAC-SHA512 at 256,000 iterations ([design](https://www.zetetic.net/sqlcipher/design/)). v5 beta: AES-256-GCM, 8192-byte pages, 512,000 iterations; not compatible with v4 by default ([v5 CHANGELOG](https://github.com/sqlcipher/sqlcipher/blob/v5.0.0-beta.1/CHANGELOG.md)) | `@journeyapps/sqlcipher` 6.0.0 (2026-04-29) builds from source on macOS and Linux only and bundles SQLCipher 4.14.0 (SQLite 3.51.3), not 4.20.0; "Windows and prebuilt binary publishing are intentionally unsupported in this phase" ([README](https://github.com/journeyapps/node-sqlcipher)) | Only via a self-compiled better-sqlite3 ([v13.2.0 notes](https://github.com/WiseLibs/better-sqlite3/releases/tag/v13.2.0)) |
| libSQL `@libsql/client` | 0.18.0, with `libsql` 0.5.29 | MIT | `encryptionKey` option. The repo vendors SQLite3MC 1.9.0 ([version.h](https://github.com/tursodatabase/libsql/blob/main/libsql-ffi/bundled/SQLite3MultipleCiphers/src/sqlite3mc_version.h)) behind a `multiple-ciphers` feature ([build.rs](https://github.com/tursodatabase/libsql/blob/main/libsql-ffi/build.rs)). Local test: `sqlite_version()` = 3.45.1 | Local test: works on Node 26 and Bun 1.3.10 | `drizzle-orm/libsql`, with async interactive transactions (`worker/node_modules/drizzle-orm/libsql/session.js:60-71`) |
| `bun:sqlite` | Bun 1.4.5, 2026-11-19 | n/a | None. `setCustomSQLite` applies only on macOS. "On other operating systems, SQLite is statically linked: the call does nothing" ([Bun docs](https://bun.com/docs/runtime/sqlite)) | Bun only | `drizzle-orm/bun-sqlite` |
| PGlite | 0.6.0, 2026-11-23, PostgreSQL 19.0 ([release](https://github.com/electric-sql/pglite/releases)) | Apache-2.0 / PostgreSQL ([about](https://pglite.dev/docs/about)) | None. No filesystem backend mentions encryption ([filesystems](https://pglite.dev/docs/filesystems)) | Node and Bun via `file://`. "PGlite is single user/connection" ([README](https://github.com/electric-sql/pglite)) | `drizzle-orm/pglite` (`worker/node_modules/drizzle-orm/pglite`) |

PGlite in more detail:
- Its on-disk store is a Postgres data directory.
- `dumpDataDir()` writes a tarball that "may not be compatible with other Postgres versions" ([API](https://pglite.dev/docs/api)).
- Encrypting it would take a home-made encrypted `fs` layer, or an in-memory database plus encrypted dumps, which loses every write since the last dump in a crash.
- `pgcrypto` ships, but it provides functions, not storage encryption ([extensions](https://pglite.dev/extensions/)).

So PGlite's smaller port (`docs/offline-research/backend-runtime-and-db-dialect.md:139`) would trade a known porting cost for an unproven encryption and durability design.

## 2. Local tests run for this note

Setup: Apple M4, macOS. `better-sqlite3-multiple-ciphers@13.2.0` and `@libsql/client@0.18.0` were installed in a scratch directory with `--ignore-scripts`. Each test inserted the string `PLAINTEXT_MARKER_123` and then searched the files on disk for it. Every timing below comes from a single run and is indicative only.

- **Load and encrypt**
  - Node 26.13: works. It reports SQLite 3.54.1 and "SQLite3 Multiple Ciphers 2.7.1". The marker was not found in the `.db`, `-wal` or `-shm` files.
  - Bun 1.3.10 (the repo's local Bun): `panic: NAPI FATAL ERROR: Error::New napi_get_last_error_info`. Bun issue [#4290](https://github.com/oven-sh/bun/issues/4290) (V8 C++ addon APIs) is still open.
  - Bun 1.4.5: works.
- **Drizzle 0.44.7 with this client**
  - Queries work.
  - `db.transaction(async …)` throws "Transaction function cannot return a promise". This confirms the async-transaction blocker in `docs/offline-research/backend-runtime-and-db-dialect.md:133`.
- **libSQL**
  - `encryptionKey` encrypted the file under both Node and Bun.
  - An interactive `transaction('write')` with an `await` inside it committed correctly.
- **200 MB of BLOBs** (40 × 5 MiB, WAL mode). The last column is a `PRAGMA rekey` to a new raw key.

| Cipher | Insert | Read all | `VACUUM INTO` | Rekey |
|---|---|---|---|---|
| none | 0.62 s | 0.04 s | 0.32 s | n/a |
| `chacha20` | 1.21 s | 0.23 s | 0.71 s | 1.21 s |
| `sqlcipher` | 1.71 s | 0.40 s | 1.07 s | 2.05 s |
| `aegis` | 0.79 s | 0.08 s | 0.36 s | 0.58 s |

- **Backups**
  - `VACUUM INTO 'copy.db'` produced a file that opens with the source key and fails without it ("file is not a database").
  - The URI form `VACUUM INTO 'file:x?key=…'` created a file literally named `file:x?cipher=chacha20&key=…`. The package is compiled with `SQLITE_USE_URI=0` (npm package file `deps/defines.gypi:41`), so the key ended up in a filename.
  - `db.backup('new.db')` refused with "backup is not supported with incompatible source and target databases".
  - `sqlcipher_export()` returned "no such function". It exists only in SQLCipher proper.
- **KDF timing** (Node 26.13):

| KDF | Parameters | Time |
|---|---|---|
| Argon2id | 64 MiB, t=3, p=4 | 34 ms |
| Argon2id | 256 MiB, t=3, p=1 | 408 ms |
| Argon2id | 19 MiB, t=2, p=1 | 16 ms |
| PBKDF2-SHA512 | 256,000 iterations | 45 ms |

  `crypto.argon2Sync` exists in Bun 1.4.5 but not in Bun 1.3.10.

## 3. What gets encrypted

**SQLite3MC**
- Database pages and journal files are encrypted. Header bytes 16 to 23 are usually left in plaintext, and in-memory databases are not encrypted ([overview](https://utelle.github.io/SQLite3MultipleCiphers/)).
- Since 2.6.0, temporary files are encrypted whenever the main or an attached database is encrypted, using `chacha20` with random keys. Temporary data stays in memory by default ([temp files](https://utelle.github.io/SQLite3MultipleCiphers/docs/architecture/arch_temp_files/)).
- The package is compiled with `TEMP_STORE=2` (local test: `PRAGMA compile_options`). Never set `PRAGMA temp_store=FILE`.

**SQLCipher, for comparison** ([design](https://www.zetetic.net/sqlcipher/design/))
- The rollback journal, WAL page data and statement journals are encrypted.
- The master journal holds no page data but lists file paths. "Other transient files" are not encrypted.
- SQLCipher requires `SQLITE_TEMP_STORE` 2 or 3 ([repo](https://github.com/sqlcipher/sqlcipher)).

**`-shm` file.** This is the WAL index ([walformat](https://www.sqlite.org/walformat.html)). The local test found no marker in it.

**Outside the database's protection.** Process memory, swap and hibernation files, crash dumps, logs, and any export the user makes are not covered:
- `PRAGMA memory_security` wipes freed memory if it was compiled in. SQLite3MC deliberately does not lock pages against swap ([pragmas](https://utelle.github.io/SQLite3MultipleCiphers/docs/configuration/config_sql_pragmas/)).
- `secure_delete` zeroes deleted content ([pragma](https://www.sqlite.org/pragma.html)). Inside an encrypted file that content is ciphertext anyway, and `VACUUM INTO` purges it from backups ([vacuum](https://www.sqlite.org/lang_vacuum.html)).

**Wrong key.** `PRAGMA key` returns "ok" even for a wrong key, so verify it by reading `sqlite_master` ([pragmas](https://utelle.github.io/SQLite3MultipleCiphers/docs/configuration/config_sql_pragmas/)).

## 4. Keys: KDF, wrapping, recovery, rotation

**Raw data key, no built-in KDF.**
- SQLCipher accepts "Raw Key Data (Without Key Derivation)": 64 hex characters, which become 32 bytes ([API](https://www.zetetic.net/sqlcipher/sqlcipher-api/)).
- SQLite3MC accepts `x'…'` or `raw:` for every named cipher. Ascon and AEGIS gained this in 2.2.0 ([pragmas](https://utelle.github.io/SQLite3MultipleCiphers/docs/configuration/config_sql_pragmas/)).
- Passing a raw key bypasses each cipher's own KDF:
  - `sqlcipher`: PBKDF2, 256,000 iterations ([cipher](https://utelle.github.io/SQLite3MultipleCiphers/docs/ciphers/cipher_sqlcipher/))
  - `chacha20`: PBKDF2-SHA256, 64,007 iterations ([cipher](https://utelle.github.io/SQLite3MultipleCiphers/docs/ciphers/cipher_chacha20/))
  - `aegis`: Argon2id, t=2, 19,456 kB, p=1 ([cipher](https://utelle.github.io/SQLite3MultipleCiphers/docs/ciphers/cipher_aegis/))

The app then runs one KDF per unlock and can wrap the same data key several times.

**Key envelope.** It is stored outside the encrypted pages, so it lives next to the database:
- `dek` = 32 random bytes. It never touches disk unwrapped.
- Passphrase slot:
  - KEK = Argon2id(passphrase, 16-byte salt). Store the parameters in the slot.
  - The floor is RFC 9106's second recommended setting (t=3, p=4, m=64 MiB, 128-bit salt, 256-bit tag) ([RFC 9106 §4](https://www.rfc-editor.org/rfc/rfc9106.html#section-4)).
  - OWASP's minimum is m=19 MiB, t=2, p=1. Its PBKDF2 floor is 220,000 iterations of HMAC-SHA512 ([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)).
  - Unlocking is rare, so calibrate to roughly 0.5 to 1 s on low-end target hardware. 256 MiB with t=3 took 0.4 s on the M4 (§2).
- Recovery slot: a 256-bit random secret, printed in grouped base32 with a checksum. It is full-entropy, so derive its KEK with HKDF ([RFC 5869](https://www.rfc-editor.org/rfc/rfc5869)) rather than a slow KDF.
- Device slot: see §5.
- Wrap each slot with AES-256-GCM, using the file ID, slot type and format version as AAD. Do not use AES-KW: Electron's BoringSSL rejects it, and Electron closed that issue as not planned ([electron#41720](https://github.com/electron/electron/issues/41720)).

**Argon2 availability.**
- `crypto.argon2`/`argon2Sync` arrived in Node 24.7.0 ([Node docs](https://github.com/nodejs/node/blob/main/doc/api/crypto.md)).
- Bun 1.4.5 has it; Bun 1.3.10 does not (local test).
- Whether Electron's Node build exposes it was not verified.

**Rotation.**
- Changing the passphrase, or reissuing the recovery key, re-wraps one slot in milliseconds.
- Rotating the data key itself means `PRAGMA rekey`, which re-encrypts every page ([API](https://www.zetetic.net/sqlcipher/sqlcipher-api/)). That took 0.6 to 2.0 s per 200 MB (§2).
- SQLite3MC caveats ([rekey](https://utelle.github.io/SQLite3MultipleCiphers/docs/features/feat_rekey/)):
  - In WAL mode the salt is reused.
  - An interrupted decrypting rekey needs the old key and salt to roll back.
  - Since 2.7.0 the old salt is kept.
  - Rekey must not run inside a transaction.
- Safer: copy with `VACUUM INTO`, rekey the copy, verify it, then rename it over the original.

## 5. OS keychain (optional device unlock)

**Electron `safeStorage`** ([docs](https://www.electronjs.org/docs/latest/api/safe-storage))

| Platform | Backend | Protects against |
|---|---|---|
| macOS | Keychain | Other users, and other apps "without user override" |
| Windows | DPAPI | Other users, but **not** other apps running as the same user |
| Linux | Sync API: `kwallet`, `kwallet5`, `kwallet6` or `gnome-libsecret`. Async API: `org.freedesktop.portal.Secret` (preferred under Flatpak), the Secret Service API, or "a fallback provider" | Depends on the backend |

- **Linux with no keyring.** The sync API falls back to `basic_text`, where items are "encrypted via hardcoded plaintext password", i.e. unprotected; `getSelectedStorageBackend()` returning `basic_text` detects this. In the Electron 45 docs that detection is documented only for the sync API; the async API's "fallback provider" has no stated protection level or detection method. The main-branch docs (Electron 46) apply the `basic_text` note to the merged provider list. On `basic_text` (or `unknown`), do not offer device unlock, and test what the async fallback reports before relying on it.
- **API version.** In the Electron 45 docs (current stable, 45.4.1 on 2026-11-18) the sync API is deprecated and "will be removed in Electron 46"; the main-branch docs already say it "was removed in Electron 46". Use `encryptStringAsync`/`decryptStringAsync`.

**Windows DPAPI** ([CryptProtectData](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata))
- Typically only the same logon credential can decrypt, "usually" only on the same computer. Roaming profiles are an exception.
- `CRYPTPROTECT_LOCAL_MACHINE` opens decryption to every user on the machine. Never set it.

**macOS Keychain.** Items stored with `kSecAttrAccessibleWhenUnlockedThisDeviceOnly` "do not migrate to a new device" ([Apple](https://developer.apple.com/documentation/security/ksecattraccessiblewhenunlockedthisdeviceonly)).

**Linux libsecret** is a Secret Service D-Bus client ([libsecret](https://gnome.pages.gitlab.gnome.org/libsecret/)).

**Design consequences**
- The device slot wraps the data key under a random device key held in the OS store. It is machine-bound by design and is never written into backups.
- Device unlock lowers protection to "whoever can act as this OS user". On Windows that includes malware running as that user. Say so in the UI.
- Under a Tauri shell, `safeStorage` is unavailable. A keychain library is needed instead; the `keyring` crate 4.2.0 lists Apple, Windows, Secret Service and keyutils stores ([docs.rs](https://docs.rs/keyring/latest/keyring/)). Its behaviour with no provider is undocumented.

## 6. Backup and restore

**Snapshot.** `VACUUM INTO` produces "a consistent snapshot" and needs a non-existent or empty target. It fsyncs when `synchronous` is NORMAL or FULL. An interrupted run "might be incomplete and corrupt". It purges deleted content ([vacuum](https://www.sqlite.org/lang_vacuum.html)). The backup API costs less CPU and can run incrementally (same page).

**Behaviour under SQLite3MC** (local tests, §2)
- The copy keeps the source key. The documented URI-key form ([FAQ](https://utelle.github.io/SQLite3MultipleCiphers/docs/faq/faq_overview/)) must not be used with this package, because it writes the key into a filename.
- The online backup API to a fresh file is refused, so it fails safe rather than writing plaintext.

**SQLCipher, for comparison.** It supports the backup API from one encrypted database to another. The shell's `.backup` writes unencrypted output ([Zetetic forum, 2021](https://discuss.zetetic.net/t/cannot-perform-a-backup-from-encrypted-to-encrypted/5051)). `sqlcipher_export()` handles re-keying and plaintext conversion ([API](https://www.zetetic.net/sqlcipher/sqlcipher-api/)).

**Proposed backup file**
- One file containing:
  - a header (magic bytes, format version, file ID, app schema version);
  - the passphrase and recovery slots;
  - the `VACUUM INTO` snapshot bytes;
  - a SHA-256 over the whole file, to detect truncation.
- No online service is involved.
- **Restore:**
  1. Unwrap the data key with the passphrase or recovery key.
  2. Write the snapshot to a new path.
  3. Open it and run `PRAGMA integrity_check`.
  4. Add a local device slot.
  5. Register the file.
- Never overwrite an existing business file. This matches accepted decision 3: a failed import leaves files intact.

## 7. Attachments: BLOBs or separate files

**Facts**
- Today's upload cap is 5 MiB (`worker/src/index.ts:630`).
- SQLite's default maximum string or BLOB length is 1,000,000,000 bytes; the hard maximum is 2^31−3 ([limits](https://www.sqlite.org/limits.html)).
- SQLite's own measurements: BLOBs under 100 KB read faster from the database, larger ones from separate files. 8192- or 16384-byte pages give the best large-BLOB I/O. A 2017 rerun found SQLite 35% faster than the filesystem for 10 KB BLOBs ([intern-v-extern](https://www.sqlite.org/intern-v-extern-blob.html), [fasterthanfs](https://www.sqlite.org/fasterthanfs.html)).
- With encryption on, 5 MiB BLOBs read at roughly 2 to 10 ms each (§2).

**Recommendation: BLOBs in the database.** Put them in their own table, keyed by attachment ID, so that list queries never read BLOB pages. This gives:
- one key and one backup;
- atomic commits with the owning record;
- no orphaned files;
- encrypted file names and metadata.

**When to switch to separate encrypted files.** Only if users store large media (tens of MB each), or if total size makes `VACUUM INTO` backups slow; those scale linearly at about 2 to 5.5 s per GB on the M4. The costs of that design:
- a per-file AEAD key derived from the data key;
- two-step commits between database row and file;
- orphan cleanup;
- bundling the files into backups;
- file-size and timing metadata visible on disk.

## 8. Crash safety and concurrency

**Durability**
- Use WAL with `synchronous=FULL`. With NORMAL, WAL "is always consistent" but "a transaction committed … might roll back following a power loss" ([pragma](https://www.sqlite.org/pragma.html)).
- The package is compiled with `SQLITE_DEFAULT_WAL_SYNCHRONOUS=1` (npm package file `deps/defines.gypi:16`), so set FULL explicitly. That matters for an ERP, where receipts and stock movements must not vanish.

**Single writer**
- SQLite admits one writer at a time, and better-sqlite3 transactions are synchronous (§2).
- Use a process-wide async mutex plus `BEGIN IMMEDIATE`/`COMMIT` issued through the same connection, so the existing async handlers keep their awaits inside the transaction. Desktop IPC and MCP go through that one service, as `docs/offline-desktop-plan.md:23` already requires.

**Never modify a business file in place for a risky operation.** Rotation, restore, import and upgrade all write a new file, verify it, then rename it.

## 9. Options and recommendation

| | A. SQLite3MC via bs3mc (recommended) | B. SQLCipher, self-built | C. libSQL | D. PGlite |
|---|---|---|---|---|
| Encryption maturity | Maintained, releases in Nov 2026, pages and journals and temp files covered | Reference implementation; v5 format change in beta | Works, but the vendored SQLite3MC 1.9.0 predates temp-file encryption (2.6.0) | None built in |
| Shipping | npm prebuilds for 8 targets, Node and Electron | Own native build for 6 or more targets, plus a crypto provider (OpenSSL, CommonCrypto, LibTomCrypt or NSS) | npm prebuilds | Pure WASM |
| Async transactions | Need your own wrapper | Same | Native | Native, single connection |
| Port cost (sibling estimate) | 4 to 7 weeks | 4 to 7 weeks plus build pipeline | 4 to 7 weeks | 1 to 2 weeks plus an unsolved encryption and durability design |

**Within A, choose the cipher.**
- **Preferred: `sqlcipher` with `legacy=4`.** It is SQLCipher v4's on-disk format ([cipher](https://utelle.github.io/SQLite3MultipleCiphers/docs/ciphers/cipher_sqlcipher/)), and SQLCipher 5 still opens v4 files through `cipher_compatibility` ([v5 CHANGELOG](https://github.com/sqlcipher/sqlcipher/blob/v5.0.0-beta.1/CHANGELOG.md)). An open-source user could then open their own file with independent SQLCipher tools and the raw key; this was not tested here. Its cost: the slowest cipher in §2, and 4096-byte pages in legacy mode.
- **`aegis`.** Choose it if speed on low-end hardware matters more than interoperability.
- **`chacha20`.** The default, with Poly1305 per-page tags. It is readable only by SQLite3MC builds.

**Runtime.** Option A needs Bun 1.4.x or later (1.4.5 tested) or Node 22 or later. The repo's Bun 1.3.10 crashes on the addon and lacks `crypto.argon2`.

## 10. Open questions
1. Does Electron's BoringSSL-based Node expose `crypto.argon2`? If not, choose an Argon2id implementation: WASM or a native addon.
2. Do SQLite3MC `sqlcipher`/`legacy=4` files open in SQLCipher 4.20 and DB Browser for SQLite with the raw key? Test before promising users portability.
3. Repeat the §2 tests on Windows x64/arm64 and Linux, inside the packaged sidecar (`bun build --compile` or Node SEA) and under Electron. Only macOS arm64 was tested.
4. Measure timings on a low-end Windows laptop with antivirus, especially `VACUUM INTO`, unlock KDF calibration and first open.
5. What is the UX for Linux machines without a keyring (`basic_text`)? Hide device unlock, or explain why it is unavailable.
6. What is the live-file layout? The `.db`, `-wal`, `-shm` and key-envelope files together, or a package directory (§11).

## 11. Note on accepted decision 1 ("one encrypted business file")
This is feasible, but only the backup artifact is literally one file. A live SQLite database in WAL mode is the `.db` plus `-wal` and `-shm` ([walformat](https://www.sqlite.org/walformat.html)). The key envelope cannot sit inside the encrypted pages. The live business file is therefore a small set of files, or a directory/package that the app treats as one unit.

## Update 2026-11-24: verified in Electron 45.4.1 (round-3 fact check)

- **Argon2 is not available in Electron's Node.** Electron builds Node against BoringSSL (`process.versions.openssl` is `0.0.0`). Node only compiles its Argon2 job for OpenSSL 3.2 or later, so `crypto.argon2Sync` exists but throws `ERR_CRYPTO_ARGON2_NOT_SUPPORTED`. This was confirmed on darwin-arm64, both in the utility process and with `ELECTRON_RUN_AS_NODE`. The options are `hash-wasm` (pure WASM, MIT, nothing to rebuild) or `@node-rs/argon2` (N-API prebuilds, including win32-arm64 and linux-arm64). Avoid the `argon2` npm package: it has no win32-arm64 or darwin-x64 prebuilds.
- **`better-sqlite3-multiple-ciphers` 13.2.0 loads in Electron 45 without a rebuild.** The bundled N-API prebuild loaded inside `utilityProcess` with no electron-rebuild step. A `cipher=sqlcipher, legacy=4` database read back correctly with its key and failed with SQLITE_NOTADB without it. The win32-arm64 and linux-arm64 prebuilds were only format-checked, not run.
- **Packaging requirements for that module:**
  - Exclude it from `@electron/rebuild`. Otherwise it is compiled from source, and the `build/Release` copy overrides the prebuild.
  - `asarUnpack` the `.node` files.
  - Drop the other-platform prebuilds from each target's package.
- **Linux glibc requirement:** the module's Linux prebuilds need `GLIBC_2.34` and `GLIBCXX_3.4.29`. Electron's own floor still has to be measured, so the product's Linux minimum is not yet set.
