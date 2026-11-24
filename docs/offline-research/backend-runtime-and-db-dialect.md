# Backend runtime and database dialect: running `worker/` as a local desktop process

Research note, 2026-11-24. This is a code investigation. Every claim cites `path:line` (paths are relative to the repo root) or names the census command that produced it. Facts about engines (SQLCipher, PGlite, embedded Postgres) are **not** verified here; §7 lists them for the engine-research agent.

**Summary**
1. The Hono handlers are already portable TypeScript. All 215 RPC handlers (116 of them mutations) import and load under plain Bun 1.3.10 outside workerd, and 71 test scripts already call handlers directly from Bun with a hand-built session object. There are no `node:` imports.
2. The Cloudflare coupling is thin and lives at the edges: R2 (4 kept call sites), one Durable Object (realtime hints), rate-limit bindings, one hourly cron, `waitUntil`, Sentry and Better Auth. None of it is inside the domain handlers.
3. The database coupling is the real cost. The schema is Postgres-typed (79 `numeric`, 45 `jsonb`). Transactions are `SERIALIZABLE` with retry on SQLSTATE 40001, use advisory locks and `FOR UPDATE`, and rely on a plpgsql trigger feed and a GiST `EXCLUDE` constraint. Raw SQL clusters in 6 files.
4. Recommendation: keep the handlers in a local Bun or Node process (no rewrite), keep `organization_id` as a constant per business file, and choose between **SQLite/SQLCipher** (single-file encryption, roughly 4 to 7 engineer-weeks of porting) and **PGlite** (roughly 1 to 2 weeks of porting, but the encryption and durability story is unproven). A bundled native Postgres is the cheapest code change and the most expensive to ship.
5. A blocking trap for SQLite: Drizzle 0.44.7's `bun-sqlite` and `better-sqlite3` drivers run transactions **synchronously**. All 122 mutation call sites use `async (tx) => …`, so their awaited work would run after COMMIT. An async-capable transaction wrapper is a prerequisite.

---

## 1. What a handler actually needs (the runtime contract)

- **Handler context.** `RpcCtx = { db, env, auth, headers, session: OrgSession, pool?, args }` (`worker/src/routes/types.ts:7-19`). `OrgSession = { userId, user{id,email,name}, organizationId, role, sessionId? }` (`worker/src/session.ts:18-24`).
- **Session resolution.** Better Auth `getSession` runs first. Then raw SQL reads `"member"` to get the role (`worker/src/session.ts:48-52`). Writes require an editor role (`worker/src/session.ts:162-170`). Dispatch picks write or read gating with `MUTATION_NAMES` (`worker/src/index.ts:513-515`), validates with zod, and calls `handler({ db, env, auth, headers, session, args, pool })` (`worker/src/index.ts:580-581`).
- **Idempotency.** Every mutation goes through `runOrgMutation`, `runOrgRawMutation` or `runUserMutation` (`worker/src/lib/mutation-executor.ts:218,274,406`). There are 122 call sites in 33 files (census). Inside one interactive transaction the executor:
  - claims a receipt row with `INSERT … ON CONFLICT DO NOTHING RETURNING` (`worker/src/lib/sync.ts:218-246`);
  - runs the domain writes;
  - completes the receipt.

  The receipt logic is dialect-neutral Drizzle, so it can be kept as is.
- **Proof that it already runs off-Worker.** Importing `worker/src/routes/registry.ts` (`rpcHandlers` at :62, `MUTATION_NAMES` at :123) under Bun 1.3.10 reports 215 handlers and 116 mutations. Test scripts build `{ db, session, args, pool, env: { DATABASE_URL } }` by hand and call handlers directly (`worker/scripts/activity-instrumentation-test.ts:12-28`).
- **Portable code.** The source has no `node:` imports and no `Buffer`/`process.env` use (census). `crypto.subtle`, `fetch` and `Request`/`Response` are Web-standard APIs.

