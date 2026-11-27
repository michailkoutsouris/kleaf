# Offline desktop ERP planning draft

The target is an open-source ERP for macOS, Windows and Linux. Installation, first launch, ongoing use, backup and restore must work with networking disabled. The desktop installer is the distribution unit. The first release includes desktop access and opt-in read-only MCP. A localhost browser view is planned after that release. The application has no accounts, team features, subscriptions, embedded AI or online services. A separately chosen agent can use a local MCP connection. This document describes a proposed migration. AGENTS.md still describes the running product.

## First use and business records

Open the app, establish local encryption, then land in the ERP. Skip business setup entirely to start entering inventory, customers or appointments. Prompt for missing issuer details when a person chooses a document that needs them. Allow saving a draft and returning after setup. Snapshot issuer details on finalization so a later address change preserves previous documents. Make the distinction between a locally issued document, a recorded payment and confirmation from an authority explicit. The app issues only non-fiscal documents. Greek tax documents are issued elsewhere and recorded here (see round 2 decision 5).

## What changes in this repository

| Current surface | Proposed desktop treatment |
| --- | --- |
| React/Vite, shared tables and dialogs, translations, TanStack Query, src/lib/rpc-api.ts | Reuse the screens and typed operations. Route calls through a local command boundary. Keep business data in memory in the UI and clear it on lock. |
| Better Auth, userOrg, enterprise, admin console, Polar, invitations and organization routing | Remove account creation, roles, switching, license checks and team workflows. Move issuer details to the optional business profile. Retain personnel, shifts and repair assignments as business records independent of login identities. |
| worker/src/db/schema.ts, Worker routes, Neon transactions | Map retained tables and operations into versioned local migrations. Keep string public IDs, monetary precision, numbering, uniqueness, foreign keys and mutation receipts. Replace Postgres-specific locks and constraints with tested local transactions. |
| SyncHub, sync_changes, scoped browser persistence | Own open data in one local process. Invalidate active views after commit and refetch on reconnect. Keep conditional writes for concurrent windows and authorized clients. |
| R2, media and backup helpers | Prototype attachment blobs in the encrypted database first. Measure large-file import, backup size and restore time before considering a separate encrypted file store. |
| bro, external, mydata, billing, share, email, booking links, realtime feeds and scheduled provider jobs | Drop hosted endpoints, AI, external lookup, delivery and submission. Keep manual entry, on-device reports, private appointments, local document generation and explicit exports. Audit every route against docs/external-effects-registry.md. |
| Sentry, remote assets, hosted site and deployment | Bundle fonts, icons and reference data with redistribution rights. Remove telemetry, CDN fallbacks, automatic network checks and service credentials from the shipped product. |

## Candidate architecture to prove

Package the existing UI with Electron. Run the existing TypeScript handlers in Electron's Node utility process, and serve the UI over `app://` with `/api` forwarded to that process, so no TCP port opens. Store data in SQLite through SQLite3 Multiple Ciphers (`better-sqlite3-multiple-ciphers`) in the SQLCipher v4 format. Spike that stack on all three operating systems against the first-milestone acceptance. Measure installer size, printing, accessibility and native-module loading on x64 and arm64. Keep the application's domain operations behind one local service. Desktop IPC, the optional browser view and MCP all use its validation, transactions and lock state. Only this service holds database keys.

