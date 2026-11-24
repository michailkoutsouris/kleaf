# Encrypted SQLite (SQLite3 Multiple Ciphers) replaces Postgres

Each business file is a folder, shown to the person as one item, holding a SQLite database encrypted by SQLite3 Multiple Ciphers, through `better-sqlite3-multiple-ciphers`, in the SQLCipher v4 format. The aim is that people can open their own data with standard SQLCipher tools, using an exported key; that interoperability still has to be verified. A random 256-bit data key encrypts it. The key is wrapped separately by the passphrase (Argon2id), the recovery key and an optional device slot. We accepted a 4–7 engineer-week port of the Postgres schema and SQL because PGlite has no encryption at rest and allows only a single connection, and a bundled native Postgres is heavy to ship and unencrypted. SQLite runs one writer at a time, so serializable retries, advisory locks and `FOR UPDATE` go away, replaced by a custom async transaction wrapper. That wrapper is needed because Drizzle's SQLite transactions are synchronous. Money is stored as REAL through one column type that rounds on save, which matches today's float arithmetic in the handlers.

## Considered options

- **PGlite (Postgres in WASM):** a 1–2 week port that keeps the pg dialect, but has no encryption at rest.
- **Bundled native Postgres:** no at-rest encryption (no TDE), heavy installers, and a multi-process server cluster to manage.
- **Integer cents or TEXT decimals for money:** rejected. Cents touch every raw SQL path, and TEXT gains no exactness in SQLite.

Evidence: [database dialect](../offline-research/backend-runtime-and-db-dialect.md), [encrypted database](../offline-research/encrypted-local-database.md).