**Implication:** for a single local user, the local process can hard-wire `session = { userId: "local", organizationId: <business-file id>, role: "owner" }`. That deletes Better Auth with no handler changes. `organizationId`/`organization_id` appears 1,878 times across 64 files (census), so stripping org scoping would touch most of the codebase. Keeping one constant org id per file touches none of it.

## 2. Cloudflare and runtime coupling

| Coupling | Where | Local replacement | Size |
|---|---|---|---|
| Worker entry, `export default Sentry.withSentry(...)` | `worker/src/index.ts:680-738` | `Bun.serve({ fetch: req => app.fetch(req, env, ctxShim) })` | small |
| `c.executionCtx.waitUntil` | `worker/src/index.ts:164,179`; `worker/src/routes/share.ts:154`; cron at `worker/src/index.ts:683-719` | Hono **throws** when no ExecutionContext is passed (`worker/node_modules/hono/dist/context.js:102`), so pass a shim `{ waitUntil(p){ p.catch(log) } }` | trivial |
| R2 `FILES` | kept: avatar put/get `worker/src/index.ts:639,658`, deletes `worker/src/lib/r2-cleanup.ts:100,197`. Dropped surfaces: `worker/src/routes/bro.ts:193,229`, `worker/src/routes/booking.ts:824`, `worker/src/lib/neon-usage-monitor.ts:134` | A local encrypted blob store exposing `put/get/delete` plus custom metadata, inside the business file or beside it | small |
| Durable Object `SyncHub` (WebSocket "changes available" hints) | `worker/src/durable/SyncHub.ts:1,26`; binding at `worker/wrangler.jsonc:110`; routes at `worker/src/routes/realtime.ts:140,213`; client at `src/components/LiveSyncProvider.tsx:231` | In-process event emitter fed by the mutation executor; push to the UI over IPC or SSE. Needed so that writes made over MCP refresh the UI | medium |
| Rate limiters `RL_AUTH`, `RL_RPC`, `RL_EXTERNAL` (unsafe bindings) | `worker/wrangler.jsonc:124-128`; `worker/src/index.ts:238-312` (already soft-fail when absent, :246) | delete | trivial |
| Hourly cron `0 * * * *` | `worker/wrangler.jsonc:27`; `scheduled()` at `worker/src/index.ts:682`, which runs report e-mails (Resend), sync pruning, R2 reconciliation and the Neon usage monitor | `setInterval` in the process; drop e-mail and Neon jobs | small |
| Turnstile | `worker/src/lib/turnstile.ts:6,26`; used only by the public lead route `worker/src/index.ts:389` | delete | trivial |
| Neon capacity circuit and Sentry | `worker/src/index.ts:143-155,205-236`; `worker/src/lib/database-capacity.ts` | delete | trivial |
| Static assets (SPA fallback) | `worker/wrangler.jsonc:96` | Desktop shell or `hono/bun` `serveStatic`. The SPA already calls a same-origin `/api` | small |
| Outbound `fetch` (online-only) | GEMI and Places `worker/src/routes/external.ts` (5), myDATA `worker/src/lib/mydata.ts` (3), e-mail `worker/src/lib/email.ts`, plus the Anthropic and Polar SDKs | delete (product decision on myDATA) | deletion |
| Env vars and secrets | `Env` has 3 bindings and about 50 vars (`worker/src/types.ts:10-115`). Committed production values are in `worker/wrangler.jsonc` `vars` | A local config object. Almost every var belongs to an online feature | trivial |

## 3. Database coupling

