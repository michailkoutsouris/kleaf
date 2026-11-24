# Open a business file in standard SQLCipher tools

Your records live in an ordinary SQLCipher 4 database inside the business
file, so you can read them without LM Korvin. You need the database key,
which LM Korvin shows only after you type your passphrase again.

## Before you start

Anyone who has the database key can read the business file, and any copy of
it, without the passphrase. Changing the passphrase or issuing a new recovery
key does not change the database key: they only rewrap it. Keep the key as
safe as the business file itself.

## 1. Reveal the database key

1. In LM Korvin, open **Settings**, then **Business file security**.
2. Choose **Reveal database key** and type your passphrase. A recovery key or
   a device unlock (Touch ID, Windows Hello) is not accepted here.
3. LM Korvin shows the key as `x'…'`, with 64 hexadecimal digits between the
   quotes, and the exact line to run in SQLCipher. Closing the dialog forgets it.
   LM Korvin never writes it to disk or to its logs.

## 2. Make a copy of the database

1. **Lock** LM Korvin (File > Lock) or quit it. Until then, recent changes can
   still be in `business.db-wal` instead of `business.db`.
2. A business file is a folder, `<name>.korvin`. On macOS, right-click it and
   choose **Show Package Contents** if it opens as one item.
3. Copy `business.db` somewhere else and work on the copy. Writing to the
   original with another tool can leave it in a state LM Korvin refuses to
   open. `key-envelope.json` is not needed.

## 3. Open the copy with the SQLCipher command-line tool

```sh
sqlcipher business-copy.db
```

Run the key line first, before any other statement:

```sql
PRAGMA key = "x'<the 64 hexadecimal digits>'";
PRAGMA cipher_compatibility = 4;
.tables
SELECT full_name FROM customers;
```

`PRAGMA cipher_compatibility = 4` selects the SQLCipher 4 settings, which are
already the default in SQLCipher 4.x. The key is a raw key: SQLCipher uses it
as it is, with no passphrase derivation. With a wrong key, the first query
fails with `file is not a database`.

## Settings for other SQLCipher tools

Tools with a settings form instead of a command line need:

| Setting | Value |
| --- | --- |
| Format | SQLCipher 4 defaults (`cipher_compatibility = 4`) |
| Key type | Raw key: the 64 hexadecimal digits from `x'…'` |
| Page size | 4096 |
| HMAC algorithm | HMAC-SHA512 |
| KDF algorithm | PBKDF2-HMAC-SHA512 (not used with a raw key) |
| KDF iterations | 256000 (not used with a raw key) |

## How this was checked

The SQLCipher 4.6.1 community command-line tool opened a business file made by
LM Korvin with the revealed key and the steps above. The test
`worker/tests/local/business-file-keys.test.ts` repeats that check whenever a
`sqlcipher` tool is available: set `SQLCIPHER` to its path (or put it on
`PATH`) and run `bun run test:local` in `worker/`. Without one, the check is
skipped. Graphical tools such as DB Browser for SQLite have not been checked
yet.