For the encryption spike, use a random data key wrapped by a locally derived unlock key. Support a local passphrase, offer a printable recovery key, and make device unlock optional after setup. A backup must restore on a clean second computer with user-held credentials. Cover attachment content and names, indexes, journals, temporary files, exports in progress, thumbnails, logs, browser storage and crash reports. Disable disk-backed temporary stores and verify the packaged database configuration. Locking closes access across every surface and purges in-memory views. Document the protection boundary for an unlocked machine, OS swap, printing and plaintext files the user explicitly exports. [SQLCipher design](https://www.zetetic.net/sqlcipher/design/)

After the first release, launch it explicitly from the unlocked desktop app. Bind to loopback only, validate Host and Origin, use a short-lived single-use pairing handoff and protect state-changing requests against CSRF. Disable persistent business caches and service-worker caching. Expire browser access on lock or quit. Gate release on browser disk-artifact tests.

Ship an optional local MCP executable using stdio. The client starts the executable, which requests a revocable grant from the unlocked desktop app over OS-user-restricted IPC. Show the requested operations locally. Start with bounded catalog search and stock summaries. Keep financial and customer data outside the default grant. Exclude raw SQL, arbitrary filesystem access and unrestricted exports. Lock or revocation terminates access immediately. An external agent controls what it does with returned data, including possible remote transmission. Explain that at grant time and document a fully offline client setup. Test operation without an AI model using a deterministic MCP client. [MCP transport specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) (current revision 2026-07-28; support 2025-era clients too)

## Delivery sequence and evidence

1. Inventory routes, tables, remote resources and licenses. Mark each workflow retain, adapt or retire. Map every legacy export field and attachment to a destination or a documented exclusion before removing identifiers or historical fields. Keep planning and prototypes isolated from hosted production.
2. Prove one vertical slice on all three OSes. Install offline, create and edit a customer, attach a file, lock, reopen, back up and restore on another machine. Test wrong credentials, interrupted writes, unsupported backup versions and cleartext markers across app-owned files.
3. Port workflows in dependency order. Start with contacts, catalog and locations, then inventory and procurement, then sales documents and payments, then appointments, repairs, rentals and reporting. Require parity fixtures for each retained workflow. In particular, receiving changes stock once, purchase order edits do not, appointment conversion is explicit, and repair completion and invoicing retain distinct effects.
4. Ship the read-only MCP connector. Exercise concurrent desktop edits, stale drafts, retries, lock during a read and revocation. Repeat these tests when adding the browser view after the first release. Verify no lost writes or duplicate stock movements.
5. Qualify desktop releases with outbound traffic monitored and blocked, including first run, printing, restore and upgrade. Test signed offline installers and manual updates against an existing encrypted database. Check crash recovery and failed upgrades on copies of representative data.
6. Prepare public source in a new repository with fresh history, licensed AGPL-3.0-or-later with DCO sign-off (round 2 decisions 10, 12 and 15). Audit history for secrets and customer records, review redistribution rights for assets and datasets, publish third-party notices, and provide synthetic fixtures. Add a contributor quickstart that needs no service keys, an offline build/release guide with dependency prerequisites, a security reporting policy, checksums and platform CI. Decide source-history publication and hosted-service retirement separately before any public release.

## Research notes (2026-11-24)

These are cited fact-finding notes. They inform the open decisions but do not settle them. Each claim in them carries its source.

- [Backend runtime and database dialect](offline-research/backend-runtime-and-db-dialect.md): all 215 RPC handlers load under plain Bun, and Cloudflare coupling is limited to about 15 edge sites. The cost is the Postgres dialect: numeric/jsonb columns, serializable retries, advisory locks, a plpgsql trigger feed and a GiST exclusion constraint.
- [Module inventory and tenancy](offline-research/module-inventory-and-tenancy.md): 21 route files retain, 16 adapt, 12 retire; 44 tables retain, 8 adapt, 33 retire; about 47k lines go. The existing org export misses 17 retained tables, issuer details, attachments and History.
- [Client network, repository hygiene and MCP seed](offline-research/client-network-oss-hygiene-mcp-seed.md): the SPA calls 9 third-party hosts and persists its query cache to IndexedDB. Git history holds real-length secrets. FullCalendar Premium falls back to a non-commercial key. The B.R.O. tool registry is MCP-shaped.
- [Desktop shell](offline-research/desktop-shell.md): Electron is the only shell that reuses the TypeScript backend with a working encryption binding today. The Tauri plus Bun sidecar path is blocked.
- [Encrypted local database](offline-research/encrypted-local-database.md): SQLite3 Multiple Ciphers through better-sqlite3-multiple-ciphers. Use a wrapped random data key and VACUUM INTO backups. PGlite has no encryption at rest.
- [Local MCP and localhost UI](offline-research/local-mcp-and-localhost-ui.md): the current MCP revision is 2026-07-28, which is stateless. Use a stdio bridge to the app over a per-user socket or pipe. The app, not the agent client, approves grants.
- [Greek fiscal rules offline](offline-research/greek-fiscal-offline.md): every lawful issuing channel for invoices, receipts and delivery notes needs a connection to AADE. B2B e-invoicing has been provider- or timologio-only since 2.11.2026, with a transition until 31.1.2027. Not legal advice.
- [Open-source readiness](offline-research/open-source-readiness.md): licence options, the Lordicon redistribution ban, OFL notices, signing routes and a prioritised checklist.

## Accepted product decisions

- One encrypted business file holds the records of one business. A person can open another file. Switching files clears the previous views and revokes its MCP grants.
- Create the file with a local passphrase, offer a printable recovery key, and allow subsequent device unlock. Restoring on a second computer must work without the original device or an online service.
- ~~Before hosted retirement, provide a one-time export for each authorized hosted business and an offline desktop importer.~~ **Superseded in round 3:** the hosted service was an alpha used only by its owner. It retires immediately with no export, importer or data preservation.
- Keep staff, shifts and assignments as operational records. Remove logins, memberships, invitations, permissions and shared workspaces.
- Deliver browser mode after desktop v1. Its release depends on lock propagation and tests for plaintext browser artifacts.
- Include opt-in local MCP in v1. Limit the first grant to read-only catalog search and stock summaries for the selected business file.

### Round 2 (accepted 2026-11-24)

1. **Stack:** keep the TypeScript handlers and package with Electron. The handlers run in its Node utility process; Bun stays the dev and test runner. This replaces the Tauri spike.
2. **Database:** SQLite through SQLite3 Multiple Ciphers in the SQLCipher v4 format, one writer at a time, with a custom async transaction wrapper. PGlite and bundled Postgres are rejected.
3. **Keys:** a random data key is wrapped in a passphrase slot (Argon2id), a recovery-key slot and an optional OS-keychain slot. Device unlock is hidden on Linux without a real keyring.
4. **File shape:** the business file is a folder the app shows as one item. A backup is one file: a consistent snapshot plus the key slots and a checksum. Attachments are BLOBs inside the database.
5. **Greek documents:** the app issues only non-fiscal documents, with a bilingual "not a tax document" notice and their own series; it never shows a MARK, QR code or fiscal type code. People record fiscal documents issued elsewhere by number and MARK, labelled unverified. A file-only accountant CSV export. Imported documents that already have a MARK are frozen.
6. **No users:** keep the organization column as one constant per file and run every request as a fixed local owner. Better Auth, roles and invitations are deleted. History records the change source (Desktop, Browser, MCP: agent name). Purchase-order approval keeps its statuses without a role gate.
7. **MCP:** a stdio bridge relays to the unlocked app over a per-user socket or named pipe. Each agent grant is created in the app and stored hashed in the business file. A locked or closed app returns a clear error. Approval happens only in the app (round 3 decision 12: creating the grant is the approval). The default grant excludes cost and selling prices.
8. **Offline enforcement:** delete Sentry, Turnstile, OAuth sign-in, the customer map, Polar, the GEMI/Places lookups, the update poll and B.R.O. Remove the IndexedDB query cache and the auth snapshot. Add a deny-by-default CSP and a blocked-egress release gate.
9. **Updates and signing:** ~~no in-app update check~~ (superseded in round 4: the app updates itself from GitHub Releases, see ADR-0004). Signed installers ship at least once per Electron major. Apple Developer ID for macOS, SignPath Foundation for Windows; Linux as AppImage, deb and rpm.
10. **Licence:** AGPL-3.0-or-later with DCO sign-off, switched before the first public release.
11. **Icons:** replace Lordicon with Phosphor plus CSS motion and delete the downloader. (The live-product credit is moot: the hosted app was removed in round 3.)
12. **Repository:** publish a new public repository from a cleaned snapshot with fresh history. This repository stays private (the hosted service is gone). Rotate every credential that ever appeared in history.
13. ~~**Hosted export:** a schema-driven exporter.~~ **Superseded in round 3:** no hosted data is migrated.
14. **Retired surfaces:** the admin console, Polar billing and the enterprise form retire with the hosted service, now. After v1, the marketing site becomes a static open-source project site.
15. **Project basics:** SECURITY.md, a code of conduct, governance, a contributor guide with a no-keys quickstart, a synthetic sample business file, TRADEMARKS.md (modified builds rename), third-party notices with the OFL texts, an SBOM with attestations and signed checksums, and one AGENTS.md that CLAUDE.md and GEMINI.md point to.

### Round 3 (accepted 2026-11-24)

1. **Hosted service:** remove it at once. It was a public alpha used only by its owner, so data loss, migrations and deletion without backups are acceptable. This supersedes the export/importer decision and round 2 decision 13. Round 2 decision 5(d) (frozen imported MARK documents) no longer applies.
2. **Platforms:** macOS 13+ (Apple Silicon and Intel), Windows 10 and 11 (x64 and arm64), Linux AppImage, deb and rpm (x64 and arm64). Flathub may come after v1.
3. **Backups:** automatic, to a folder chosen at setup (external drive, NAS, or a folder the user's own cloud app syncs). Written on close, at most daily, keeping the last 14.
4. **Lock and unlock:** the app unlocks with the OS's native unlock (Touch ID or the macOS password, Windows Hello) or with the app passphrase. The idle period before locking is set in app settings. Locking the app and locking the business file are one and the same lock.
5. **Teardown done (2026-11-24):** the `lm-korvin` and `lm-korvin-console` Workers, the `lm-korvin-r2` bucket and the three LM Korvin Neon projects are deleted, along with the stale GitHub production-environment secrets. lmkorvin.com serves a bilingual holding page (`site/holding/`, `worker/wrangler.holding.jsonc`) until it becomes the open-source project site after v1.
6. **Money:** SQLite REAL columns through one shared column type that rounds on save (2 places for money, 4 for rates, 3 for quantities). Report totals are rounded after SQL sums. Handler arithmetic stays as it is.
7. **Staff timeline:** drop the FullCalendar Premium resource-timeline view, and remove the Premium packages and licence key. The in-house appointment schedule grid stays.
8. **Old bucket:** the empty, unreferenced `lm-korvin-bucket` R2 bucket is deleted as well.
9. **Offline replacements:**
   - Invoices, quotes, appointment confirmations and payment reminders get Save PDF, an email draft in the user's own mail app, and Print. Quotes gain a PDF.
   - Email digests become items in the dashboard's Needs attention card (adding expiring lots and due follow-ups), plus one OS notification when the app opens.
   - Staff closure rules block the internal appointment schedule. The public-only booking settings go; the slot, buffer, back-to-back, anchor and timezone controls move to an internal schedule-settings card.
   - The in-app bug and feature forms become a link that opens the project's public issue tracker in the user's browser.
10. **Lock default:** 15 minutes idle, plus OS sleep and screen lock, adjustable in settings. Linux locks on sleep and idle but not on screen lock for now ([Linux screen lock research](offline-research/linux-screen-lock.md)). See [native unlock research](offline-research/native-unlock.md) for how the device slot is bound per OS.
11. **Countries:** international from v1, not Greece-only. Greek specifics are just the Greek preset, never hard-wired defaults. Evidence: [internationalisation inventory](offline-research/internationalisation.md).
    - **Currency:** one per business file, chosen at setup. Reports never add currencies together.
    - **Taxes:** compound taxes. Each business file keeps named tax codes (label, rate, kind such as standard, reduced, zero, exempt or reverse-charge, printed note), and a code may apply on top of earlier ones. Codes combine into tax groups. Items carry a default group, customers can be exempt or use another group, and a line can be changed by hand. Tax is rounded per line.
    - **Tax-included prices:** set per price list. Base catalog prices follow a business default pre-filled from the country. This fixes today's bug where sales treat catalog prices as tax-included but quotes and repair orders as tax-excluded.
    - **Tax IDs:** a format check that only warns, for countries with a known format (Greek ΑΦΜ checksum, EU VAT formats). Free text elsewhere. Never blocks saving.
    - **Country presets:** Greece, EU-27, UK and "Other", in one reviewed data file with a source date per country and no country-specific code paths. Everything is editable after setup.
    - **Document validity:** each preset records, with a source, whether the country requires certified software or an online channel for tax documents. Where it does, documents carry the non-fiscal notice; elsewhere they are ordinary invoices. "Other" shows a neutral notice that the user can turn off.
    - **Document kinds:** five generic kinds (invoice, receipt, credit note, delivery note, quote/pro-forma), each with a user-set series prefix and an optional yearly reset. Customer type pre-selects invoice or receipt. Greek titles come from the Greek preset.
    - **Greek-only modules, generalised:** the vehicle client registry becomes a vehicle check-in log; the climate fee becomes a per-stay tourist tax; ESCO job titles become optional; NACE becomes an optional classification. Item type is purely the user's choice.
    - **Languages:** the v1 UI ships in Greek, English, German, French, Spanish and Italian, with translations split into one file per language. New languages are AI-drafted during development and reviewed by a native speaker before release; a language not yet reviewed is marked beta.
    - **Formats and time zone:** taken from the operating system, with an override in app settings.
    - **PDF scripts:** Latin, Greek and Cyrillic in v1. CJK and right-to-left come later.
12. **Agent writes (after v1):** a grant may allow chosen write tools, which then apply directly with no per-change approval. Creating the grant in the app is the approval. Every write is recorded in History as "MCP: agent name" and can be reversed there. v1 itself stays read-only (accepted decision 6).
13. **Decision records:** [Electron](adr/0001-electron-desktop-shell.md), [encrypted SQLite](adr/0002-encrypted-sqlite-replaces-postgres.md), [AGPL](adr/0003-agpl-licence.md).
14. **Unlock without secure hardware:** Macs without a Secure Enclave (older Intel Macs without Touch ID or T2) use the passphrase only. Linux uses the passphrase, plus an opt-in "Remember on this computer" keyring slot labelled as convenience and hidden when no real keyring exists.
15. **v1 scope:** every current business module ships in v1, including vehicles and repairs, rentals, vehicle sales and accommodation bookings, ported in the dependency order of the delivery sequence.
16. **Import:** CSV/XLSX import with column mapping and a preview, for customers, suppliers and catalog items, including opening stock. No AI. Note: the repo's `xlsx` 0.18.5 is the last npm release of SheetJS and has published advisories. Parsing user files is a trust boundary, so choose a maintained parser when this is built.
17. **Bugs the inventory found,** which the decisions above fix:
    - Inconsistent tax-included pricing between sales and quotes/repair orders.
    - Vehicle and rental invoices forced to 0% VAT.
    - The server and client item-type classifiers disagree.
    - Accountant totals add different currencies together.
    - Issue dates are taken in UTC.

### Round 4 (accepted 2026-11-25, after the packaging gate)

1. **Updates go online:**
   - The app checks the project's GitHub Releases at launch and daily, and a setting turns the check off.
   - It downloads the signed update in the background and offers "Restart to update", writing a backup before the new version opens the business file.
   - The update host is the only network destination the app contacts. Everything else stays offline: no telemetry, AI, lookups or accounts. See [ADR-0004](adr/0004-updates-from-github-releases.md).
2. **Egress gate:**
   - The blocked-egress gate allows exactly the update host.
   - On macOS, the DTrace-monitored run (with its control attempt) is accepted, because GitHub's macOS runners cannot block the app's traffic.
3. **Business file on Windows and Linux (story 18):**
   - The business file stays a folder.
   - It gets the LM Korvin icon and type name where the OS allows it (`desktop.ini` on Windows, a `.directory` file for KDE).
   - It gets an "Open in LM Korvin" action in Explorer and the Linux file managers, and the app accepts a business file's path on its command line.
   - macOS keeps its document package. Option A in `docs/packaging-spike.md` item 1.
4. **Accessibility:** the three serious axe findings from the gate (unlock contrast, focusable content inside `aria-hidden`, labels missing from accessible names) are fixed in their own ticket.

## Not yet specified

- Researching each country preset: VAT/tax tables and whether tax documents need certified software or an online channel, with sources.
- Which write tools count as low-risk for agent grants after v1, and how a grant shows them.
- The browser view's pairing and session details, after v1.
- Native-unlock prototypes: CryptoKit Secure Enclave without a provisioning profile, and Windows Hello signature determinism and prompt focus.
- Accountant export formats per country.
- Finding a native-speaker reviewer for each new language.

## First milestone acceptance

On macOS, Windows and Linux, run a packaged prototype with outbound networking blocked. Skip business setup, save a customer and attachment, and prove they survive lock and restart. Back up the file, restore on a clean second computer using the recovery key, and verify the customer ID and attachment checksum. Confirm the wrong passphrase fails and search app-owned files for plaintext test markers after a forced exit. Record results per platform to confirm the Electron and SQLite3 Multiple Ciphers stack. This milestone tests feasibility and precedes feature migration.