### 3.1 Drivers and transactions
- **Reads.** The Neon HTTP driver auto-commits every statement (`worker/src/db/client.ts:14-20`). Two call forms are used: tagged `sql\`…\`` and function-call `sql(text, params)` (`worker/src/routes/reports.ts:418-419`).
- **Transactions.** They go over a per-request Neon WebSocket `Pool` with node-postgres semantics: `withTxDb` wraps `drizzle(neon-serverless).transaction` (`worker/src/db/client.ts:25-44`), and `createPool` is called 133 times in 41 files (census). Raw `pool.connect()` plus `BEGIN`/`COMMIT` appear in 4 files (`worker/src/lib/mutation-executor.ts:173-199`, `worker/src/lib/deleteGuard.ts:657-663`, `worker/src/lib/activityReverse.ts`, `worker/src/lib/orgContext.ts`).
- **Isolation.** 108 mutation policies are `serializable` and 17 are `read-committed` (census of `isolation:` literals). Serializable attempts are retried on SQLSTATE `40001`/`40P01` (`worker/src/lib/mutation-races.ts:114-117`).
- **Locks.**
  - `pg_advisory_xact_lock(hashtextextended(...))`: `worker/src/lib/mutation-races.ts:36`, `worker/src/lib/external-effect.ts:112`.
  - `FOR UPDATE` in kept code: `worker/src/lib/deleteGuard.ts:432`, `worker/src/routes/userOrg.ts:213`.
- **Feed context.** `set_config('korvin.actor_user_id' …)` is read by a trigger (`worker/src/lib/mutation-executor.ts:201-211`).
- **Query builder.** Drizzle builder calls are dialect-neutral: 330 `select`, 96 `insert`, 176 `update`, 134 `.returning(` (census). There are **no** relational `db.query.*` calls and no `db.batch` (census).

### 3.2 Census of Postgres-specific constructs
Method: a Python regex pass over `worker/src/**/*.ts`, excluding tests, `geo-data.ts` and `schema.ts`: 141 files, 39,489 lines. "Kept" excludes the surfaces a local-only product deletes: admin, billing, credits, B.R.O., realtime, auth/session, external, myDATA, e-mail, booking, share and `index.ts`.

| Construct | Total (files) | Kept code only | Hotspots |
|---|---|---|---|
| `sql\`` templates | 105 (19) | 26 (9) | admin 39, credits 13, billing 10; kept: deleteGuard 7, external-intents 7 |
| raw `.query("…")` strings | 80 (11) | 61 (5) | activityReverse 27, orgContext 18, deleteGuard 7, mutation-executor 7 |
| `$n` placeholders | 253 | 248 (6) | activityReverse 130, deleteGuard 79 |
| `sql.raw(` dynamic identifiers | 8 | 8 (1) | `worker/src/lib/deleteGuard.ts:366-489` |
| `tx.execute(` | 28 (7) | 13 (6) | Drizzle-sqlite has no `execute`; it uses `run`/`all` |
| `::type` casts | 41 | 16 (4) | activityReverse 6, reports 6 |
| `ON CONFLICT` (raw) / `onConflictDoNothing` / `onConflictDoUpdate` | 16 / 8 / 2 | 6 / 8 / 1 | invoice numbering upsert `worker/src/routes/invoices.ts:565-569` |
| `RETURNING` (builder plus raw) | 144 (39) | most | |
| `FOR UPDATE`, advisory locks, `serializable` | 9 / 5 / 123 | 2 / 2 / 108 policies | |
| jsonb operators `->>` / `jsonb_*` / `::jsonb` | 5 / 10 | reports 3, activityReverse, mutation-executor | |
| `GREATEST`/`LEAST` | 18 | 8 (activityReverse) | |
| `to_char`, `to_timestamp`, `extract`, `NULLS LAST`, `= ANY($n)` | 4 / 1 / 1 / 4 / 4 | all in reports | |
| `ILIKE` | 4 | 0 (admin only) | |
| SQL `now()` | 1 | 0 | Timestamps are epoch-ms `bigint` written from `Date.now()` (228 sites) |
| `date_trunc`, `interval`, `AT TIME ZONE`, `generate_series`, window functions, `DISTINCT ON`, `string_agg`/`json_agg`, arrays | **0** in code | | |
| SQLSTATE string matching | `40001`/`40P01` (`worker/src/lib/mutation-races.ts:114`), `23P01` (`worker/src/routes/serviceAppointments.ts:40`, `worker/src/routes/booking.ts:592`), `23505` (`worker/src/routes/registerClosures.ts:70`) | | |

**Schema** (`worker/src/db/schema.ts`, 2,609 lines, 85 `pgTable`, census):

| Column types | Indexes | Not used |
|---|---|---|
| `text` 684, `numeric` 79 (all `{mode:"number"}`, e.g. `precision 14, scale 2` at :201), `doublePrecision` 42, `bigint` 45 (43 in `mode:"number"`), `jsonb` 45, `boolean` 44, `integer` 23, `timestamp withTimezone` 2 (:1959-1960), `bigserial` 1 | 72 unique, 128 plain, 7 partial (`.where(sql\`deleted_at is null\`)`, e.g. :638) | `pgEnum`, arrays, `uuid`, generated columns, `check()` |

### 3.3 Representative raw SQL (three examples)
1. **Lock ordering** (`worker/src/lib/mutation-races.ts:36`):
   ```
   select pg_advisory_xact_lock(hashtextextended(${`${lock.table}:${lock.publicId}`}, 0))
   ```
2. **Generic reversal SQL** (`worker/src/lib/activityReverse.ts:280,395,402,641`): dynamic-table `"${col}" = $n::jsonb`, `INSERT … ON CONFLICT DO NOTHING`, and `GREATEST(0, COALESCE("total_purchases",0) + $1)`.
3. **Delete-guard blocker scan** (`worker/src/lib/deleteGuard.ts:428-433`):
   ```
   SELECT public_id FROM ${sql.raw(`"${blocker.table}"`)} WHERE … ORDER BY public_id FOR UPDATE
   ```

### 3.4 `worker/src/routes/reports.ts` SOURCE_REGISTRY
The registry (`worker/src/routes/reports.ts:74`) builds one SQL string, binds only values (`worker/src/routes/reports.ts:411-419`), and sends it through the Neon function form. Postgres-only pieces:
- **Invoice metrics** read JSON with `(totals->>'grossAmount')` (`worker/src/routes/reports.ts:131-133`).
- **Epoch-ms bucketing** uses `to_char(to_timestamp(col/1000.0),'YYYY-MM')` and `extract(quarter …)::int` (`worker/src/routes/reports.ts:232-238`).
- **Text dates** already use portable `substr` (`worker/src/routes/reports.ts:243-247`), apart from one `::numeric` cast.
- **Aggregation and ordering** use `SUM((expr)::numeric)` and `NULLS LAST` (`worker/src/routes/reports.ts:403-408`).
- **FK label lookup** uses `= ANY($2)` (`worker/src/routes/reports.ts:293,300`).

A SQLite port is contained: about 10 expressions in one file (`strftime`, `CAST`, `json_extract` or `->>`, `IN (…)`). The injection boundary stays as it is.

### 3.5 Integrity that lives *in* Postgres (not in TypeScript)
- **Realtime change feed.** `korvin_capture_sync_change()` (plpgsql) is installed on every org- or user-scoped table by a dynamic `information_schema` loop. It uses `to_jsonb(NEW)`, `txid_current()` and `current_setting(...)`, and coverage is asserted through `pg_trigger` (`worker/drizzle/0034_famous_purple_man.sql:147-236,238-278,280-330`). Feed table: `bigserial` cursor (`worker/drizzle/0034_famous_purple_man.sql:1-14`).
- **Appointment double-booking guard.** `btree_gist` plus `EXCLUDE USING gist (… tstzrange(start,end,'[)') WITH &&)` (`worker/drizzle/0034_famous_purple_man.sql:104-115`). Handlers translate `23P01` into a user error (`worker/src/routes/serviceAppointments.ts:40`).
- **Data backfills** in migrations use `AT TIME ZONE`, `pg_timezone_names`, `make_interval` and regex `~` (`worker/drizzle/0034_famous_purple_man.sql:36-90`), plus `gen_random_uuid()` (`worker/drizzle/0005_strange_rawhide_kid.sql:25`).

## 4. Migration chain and Better Auth
- **Drizzle migrations.** 41 files (`0000`–`0040`), 2,623 lines, 88 `CREATE TABLE`, 76 `CREATE UNIQUE INDEX`, 5 partial-index `WHERE`, 1 trigger function file, 1 extension (census over `worker/drizzle/*.sql`). A new local database does not need to replay history: hosted data arrives through the accepted export/import path. Either engine can start from a squashed baseline generated from the kept schema.
- **Better Auth tables are outside Drizzle.** They are created by `better-auth migrate` (`worker/package.json:18`; `worker/drizzle.config.ts:3-5`), with `database: pool` (`worker/src/auth.ts:168`). The plugins are twoFactor, passkey, organization (organization/member/invitation), admin (conditional), emailOTP and captcha (`worker/src/auth.ts:234-317`).
- **Issuer details live in `organization.metadata`.** Company name, AFM, GEMI, DOY and address are kept in the Better Auth `organization` row's metadata JSON (`worker/src/lib/orgContext.ts:53-76`), not in a business table. The local schema must move these into a business table such as `settings`. The org export already exists: `exportOrganizationData` over `ORG_SCOPED_TABLES` (`worker/src/lib/orgContext.ts:182,285`).
- **Staff assignments are by personnel id, not login.** `technicianUserId` and `assignedTechnicianUserId` exist only in the schema (`worker/src/db/schema.ts:1877,1963`) and no route reads them. Appointments assign by `personnel_public_id`, which is consistent with accepted decision 4.
- **Online-only tables that are candidates to drop** (product call, not verified exhaustively): org_subscriptions, credit_*, polar_events, enterprise_leads, admin_audit, agent_* (4), platform_* (3), webhook_events, processed_emails, share_links, reset_attempts, sync_changes. myDATA tables hold legal marks and are probably kept read-only.

## 5. Options

Common work in all three options, estimated at **about 2 to 3 engineer-weeks**:
- local entry point and ExecutionContext shim;
- constant local session; delete Better Auth, `userOrg` and admin;
- move issuer fields to a business table;
- local encrypted blob store;
- in-process timer;
- replace SyncHub with an in-process change emitter;
- delete the online modules.

| | (1) SQLite dialect (SQLCipher class) | (2) PGlite, keeping the pg dialect | (3) Bundled native Postgres |
|---|---|---|---|
| **Schema** | Rewrite 2,609 lines and about 65 kept tables to `sqlite-core`: `numeric`→REAL or integer cents, `jsonb`→`text({mode:"json"})`, `boolean`→integer, `bigserial`→INTEGER PK. Partial unique indexes carry over. New baseline via drizzle-kit sqlite | Unchanged | Unchanged |
| **Driver / `Db` type** | Swap `Db` from neon-http to a SQLite driver; fix type errors in about 50 files; rewrite 13 `tx.execute` | `drizzle-orm/pglite` ships in the installed drizzle 0.44.7 (`worker/node_modules/drizzle-orm/pglite/session.js:114-127`). Shim `getSql` (tagged plus `(text, params)`, rows unwrap) and the node-pg `Pool` (`query`/`connect`/`release`) | `drizzle-orm/node-postgres` (also shipped); the Neon `Pool` is node-pg-shaped |
| **Transactions** | **Blocker:** Drizzle's `bun-sqlite` and `better-sqlite3` `transaction()` is synchronous (`worker/node_modules/drizzle-orm/bun-sqlite/session.js:31-38`, `worker/node_modules/drizzle-orm/better-sqlite3/session.js:37-40`). Needs an own `withTxDb` (`BEGIN IMMEDIATE` plus a process-wide async mutex) or an async driver | PGlite is one connection: concurrent requests and MCP need an app-level mutex around transactions, and the 4 raw `BEGIN` paths must route through it | Native; no change |
| **Locks / isolation** | A single writer makes advisory locks, `FOR UPDATE` and serializable retry unnecessary. Remove them; sqlite-core select has no `.for()` (`worker/node_modules/drizzle-orm/sqlite-core/query-builders/select.js`, 0 matches) | Expected to work as is (to confirm) | As is |
| **Raw SQL** | Port 61 query strings, 248 `$n` placeholders, 26 templates and 16 casts, concentrated in activityReverse, deleteGuard, mutation-executor, orgContext, reports and external-intents. Map SQLSTATE checks to SQLite constraint errors | None, if the extensions load | None |
| **DB-side integrity** | Re-implement the appointment-overlap `EXCLUDE` as an in-transaction check. Drop the plpgsql feed (the app-level emitter replaces it) | Needs `btree_gist`, plpgsql and `pg_timezone_names` inside PGlite (to confirm), or drop them as in (1) | As is |
| **Tests** | 71 scripts, of which 45 hold 392 raw SQL sites (census of `worker/scripts`), must be ported or re-pointed | Re-point to a PGlite instance with the same shims | Re-point the connection string |
| **Encryption at rest** | Native page-level encryption in SQLCipher-class builds, single file (to confirm per runtime) | **None built in** (to confirm): needs an encrypted FS layer or an encrypted snapshot | **None in community Postgres** (to confirm): needs OS or volume encryption |
| **Port effort (beyond common)** | about 4 to 7 engineer-weeks | about 1 to 2 weeks, plus an unknown amount for encryption and durability | about 1 week of code, plus several weeks of packaging (3 OSes, initdb, process lifecycle, major-version upgrades) |
| **Main risk** | Behaviour drift: float money aggregates, lock-semantics change, test-port volume | WASM maturity, performance and crash durability; encryption design; single-file portability | Installer size, ports and firewall/AV on Windows; "one business file" becomes a cluster directory |

## 6. Local Bun/Node process vs rewrite
Keeping the TypeScript handlers in a local Bun or Node process is viable, and it is the cheapest path. The evidence:
- the registry loads under Bun (§1);
- Hono runs on Bun and Node;
- the handlers depend only on `RpcCtx`;
- the remaining Workers-only code is listed in §2 and is about 15 edit sites.

A rewrite into Rust (to run inside a Tauri core) would re-implement about 39k lines of handlers, validation and idempotency logic. Nothing in the code requires that. The open questions are about packaging, not code:
- Can Bun (or Node) ship as a sidecar on all three OSes?
- Can the chosen SQLite build carry SQLCipher-class encryption under that runtime? (§7)

The local service should own the database key and the transaction mutex. Desktop IPC, the later localhost browser view and MCP should all call it, which matches `docs/offline-desktop-plan.md:23`.

## 7. Needs external confirmation (engine-research agent)
1. **SQLite runtime binding.** Which SQLCipher-class binding works under the chosen runtime: Bun `bun:sqlite` with a custom library, or a Node addon? Does it offer an async-safe transaction story, and is the bundled SQLite at least 3.38 (`->>`) and at least 3.35 (`RETURNING`)?
2. **PGlite feature support.** plpgsql, the `btree_gist` extension, `pg_timezone_names`, advisory locks, `SERIALIZABLE`, and concurrency semantics (does `transaction()` hold an exclusive lock across awaits?).
3. **PGlite on disk.** Encryption-at-rest options, crash durability of the NodeFS data directory, and whether it can be one portable "business file".
4. **Bundled Postgres footprint.** Per-OS binary size and licensing for embedded Postgres distributions; the absence of TDE in community Postgres.
5. **Sidecar viability.** Bun single-file executables (and Node SEA) as Tauri or Electron sidecars, including code signing and notarization.
6. **Drizzle async SQLite.** Whether any Drizzle SQLite driver (for example libsql) gives async interactive transactions compatible with an encrypted build.

## 8. Doc drift noticed
`CLAUDE.md` says "Realtime: none". The code ships a realtime path: a WebSocket hub, a durable change feed and client `LiveSyncProvider` (`worker/src/routes/realtime.ts:140,213`; `worker/drizzle/0034_famous_purple_man.sql`; `src/components/LiveSyncProvider.tsx:231`). Plans should treat the feed as present.
