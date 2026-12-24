# kleaf agent instructions

This is the one instructions file for coding agents in this repository.
`CLAUDE.md` and `GEMINI.md` only point here. Prefer small changes that reuse
what exists, preserve working behaviour and follow the patterns below.

## What this repository is

kleaf is an open-source (AGPL-3.0-or-later), fully offline desktop ERP for
small businesses: an Electron app (the desktop shell) whose React window talks
to the local service, which keeps every record in an encrypted SQLite business
file. There is no server, database service or account. The v1 spec is issue #1.

Read before you change anything:

- `GLOSSARY.md`: the domain vocabulary. Use its terms and avoid the ones it rules out.
- `docs/adr/`: decisions already made (Electron shell, encrypted SQLite, AGPL).
- `docs/offline-desktop-plan.md` and `docs/offline-research/`: the plan and its evidence.

## Rules for the offline product

- The app makes no outbound requests but its update check (ADR-0004,
  `docs/updates.md`): no telemetry, crash upload, online lookup or AI inside
  the product. The update host (the project's GitHub Releases) is the one
  destination, reached from the main process only. Do not add an online
  service, SDK, CDN asset or remote font.
- Nothing from the business records is written to disk unencrypted, apart from
  files the person explicitly exports.
- No secrets, API keys or service accounts are needed to clone, build or test.
  Never commit credentials, `.env` files or real customer records. Test and
  sample data is fabricated; fabricated tax IDs are checksum-valid.
- Every bundled asset or dataset needs a recorded source and a licence that
  allows redistribution: add its row to `docs/redistribution-review.md` and its
  licence to `REUSE.toml` in the same change (`tools/project-policies.test.ts`
  fails for a file under `public/` or `data/` with no row, and CI runs
  `reuse lint`). Do not add third-party logos or trademarks.
- After adding, removing or upgrading a dependency, regenerate the notices with
  `node tools/third-party-notices.mjs`. CI fails while `THIRD-PARTY-NOTICES.md`
  is out of date or a bundled package's licence is not on that script's
  allowed list.
- The project policies (`SECURITY.md`, `CONTRIBUTING.md`, `GOVERNANCE.md`,
  `TRADEMARKS.md`, `docs/encryption-threat-model.md`, `docs/offline-build.md`)
  describe the app as it is. Update them in the change that makes them untrue:
  a new key slot needs its section in the threat model, and a changed setup
  step goes into the quickstart, which CI follows as written
  (`tools/quickstart.sh`).
- Do not reintroduce removed systems: the local-first sync engine (IndexedDB
  mutation queue, tombstones, offline write queue, per-record sync status),
  Convex, Docker/Compose, JWT-in-storage or bearer-token browser auth, a
  `/core` page, error reporting (Sentry), a bot challenge (Turnstile), the
  web-era version poll, a persisted query cache, the realtime hub or the feedback
  forms. `tools/repo-hygiene.test.ts` keeps their packages and code out.
- Nothing reaches outside the computer except the update check: the desktop
  shell's network policy and the blocked-egress release gate enforce it. An
  outside effect is a decision recorded in `docs/external-effects-registry.md`
  first, with its ticket (there is no per-RPC audit table).

## Architecture

- **Frontend:** React 18 + Vite + TypeScript + Tailwind under `src/`; shared
  shadcn-style primitives in `src/components/ui`.
- **Handlers:** `service/src/routes/*`, one module each, run only inside the
  local service (`service/src/local/`; the `service/` folder name is historical).
  Business calls are `<module>.<function>` RPCs, each declared once in the RPC
  catalogue `src/shared/rpc-catalogue.ts` (read/write kind, change kind, agent
  area/money/getter); `service/src/routes/registry.ts` binds a handler and
  `src/shared/rpc-schemas` a zod schema to every catalogue name (both typed by
  `RpcName`, so a missing or extra one does not compile). A field's bounds,
  enum, trimming and "is required" live in that schema alone (`.trim().min(1,
  "X is required")`, `z.enum(X.values)`, `pageSize(max)` for a list's
  `limit`, `calendarDate` for a date, `dateTime` for a moment); the handler takes the parsed `args` as given and never clamps,
  re-checks or re-trims them. It fills in defaults for a field left out
  (`args.limit ?? 100`), since other handlers call it without dispatch. Only
  rules across fields or records stay in the handler, and so do the checks
  in a fields builder an import shares (`customerFields`, `importedSupplier`):
  import rows reach it without the RPC schema.
- **A form is its RPC's arguments.** The argument schemas live in
  `src/shared/rpc-schemas` (pure, so the window imports them too). A window
  form lives in its feature's `form-schemas.ts` (`src/lib/validation.ts`
  keeps only the helpers below) and picks its fields from the RPC it saves
  through: `argsOf("module.fn").pick({...}).extend({...})`, or
  `formObject(lineSchema)` for an exported line, contact or link schema
  (`saleItem`, `orderLineItem`, `repairOrderLineItem`, `supplierContact`,
  `itemSupplierLink`, `manualTemplate`, `quoteLine`). `formObject` drops each
  field's `.nullable()` (a form leaves a blank out), so a form whose dialog
  sends `null` to clear an id re-adds `.nullable()` in `extend`. A field's
  limit, enum, trimming, "is required" message and range are therefore
  written once, in the argument schema; the form adds only how the window
  reads what was typed: `required(field, msg)` for a field optional on the
  RPC but required in the dialog, `requiredDate(field, msg)` for a date
  picker left blank, `numberString` for a number typed as text, a country
  or currency name, a phone read in the record's country (the business
  country when it has none). An email's shape is not a form rule: it comes
  from `emailArg` in the argument schema. When the two disagree, the
  argument schema takes the stricter rule and its message, unless the
  service itself accepts records without it (an agent, an import, the sample
  business): then the rule stays in the form with a comment saying so (the
  17-character VIN shape, a customer for a customer's vehicle, a rental's
  return strictly after its pickup, the note for a cash drawer off by 1 or
  more, a quote line with nothing to sell or no price). A rule across fields that
  both apply is one exported refinement in `rpc-schemas`, spread into both:
  `.refine(...inOrder("startDate", "endDate", msg))` (`{ strictly: true }`
  for a strict order), `discountWithinLine`, `salesAddUp`,
  `repairLineNamed`. An id the owner picks takes `pickedId(msg)`. Every
  message in either file is a translation key (`validation.test.ts`).
  A form reads its inputs' `maxLength` from its schema
  (`maxLengths(schema)`, `maxLengths(schema.shape.items.element)` for a
  line, or a shared group's record such as `ADDRESS_MAX`,
  `TAX_IDENTITY_MAX`, `SUPPLIER_CONTACT_MAX`, `SUPPLIER_LINK_MAX`). Each
  text field's longest length is ONE value in `src/shared/field-limits.ts`
  (`CUSTOMER_MAX.fullName`, `NOTES_MAX`, `LINE_MAX`, …); the shared groups
  in `rpc-schemas/common.ts` (`notesText`, `lineText`, `addressArgs`,
  `taxIdentityArgs`, `phoneArg`, `emailArg`) wrap them. `emailArg` carries
  the email shape (`isEmailAddress` in `src/shared/mailto.ts`, which email
  drafts use too), so the service, agents and every form that picks the field
  check one rule; every handler stores a phone through `toOptionalPhone` (the
  record's country, else the business's) and every form types it in
  `PhoneInput`. A phone, an email or
  notes on any record use `CONTACT_MAX` and `NOTES_MAX`, a document line
  `LINE_MAX`; the other shared bounds live there too (`NAME_MIN`,
  `SEARCH_QUERY_LIMITS`, `LIST_MAX` for list reads' page caps,
  `PRICE_LIST_MAX.adjustment`). A list read with no `limit` returns every
  live row (page data, pickers, search and their totals count them all);
  only "most recent" lists (History, stock movements, stock counts, catalog
  templates) have a default, `RECENT_LIST_DEFAULT`, and no handler writes its
  own `?? <number>`. Text no one types (an id, a key, a code, a
  colour, a reference) takes `idArg`, `keyText` or `referenceText` from
  `rpc-schemas/common.ts`. `service/tests/field-limits.test.ts` fails on a
  `z.string().max(<number>)` in any argument schema outside `common.ts`, and
  checks the notes boxes with no form schema. A settings field with no form
  schema whose bound the service schema holds too reads one constant in
  `src/shared` (`PAYMENT_ACCOUNT_MAX`, `DOCUMENT_PREFIX_MAX`,
  `AGENT_NAME_MAX`, `SHIFT_BREAK_MINUTES`). Never a number typed on the
  input (ESLint flags `maxLength={20}`). The form saves through
  `useFormErrors().check(schema, values)`, never a hand-written "is
  required" map beside it. `refuse(map)` is left for a form with no schema
  to check: pickers left empty and nothing else (`ShiftsSection`), or a rule
  a screen outside a dialog shares (the new passphrase, `lib/passphrase.ts`).
- **Database:** the encrypted SQLite business file (ADR-0002) through Drizzle
  ORM's SQLite dialect: the tables are `service/src/local/schema.ts`, the
  migrations `service/drizzle/` (see "Local service" below).
- **Desktop shell:** Electron in `desktop/` (see "Desktop shell" below); the
  dev HTTP adapter and the MCP bridge are the other surfaces over the same
  local service.
- **Client data layer:** TanStack Query only. Reads use `useRpcQuery`
  (`src/lib/rpc-hooks.ts`); writes are awaited RPCs through the domain functions
  in each feature's `<domain>-storage.ts` (one module per domain: customers, sales,
  catalog, inventory, suppliers, purchase-orders, personnel, bookings, …; there
  is no catch-all `storage.ts`, and a domain module never re-exports another's).
- **Feature folders:** every module of the registry (`src/lib/modules.ts`) is
  one folder `src/features/<module id>/`, flat, holding everything that is
  that feature's own: its page(s) (the files `App.tsx` lazy-loads), dialogs,
  tables, cards, `*-ui.ts` vocabularies, pickers, `*-storage.ts`, document
  builders, import definitions, feature-only hooks and styles, and the tests
  of each beside it. A file goes where the records it is about live, not where
  it is used most: `customer-picker.tsx` and `price-lists-storage.ts` are
  `customers/`, `TaxGroupPicker` and the agent access card `settings/`,
  bookings `accommodation/`, catalog items `products-services/`, suppliers
  (records, picker, links) `suppliers/`, purchase orders, expenses and
  receiving `purchase-orders/` (the Suppliers & Orders page lives there and
  keeps its tabs; one module may span two folders when its records sit on two
  layers, suppliers below inventory, orders above it). Everything that belongs to
  no one feature stays shared: `src/components/ui` (primitives),
  `src/components` (the shell: `Layout`, `ServicePageShell`, the command
  palette, the user menu and its preferences, the gate in `desktop/`,
  notifications, documents, import, profile photos), `src/lib` (rpc, query
  client, formats, i18n, validation, toasts, vocabularies), `src/hooks`,
  `src/context` and `src/shared`. Imports point one way: features import
  shared code, shared code never imports a feature (only the shell,
  `App.tsx` and `Layout.tsx`, mounts them; tests may). Inside a feature,
  files import each other by `./file`; another feature's file is imported by `@/features/<id>/<file>`, never by
  `../`, and never its page. There are no index barrels: a barrel would pull
  a feature's CSS and dialogs into every chunk that needs one picker. A
  feature's page is `<Feature>Page.tsx` (`SalesPage`, `SuppliersOrdersPage`),
  a record's own page `<Record>DetailPage.tsx`; only `App.tsx` mounts them.
  ESLint enforces the direction, the `../` ban and the page ban (no
  `@/features/*/*Page` import inside `src/features`). Pages compose: a
  record's page may list another feature's records (a vehicle's
  appointments, a customer's purchase history) and own their dialogs, but
  below the pages two features never import each other both ways
  (`tools/feature-imports.test.ts`; a table opens such a dialog through a
  callback its page passes, as `CustomersTable`'s `onShowHistory`). The page file keeps the
  page's state and layout, never its dialogs or cards inline.
- **Transport:** `src/lib/rpc-client.ts` (`rpcQuery`/`rpcMutation`, typed by
  `RpcName`); `src/lib/rpc-api.ts` builds `api.<module>.<fn>` (the dotted RPC
  name) from the catalogue. `api` is the one name for it: no `rpcApi`/`rpc` aliases.
  An RPC is typed end to end by its name. Its arguments come from its zod
  schema (`rpcSchemas`, `src/shared/rpc-schemas/index.ts`): `RpcArgs<"module.fn">`
  is what the window sends (without `clientMutationId`, which `rpcMutation` adds)
  and `RpcParsedArgs<"module.fn">` what the handler gets. Its response comes
  from its handler, declared as `defineHandler("module.fn", async (ctx) => …)`
  (`service/src/routes/types.ts`), so `ctx.args` is the parsed schema and the
  return type is inferred: `RpcResult<"module.fn">` (re-exported by
  `rpc-api.ts`) is what `useRpcQuery`/`rpcQuery`/`rpcMutation` return. They take
  no type argument. A record type is the response, never a restated interface:
  `export type Customer = RpcResult<"customers.listCustomers">[number]`. When a
  field's type is wrong at the window, fix it at the source: an enum column
  gets `.$type<EnumValue<typeof X>>()` in `service/src/local/schema.ts` and a
  `z.enum(X.values)` in its schema, a JSON column its shape type. A save
  payload is `RpcArgs<"module.upsert…">` too, unless the storage function takes
  the edit's `version` in place of `expectedVersion`: the schemas pass extra
  keys through, so `Omit<RpcArgs<…>, …>` would keep only the index signature,
  and those payloads stay written out. An invoice's JSON columns take their
  shapes from `src/shared/business-documents.ts` (`PartySnapshot`,
  `DocumentLine`, `DocumentTotals`, `DocumentLabels`, `SourceDetail`,
  `DeliveryDetails`), so `InvoiceRecord` is the response like any record.
- **Translations:** `t(key, params?, language?)` from `src/lib/i18n.ts`, with one
  file per language in `src/lib/translations/` (`el`, `en`, `de`, `fr`, `es`, `it`)
  keyed by the English source text. User-facing strings always go through `t()`.
  Values go in as `{{name}}` slots: `t("{{count}} items need attention", { count })`,
  never `t(...).replace(...)` and never a sentence glued from several `t()` calls
  (or a count glued to a noun key), so each language can order its own words.
  A counted text is one key with a numeric `count`: `t("{{count}} items", { count })`.
  `t` picks the language's plural form (`Intl.PluralRules`; French reads 0 as
  singular) and writes the count in the format locale, so pass the number, never
  `formatNumber(n)` and never a `count === 1 ?` branch. Each language file files
  the singular under `"<key>|one"` (English included); never "(s)".
  A label beside its value ("Stock: 4", an aria-label naming a row's field) is
  `labelValue(t("Stock"), value)`, or `<LabelValue label={…}>{element}</LabelValue>`
  (`ui/label-value.tsx`) when either is an element: the one key
  "{{label}}: {{value}}" words the colon per language (French "{{label}} : {{value}}").
  Never glue a colon in code (ESLint flags `` `${t("X")}: …` `` and `{t("X")}:`).
  Keys are sentence case, one key per term: no case, period, question mark, colon or ellipsis
  twins ("Edit customer", not also "Edit customer"), the ellipsis is "…", enum
  codes, brand names and URLs are no keys (a vocabulary label or the literal
  instead), and the English file maps each key to itself. The core (language list
  `LANGUAGE_CODES` and `LANGUAGES`, `pickLanguage`, `interpolate`, `translate`, the `Translate`
  type) is `src/shared/i18n-core.ts`, shared by the window, the local service and
  the desktop main process (`desktop/messages.ts`, whose bundle carries only the
  keys it can show: `desktop/build.mjs`). Every language list in the code
  derives from `LANGUAGE_CODES`. **Any change that adds UI text adds its key to
  all six language files in the same change**, with a real translation and the
  English text's `{{name}}` slots unchanged. `src/lib/i18n.test.ts` fails when a
  language lacks an English key or has one English doesn't, drops or renames a
  slot, on near-duplicate or untranslatable keys, when a `t("…")` call names a key the English file lacks or its result is patched with `.replace()`, and for a key
  nothing shows (it counts `t()` arguments and the strings of label maps, lists
  and messages, not comments, types, comparisons or class names): a change that
  removes UI text removes its key from all six files. Text never sits in module
  scope as a `t()` result; a memo that holds translated or formatted text is
  `useDisplayMemo(factory, deps)` (`src/lib/formats.ts`), which adds the
  language and the format locale to its deps itself, so `deps` lists only what
  the factory reads (ESLint's exhaustive-deps checks it like `useMemo`). A new language is a new file there,
  registered in `translationTable`, and in the core's `LANGUAGE_CODES` and
  `LANGUAGES` (its own name and its native-speaker review). The language picker marks a language
  beta while its `LANGUAGES` review is `pending`. When a native speaker's
  corrections are merged, replace that entry with `reviewed`, naming the reviewer
  and the date. The chosen language is kept in one place (the `language`
  preference, written by `setLanguage`); until the person picks one (in the
  sidebar's Settings menu, kept on this computer, apart from the business
  country), the interface starts in the computer's first preferred language that
  ships, else English.
- **Formats:** every date, time, number, percentage and amount goes through
  `src/lib/formats.ts` (`formatNumber`, `formatDate`, `formatTimeAgo`,
  `weekStartsOn`, `countryName`, `formatMoney`). `formatDate` never throws: a
  missing or invalid date prints "—", so callers need no try/catch around it.
  There is one API, no per-domain wrappers: a record's date is
  `formatDate(value, RECORD_DATE)` (`RECORD_DATE_TIME` with its time; every
  date shape is a named preset there, `TIME`, `DAY_HEADING`, `DAY_MONTH`,
  `WEEKDAY_DAY`, `NUMERIC_DATE`, `CHART_DAY`/`CHART_MONTH`, and lint refuses an
  inline options object; a list's day heading is `businessDayTitle`), an
  amount `formatMoney(amount, currency)` or `useBusinessCurrency().formatAmount`
  in the business currency, and a CSV amount `csvAmount(amount, currency)` (a
  plain number in the currency's decimals, never `toFixed(2)`). The amount
  formatters take `number | null | undefined`: RPC results are already typed,
  so a value is never re-coerced with `Number()` or `String()` on its way to
  the screen (or anywhere else its type already says what it is). A length of
  time is `formatDuration(minutes)` (Intl unit words in the interface language,
  whole hours as hours), and worked hours, parts of one included, are
  `formatHours(hours)`, never a number joined to a "minutes" key. An empty value
  is "—" in a figure, `DataTablePlaceholder` in a table and `NotRecorded` in a
  detail list.
  Formats follow the computer's locale, which the desktop shell hands over as
  `kleafDesktop.systemLocale`, or the override in Settings > Formats (kept on
  this computer), never the interface language. Calendars and date pickers start
  the week on that locale's first day. Country names come from `Intl.DisplayNames`
  in the interface language. Business documents print dates and numbers in the
  business's format, whatever their language: `businessFormatLocale(country, documentFormat)`
  (`src/shared/country-presets.ts`: the "Date and number format" chosen in Settings > Business,
  one of `DOCUMENT_FORMATS`, else the country preset's locale; `Business.documentLocale`
  in the window, `readSettings(db).documentLocale` in the service). ESLint fails on a hard-coded
  locale, an `Intl` formatter or `toLocale*String` anywhere else in `src/`
  (`tools/formats-lint.test.ts`); machine dates use `toDateValue` /
  `toDateTimeValue` (and `parseDateValue` / `parseDateTimeValue` back) from
  the same file, and local Date arithmetic `startOfLocalDay`, `addLocalDays`
  and `startOfLocalWeek` (on `weekStartsOn`); "HH:mm" from minutes is
  `toHHMM` (`src/shared/schedule.ts`). A feature never writes its own
  pad/date-key/week helper.
- **Business time zone:** one IANA zone per business file, in its settings
  (`settings.getSettings` returns `timeZone`, `settings.updateTimeZone` sets
  it, Settings > Business time zone). A new business file starts with the
  computer's zone. It decides what today, this month, a reporting period and a
  business date are; times still display in the computer's zone. In the UI
  take the zone from `useBusiness().timeZone` (below) and dates from
  `businessToday(timeZone)`, `businessTodayDate(timeZone)` (a local-midnight
  `Date` for date pickers), `businessNow(timeZone)` (now on the business's
  wall clock, as a local `Date`: the scheduling surfaces' default start, now
  line, past-slot refusal and week anchor, whose times are business
  wall-clock times; `new Date()` only for real instants) and
  `businessDate(value, timeZone)` in `src/lib/formats.ts`; the metric series
  take it too. In handlers the business
  date is `session.today` and the zone `session.timeZone` (dispatch reads the
  setting once per call and fills both, by the service's clock); date math is
  `dateInTimeZone`, `startOfDayInTimeZone`, `addDays`, `addMonths` and
  `daysBetween` (whole days between two dates, never a millisecond difference
  divided by a day) from `src/shared/business-dates.ts`, which also holds the
  one `DATE_RE` / `isCalendarDate` (a bare "YYYY-MM-DD") and `DAY_MS` /
  `MINUTE_MS` for the window, the service, the scripts and the desktop shell;
  never retype them. ESLint (`bun run lint`) fails on a
  hard-coded zone or an ISO timestamp cut to its date or month in `src/` or
  `service/src/`.
- **Business currency:** a business file has one, an ISO 4217 code in its
  settings (`currency`, null until setup or the owner chooses one). Amounts on
  screen take it through `useBusinessCurrency()` (context/BusinessContext.tsx,
  built on `useBusiness().currencyCode`, never browser storage; a test sets it
  with `renderInApp(ui, { business: { currency } })`, never a hook mock), or the
  record's own currency for a document; `formatMoney(amount, null)` shows a
  plain number, never a made-up currency. A total over records that carry
  their own currency is one total per currency (`formatTotalsByCurrency`), never
  a sum across currencies: the service sends money aggregates as
  `CurrencyTotal[]` (`totalsByCurrency`, src/shared/balances.ts), a single
  record's amount with its record's currency (Needs attention facts, closures),
  and charts, meters and period comparisons plot the business currency's rows
  (`inCurrency`, `amountIn`) while their text figures list every currency.
  A register closure is checked against the day's payments in its own currency.
  Changing it relabels nothing: customer sales, recurring sales, repair
  orders, rental agreements and register closures keep the business currency
  they were made in (`currency`), as purchase orders, bookings and documents do,
  and a document takes its source's. The euro lives only in the country preset data:
  `tools/currency-literals.test.ts` fails on a euro sign, an `EUR` literal, a
  euro icon or the word euro in UI, handler or desktop code.
- **Business context:** the open business file's settings reach the window
  once, through `BusinessProvider` (`src/context/BusinessContext.tsx`, mounted
  by App inside the gate). `useBusiness()` gives its country (preset key,
  `countryAlpha2`, `countryAlpha3`), `timeZone` and `currencyCode`;
  `useSettings()` is the one settings read, typed by the service
  (`RpcResult<"settings.getSettings">`). Nothing keeps the
  country or zone in a module variable: code outside a component takes them as
  arguments. Tests render through `renderInApp(ui, { business })` or wrap
  with `businessWrapper(settings)` (`src/test/business.tsx`).

### Source of truth

- Business data: the database tables, written only by the handlers in `service/src/routes/*`.
- Client cache: TanStack Query only; it is disposable.
- Shared UI: `src/components/ui/*`.

### Rules that carry over

- **FK convention:** foreign-key columns store the referenced row's **publicId**
  (e.g. `customerId = "CUS-…"`), not an internal surrogate id, and are named
  `<entity>Id` in the schema, the RPC arguments, the reads and the window
  alike (never `<entity>PublicId`).
- Do not reintroduce `::public` / `public-id-v1` namespaces, demo-only or parallel
  persistence, or duplicate models where canonical shared tables exist.
- Do not fake external side-effect completion.
- Don't invent a second table system, dialog pattern, loader or data-access path.
  Reuse the shared shells, helpers and RPC hooks.

---

## Local service (`service/src/local/`)

The single in-process module that owns the open business file and is the only
holder of its data key (ADR-0002). The desktop window, the MCP bridge and the
later browser view are thin adapters over it. Its interface is
`createLocalService()` in `service.ts`:

- `create(path, passphrase, setup)` makes a business file in a new or empty
  folder, leaves it unlocked and returns the `recoveryKey` to print. `setup`
  is the business country, `{ country, currency? }` (see "Country presets"),
  checked before anything is written. `open(path)`
  selects one, locked (closing any previous one). `unlock({ passphrase })`,
  `unlock({ recoveryKey })` or `unlock({ keyringSecret })` opens it; `lock()`
  closes it, and a lock that comes while an unlock derives the key wins (that
  unlock answers `LOCKED`). `status()` reports the path, the lock state,
  whether the key envelope has a keyring slot (`keyringSlot`), the open
  file's `schemaVersion`, the backup folder and last backup, and each
  connection's settings.
- Upgrades (`src/local/upgrade.ts`, spec stories 19, 141, 142). A business
  file's schema version is the row count of `__drizzle_migrations` (one row
  per applied migration of `service/drizzle/`; the table Drizzle's
  migrator kept, so every business file has it). Every open (create, unlock,
  restore) first refuses, writing nothing, a file from a newer version
  (`BUSINESS_FILE_TOO_NEW`, asks for an update), one whose first migration is
  not this version's `0000_baseline` (`BUSINESS_FILE_TOO_OLD`: a file from
  before kleaf 1.0.4, which this version can't upgrade; open it with the
  version that made it; `open` says so at once for a key envelope under an
  earlier name) and one that fails SQLite's
  `quick_check` or can't be read (`BUSINESS_FILE_DAMAGED`, points to
  restoring a backup). Pending migrations then run in order in one write
  transaction with foreign keys off (SQLite's schema-change procedure),
  followed by `foreign_key_check` and `integrity_check`; any failure rolls it
  all back (`BUSINESS_FILE_UPGRADE_FAILED`, details `{ schemaVersion,
  appSchemaVersion }`), so the file stays at its old version and the version
  that wrote it still opens it. A "before upgrade" backup of the file as it
  was is written first (never pruned): into the backup folder, or beside the
  business file when none is chosen or it can't be reached; when neither can
  be written the upgrade is refused (`BUSINESS_FILE_UPGRADE_FAILED`, nothing
  changed), so every business file a new version opens is backed up first,
  not only the one open at Restart to update. `unlock` returns that attempt. This is the one backup-before-migrate step: the update flow uses
  it, not its own. Restore upgrades the staged copy before it becomes a
  business file, so a newer backup is refused before anything is created.
  `createLocalService({ migrationsFolder })` runs another chain (tests make
  older and newer ones). Tests: `service/tests/local/upgrades.test.ts`.
- Backups (`src/local/backup.ts`): `setBackupFolder(folder)`, `backUp()` (on
  demand, never pruned) and `restore(backupFile, secret, path)`. `backup.ts`
  owns the whole concern: the file format and, in `createBackups(path, { now,
  existing })`, the policy (the folder, naming, the day's automatic backup,
  pruning, the backup before an upgrade, `backups.json`); `service.ts` only
  says when (`onDemand`, `atClose`, `beforeUpgrade`). Its rules are tested
  apart in `service/tests/local/backup-policy.test.ts`. A backup is
  one `.kleaf-backup` file: magic, format version, the passphrase and
  recovery slots (never a device slot), a `VACUUM INTO` snapshot taken on the
  read connection (still encrypted with the data key, integrity-checked,
  written under a temporary name, flushed, renamed) and a SHA-256. A backup is
  written, checked and restored a piece at a time, never whole in memory:
  photos and PDFs can make it larger than that. Backups run one after another
  (`inTurn`), so two asked for at once never share a name or a partial file.
  `lock()` settles only once the backups and locks begun before it have, so
  quitting cuts none short (the records are closed off at once all the same).
  The copy of the database a backup is made from waits in a temporary folder
  that names the process that made it; the next backup removes the ones whose
  process is gone (a crash, a power cut). Closing a
  business file (`lock()`, so also quit and idle lock: the last moment the
  data key is held) writes the day's automatic backup when a folder is chosen
  and the day has none, the last attempt failed or a call committed a change
  since this unlock's last one, and returns that attempt (null when none was
  due). A later automatic backup the same day replaces the earlier one, so the
  folder keeps one a day holding everything entered before the close; only the
  14 newest automatic backups this file wrote are kept. Restore refuses
  `NOT_A_BACKUP`, `BACKUP_VERSION_UNSUPPORTED`, `BACKUP_DAMAGED` (checksum or
  integrity check, or no business file in it) and wrong secrets before
  creating anything, and always
  writes a new business file into a new or empty folder. `openBackup` keeps the
  one file open from the check to the end of the copy, and the copy is hashed
  again as it is written: a backup pruned or replaced meanwhile is restored as it
  was checked, or refused.
- Key lifecycle, each rewrapping one slot of the key envelope and never the
  database: `changePassphrase(current, newPassphrase)` (`current` is
  `{ passphrase }` or `{ recoveryKey }`); `reissueRecoveryKey(passphrase)`
  returns a new `recoveryKey` that is stored only by
  `confirmRecoveryKey(recoveryKey)` with that same key (a lock forgets it);
  `revealKey(passphrase)` returns the raw `databaseKey` as hex, never stored
  or logged (`docs/open-with-sqlcipher.md`). `checkPassphrase(passphrase)`
  only says whether the passphrase opens the business file that is open
  (`WRONG_PASSPHRASE` otherwise, the recovery key included) and changes
  nothing; discreet mode's switch asks it before it turns off. The envelope is replaced
  atomically and keeps every slot it does not rewrap.
- Infrastructure helpers, each defined once (`service/src/lib/`):
  `writeFileAtomic` (`state-file.ts`: a hidden `.<name>.partial` beside the
  file, flushed, renamed over it, then a best-effort flush of the folder; it
  takes a text, or pieces it writes as they come) for
  the key envelope, backups and every JSON state file; `createJsonFile` (same
  file) for small JSON state files (`backups.json`, the desktop's
  `desktop-settings.json` and `keyring.json`): `{}` only when the file does
  not exist, any other read or parse failure is thrown, saves are atomic and
  run in turn; `readFileIfExists` (null only for ENOENT); `serialQueue`
  (`serial-queue.ts`) for anything that must run one at a time (the database
  mutex `exclusive`, the connector's start/stop, JSON saves). Snapshot and
  field-name casing is Drizzle's own `toSnakeCase` (`drizzle-orm/casing`),
  never a hand-written converter. `toOptionalString` and `iso`
  (`lib/normalize.ts`) and `withId` (`local/entity-store.ts`, a row with its
  public id as `id`) are the shared one-liners; routes don't redefine them.
  `service/src/lib/` holds only such helpers, which every layer uses; a
  concern of the business file lives whole in one `local/` module: History
  (registry, labels and writer) in `local/activity.ts`, the delete guard
  (rules runner and messages) in `local/deleteGuard.ts`, receipts and the
  request hash in `local/mutations.ts`.
- "Remember on this computer" (Linux): `addKeyringSlot(passphrase)` adds a
  keyring slot (HKDF over a random 256-bit secret) in place of any earlier
  one and returns its `keyringSecret` for the desktop keyring to keep;
  `removeKeyringSlot()` drops it and needs no proof. The secret only unlocks:
  it proves nothing to the key lifecycle operations, and backups never carry
  the slot. A secret that does not open the slot is `WRONG_KEYRING_SECRET`.
- `dispatch(name, args, changeSource)` runs one RPC as the one local owner.
  It refuses names missing from
  the catalogue, validates `args` with `rpcSchemas`, and takes read or write
  from the catalogue's `kind`: handlers get `db` (a read
  connection that refuses writes) and `pool` (write transactions, writes
  only). `changeSource` is `"desktop"` or `"mcp:<agent name>"`
  (`src/shared/agent-access.ts` builds and parses it: `agentChangeSource`,
  `changeSourceAgent`; nothing else slices the prefix);
  History records it in place of a user. Every surface, the MCP bridge
  included, reaches handlers only through `dispatch`:
  `service/tests/dispatch-only.test.ts` fails when a module outside `routes/`
  imports a handler table.
- `authorizeAgent(token, clientLabel?)` checks an agent grant's token against
  the open business file and returns `{ grantId, changeSource }`, the change
  source being `"mcp:<agent name>"`; a missing, unknown or revoked token is
  `AGENT_GRANT_REFUSED` (see "Agent access" below).
- `onChange(listener)` announces `{ kind, changeSource, changes }` after every RPC that
  committed a change (also when the handler threw after committing); `changes`
  are the History entries the call wrote (`session.logged`, dropped for a
  transaction that rolled back), which the shell's agent notices
  (`desktop/agent-notice.ts`) word without reading History again; `kind` is
  the catalogue's `ChangeKind`: `records`, `notifications` (the module's
  `change`), or `agents` (an agent attached, called or left, or the connector
  turned). The desktop shell forwards it to every window; nothing polls.
  **The one refresh rule** (`refreshAfterChange` in `src/lib/query-client.ts`):
  `records` refreshes every read, `notifications` only the notification
  center, `agents` only the grants list. A notification write does not count
  as a change for the automatic backup.
- Every failure is an `RpcError` with a code from the one list,
  `ERROR_CODES` in `src/shared/errors.ts` (the service's `RpcError` type
  takes no other; the window's transport and the desktop shell send the same
  `ErrorBody`): `LOCKED`, `NOT_A_BUSINESS_FILE`,
  `BUSINESS_FILE_DAMAGED`, `BUSINESS_FILE_TOO_NEW`, `BUSINESS_FILE_TOO_OLD`,
  `BUSINESS_FILE_UPGRADE_FAILED`, `WRONG_PASSPHRASE`,
  `WRONG_RECOVERY_KEY`, `WRONG_KEYRING_SECRET`, `RECOVERY_KEY_NOT_ISSUED`, `AGENT_GRANT_REFUSED`, `AGENT_NOT_ALLOWED` (an agent tool asked for something its grant does not allow), `CONNECTOR_PIPE_REFUSED` (the local connector could not open its private socket, so it stays off), `RPC_NOT_FOUND`, `VALIDATION_ERROR`, `MUTATION_IDENTITY_REQUIRED`, `MUTATION_WITHOUT_RECEIPT` (a write handler returned without going through `runMutation`, so it kept no receipt),
  `VERSION_CONFLICT`, `IDEMPOTENCY_KEY_REUSED`, `STATUS_CHANGE_REFUSED` (a status
  its machine does not reach by a plain change, with the ones it does in `details.allowed`), `DELETE_BLOCKED` (a delete
  refused by dependents; `details` is the `DeleteAnalysis` the delete dialog
  renders), `RECORD_NOT_FOUND` (a record a call names is not there:
  `recordNotFound(kind, id?)` in `service/src/local/entity-store.ts`, 404
  "{{record}} not found" with the kind's name from `ENTITY_TYPES`; every
  missing-record check in a handler throws it, never a hand-typed "… not
  found"), `HTTP_ERROR` (a handler's
  own `HttpError`, a subclass of `RpcError` in `service/src/lib/rpc-error.ts`),
  `INTERNAL_ERROR` (also for an unmapped unique or foreign-key violation).
  A message with values in it is a template: `new HttpError(409, "Lot
  {{lot}} has no stock left", { lot })` sends the filled English as
  `message` (what an agent reads) and the template as `key` with `params`,
  so the window translates the template, never the filled text. Never write
  a value into the message itself (a template literal): every message is a
  key in each translation file, which `src/lib/i18n.test.ts` checks for
  every `HttpError`, `FieldError` and `RpcError` under `service/src` (codes
  only an agent or a programming error meets excepted). Business files and backups:
  `BUSINESS_FILE_EXISTS` (creating one in a folder that is not new or empty),
  `NO_BUSINESS_FILE` (none open), `PASSPHRASE_REQUIRED`, `NO_BACKUP_FOLDER`,
  `BACKUP_FOLDER_UNAVAILABLE` (the chosen folder doesn't exist),
  `BACKUP_FAILED`, `BACKUP_NOT_FOUND` (the backup file can't be read),
  `BACKUP_SETTINGS_DAMAGED` (the business file's `backups.json` exists but
  can't be read: reading it as empty would forget the backup folder and the
  automatic backups to prune).
  Dispatch and the mutation contract: `INVALID_CHANGE_SOURCE`,
  `READ_CANNOT_WRITE` (a read tried to write).
  Adapters and agents: `NOT_FOUND` (an adapter route or operation that doesn't
  exist), `TOOL_NOT_FOUND` (an unknown agent tool), `CONNECTOR_UNSUPPORTED`
  (no local connector on this platform), `CONNECTOR_FOLDER_UNSAFE` (its folder
  belongs to another account), `FORBIDDEN` (a request to the HTTP adapter
  from a host that is not loopback), `UNSUPPORTED_MEDIA_TYPE` (an RPC body
  that is not JSON). The desktop shell: `SERVICE_STOPPED` (the service
  process exited during a call), `NO_UPDATE_READY`, `KEYRING_AFTER_LOCK`
  and the other `KEYRING_*` codes. The window's transport adds
  `SERVICE_UNREACHABLE` (the service did not answer at all).
  `service/tests/error-codes-documented.test.ts` fails when a code in the
  list is missing here.
- Records: every module reads and writes its records through the entity store
  (`src/local/entity-store.ts`), never a hand-written lookup, version check or
  soft delete. `findByPublicId` / `findLive` read one by public id (a malformed
  id finds nothing); `findForUpsert` gives the record an upsert changes, or
  null to create one; `requireRecord` the one a call changes; `updateVersioned`
  writes it (bumping its version) and `softDelete` deletes it (its `before`
  is what History keeps when the row is not all of it, a sale with its
  lines). `assertVersion` checks the version for a call that reads a record
  without changing it; `updateSingleton` is `updateVersioned` for a table
  with one row per business file (settings, the business profile). No
  module builds a `VERSION_CONFLICT` itself: every conflict has the store's
  one shape (`details: { expectedVersion, currentVersion, current:
  { publicId, version, deletedAt } }`). The rules are the
  same for every kind of record: changing or deleting one that never existed is
  `recordNotFound` (404 RECORD_NOT_FOUND); a call that changes a record it names (an upsert of
  one that exists, a status change or other action, a settings or business
  profile save) must send the `expectedVersion` it read, from every caller:
  the window, agents, the sample business, tests. One sent with none, or at
  another version, or a record deleted meanwhile, or a create that carries
  `expectedVersion`, is `VERSION_CONFLICT`, whose `currentVersion` lets the
  caller retry. A create, a delete, and a call that only reads a record to
  build another (an invoice from a sale, a credit note, a stock movement on an
  item) check a version only when one is sent (`assertVersion`), except that
  closing a repair order, rental or listing with its document changes that
  record, so it needs the version too (`assertSourceVersion`,
  `routes/invoices.ts`);
  deleting a deleted record changes nothing and succeeds, and a status a
  record has already is no change: the record comes back as it is, with nothing
  written or logged. Lines keep the ids they are sent with: `assertOwnLines`
  refuses one sent twice and one of another record, on every save that writes
  lines under their own ids. `softDelete` also
  runs the entity's delete guard and deletes the children it owns
  (`cascadeRefs`, except the `undoOnly` ones only undoing its creation
  removes: a check-in log entry) at the record's own `deletedAt`, and logs the History
  entry. Those children go through `deleteOwnedChildren` (entity-store), which
  History undo of a creation also calls (`includeUndoOnly`), so every cascaded
  row gets a version bump and update stamp. Table and column names in raw SQL
  go through drizzle's `sql.identifier`, never a hand-quoted `sql.raw`. A deletion is `deletedAt` alone, and so is undoing one in History:
  neither touches `isActive`, which exists only where the owner switches a
  record off (catalog items, stock items, suppliers, recurring expenses and sales).
  Never add an `isActive` column that only mirrors `deletedAt`.
  Public ids come from `allocatePublicId(db, table)` (`src/lib/publicIds.ts`),
  which checks the table itself.
- An emptied field is saved empty. `updateVersioned` leaves a column alone
  when its value is `undefined`, so an upsert's optional text goes through
  `toOptionalString` / `toOptionalPhone` (null for none, never undefined) and
  an emptied date or choice is written as null. A save that also makes smaller
  changes (a purchase order's payment, an item's status) keeps a field left
  out and empties one sent as null; its form sends null.
  `service/tests/local/emptied-fields.test.ts` lists every save. A
  document's lines are read back `asEntered` (`src/local/entity-store.ts`):
  public ids are random, so never order lines by them.
- Page reads: every `pageData.*` RPC lives in `routes/pageData.ts`, which
  composes the entity modules' exported list reads (`listCustomers`,
  `listVehicles`, ...) and adds the page's metrics. An entity module never
  imports another module's handler table for a page.
- Stock: every writer of an item's stock uses `src/local/stock.ts`, the one
  stock engine (with the serial/lot registers' increase, decrease, transfer
  and invert):
  `movementDelta` signs a movement by its type, `assertStockAvailable` refuses
  stock below zero unless the item does not track stock or allows negative
  stock, and `isLowStock` is the one low-stock rule (active, tracked, with a
  minimum above 0 and stock at or below it) for the item flag, the list filter, replenishment
  and the low-stock reminder. `moveStock(tx, item, …)` is the one writer of a
  stock change with its movement (manual movements, purchase order receipts,
  repair order parts, sales, transfers, stock counts, opening stock): it
  guards, saves the item at its read version and stores the movement's
  quantity as the signed change it made (negative going out). The one
  exception is History undo's compensating adjustment (`adjustStock` in
  `src/local/reverse.ts`): the undo engine writes raw rows synchronously, so
  it writes the item and its movement itself, under the same
  `assertStockAvailable` and the same signed quantity.
  `recordOpeningStock` records the stock a new item was created with (a new
  item, a transfer's new destination, an imported item), without saving the
  item again.
- Cross-module writes go through the owning module's exported domain
  function, never its handler table: `createSale` (catalog lines: the
  window, a quote, with its source and currency, a recurring sale, with its currency) / `recordSale` (a repair
  order's, rental's or listing's taxed lines, paid) in customerSales, both
  through its one insert (`insertSale`: currency, payment, customer
  totals and History), `createRepairOrder` (repairOrders: the order form and an
  appointment's conversion), `insertCustomer` with `customerFields`
  (customers: a save, an import row, a converted lead), `createPurchaseOrder`
  (purchaseOrders: the order form, replenishment drafts and a posted
  recurring expense, which alone may have no supplier), `moveStock` (stock).
- A record that can be both saved and imported is created by one
  `insertX(ctx, fields)` beside its handlers (`insertCustomer`,
  `insertSupplier`, `insertCatalogItem`, `insertInventoryItem`): the save's
  create branch and the import's row write both call it, so a rule added to
  the create (and the History entry) also covers imported rows.
- Balances: what is paid of a sale or bill is the sum of its payments
  (`paidSums`, see "Payments" below), and what it still owes is `owed` / `saleBalance` / `billBalance` (`src/shared/balances.ts`,
  which the window's tables read too): nothing once paid, all of it while unpaid, the
  rest while partly paid. A sale is overdue once it leaves the current aging
  bucket (`isOverdue`, over 30 days), and money across documents is summed
  with `totalsByCurrency`, never across currencies.
- Settings: the service reads the settings row only through `readSettings(db)`
  (`src/local/business-settings.ts`), typed, once per use: currency, time
  zone, business country (`countryCode`, alpha-3), tax setup (`tax`,
  `pricesIncludeTax`, `costsIncludeTax`), approval threshold, schedule, document settings. The
  settings handlers in `routes/settings.ts` are the only writers. A document
  line's tax goes through `taxLine` and a record's tax group through
  `requireTaxGroup`, both in the same module.
- Deletes and History undo run on the business file. The kinds of record
  History logs are one vocabulary, `ENTITY_TYPES` in `src/shared/entity-types.ts`
  (name, where History opens it, and for the entry of a whole import or bulk change the kind it wrote):
  `logEntityActivity`, `ENTITY_REGISTRY`, the undo maps and the window's
  History words are all keyed by its `EntityType`, so a new kind that is not
  declared there does not compile. Each entity with rows of its own is declared
  once, in `ENTITY_REGISTRY` (`src/local/activity.ts`): its History label, what
  blocks undoing its creation (`blockRefs`, `selfBlock`), the owned rows that
  go and come back with it (`cascadeRefs`, `replacedChildren`,
  `snapshotLines`) and its delete guard (`deleteBlockers`, run by
  `src/local/deleteGuard.ts`). `service/tests/entity-refs.test.ts` checks
  that every column naming a customer, vehicle, supplier, category, location,
  price list, catalog item, inventory item or staff member is in that entity's
  `blockRefs` or `cascadeRefs`: a new reference column fails it until it is
  declared. An entity whose undo is more than restoring its
  row says so on its descriptor too: `undo` (`sale`, `numbered`,
  `compensateStock`), `alongside` (columns an undone edit puts back though it
  did not change them: what was accepted goes with a repair order's status),
  `recheck` (its handler's own check on the record an undo
  brings back: an appointment's staff slot, a sale's one document), `unique` (an index an undo can
  break, refused with the handler's own error: a register closure's date) and
  `recurring` (it falls due again and again: its dates are undone newest first).
  A reference inside a JSON list is declared with `list` (the ids themselves, or the
  key each object holds one under), and no test finds it for you.
  `src/local/reverse.ts` runs those strategies by the descriptor and names no
  entity. Undo never rewrites what a later action built on: once a dedicated
  action reached a record's status (`selfBlock` names its column and status
  machine: a received order, an accepted quote, a sold listing, a returned
  rental, an invoiced repair order), its creation, a status change and an edit
  of its lines or total can't be undone (a note or a payment still can:
  `selfBlockerFor`; goods in on an order count whatever its status says since,
  `selfBlock.stands`). An edit that left the lines as they were leaves them to
  later edits, and edits that changed them are undone newest first
  (`laterChanges`), as are the steps and edits of a recurring expense's or
  sale's due dates (`SCHEDULE_COLUMNS`): each counts on from the one before, and
  one taken out from under a later one would bill a period twice.
  Undoing a document's creation once it is issued cancels
  it and keeps its number (`service/tests/local/undo-after-actions.test.ts`). `activity.reverse` is
  a mutation (a fresh `clientMutationId` per undo) recorded in History with its
  change source. Undoing a deletion also brings back the owned children
  (`cascadeRefs`) deleted with the record, by its `deleted_at`: a supplier
  comes back with its contacts, a lead with its activities. Undoing an
  inventory item's stock change writes a compensating adjustment movement
  (reference `reversal`, the History entry's id) and never rewrites stock
  history; an undo that would take out stock the item no longer has is
  refused. Undoing a customer sale's create, edit or delete moves its lines,
  the stock they took (with the same compensating movements) and the
  customer's totals with it. Undoing an invoice's creation cancels it
  (`cancelled_at`), keeping its number in its series.

**Attachments** are rows in the business file's `files` table, never files on
disk or in object storage (`src/local/files.ts`). A mutation that takes a file
carries it as base64 in its arguments (`{ mimeType, data }`, e.g. the `file`
of `customers.updateCustomerAvatar`) and calls `replaceFile` inside its write
transaction, which stores the new row and deletes the superseded one, so a
repeated client mutation id stores one file and no orphaned rows remain. The
record keeps the file's id (`avatarKey`) and returns its URL, `/api/files/<id>`,
which every UI adapter answers with the bytes (`files.getFile`, `no-store`).
A picture change (`replaceAvatar`, entity-store.ts) is listed in History as an
entry that cannot be undone (`activity_log.reversible` false): the replaced
file is gone.

**A record's files** (`routes/files.ts`, `files.listRecordFiles`,
`addRecordFile`, `deleteRecordFile`; closed to agents like the rest of the
module) are photos and PDFs on a customer, supplier, vehicle, repair order,
purchase order, expense or rental. Each has a `record_files` row (the record's
id, whose prefix names its kind, the file's name, type and size) beside its bytes in
`files`, under the same id, so a list never reads the bytes. The window makes
a photo smaller before it sends it (`src/lib/record-files.ts`: a JPEG of 1600
pixels on the long side; the original is not kept), a PDF goes as it is up to
10 MB (`RECORD_FILE_MAX`), and the service takes nothing else, by type and by
first bytes. Adding or deleting one leaves the record's version alone, so an
edit open beside it still saves. Deleting a file is for good, bytes included:
its History entries (`record_file`, under the record's id, never the bytes)
have no undo, and `activity.list` leaves them out for an agent, since they hold
the file's name. Deleting the record keeps its files for the undo that brings it
back, and it takes no more meanwhile; undoing a record's creation waits
until its files are deleted (`RECORD_FILES` in the `blockRefs` of each kind),
since nobody could reach them after it, but only while the record is live
(`whileLive`): a deleted one's creation, or the import that made it, can be
undone, and undoing its deletion still brings the files back. A new kind that
holds files goes into the schema's `recordId`, `HOLDERS` and its `blockRefs`. Tests:
`service/tests/local/record-files.test.ts`, `src/lib/record-files.test.ts`,
`src/components/files/RecordFiles.test.tsx`, `desktop/e2e/record-files.spec.ts`.

**Imports** (the Import button on Customers, Suppliers & Orders' suppliers
tab, Products & Services and Inventory; one generic wizard, `ImportDialog`).
Each feature declares its own `ImportDefinition` (`src/lib/import-storage.ts`)
beside its code: `features/customers/customer-import.ts`, `features/suppliers/supplier-import.ts`,
`features/products-services/catalog-import.ts`, `features/inventory/opening-stock-import.ts`. Its
fields are the kind's list in `src/shared/import-fields.ts` (field, label key,
required), which also builds the service's mapping schema (`importSchemas`), so
the two never differ. It names the preview and import RPCs and, optionally, `form: { schema, defaults }`:
the feature's form schema and what its form fills in for a field no file has,
which the wizard holds every previewed row to, and `fileChoice` (field, label
and placeholder keys, options): a value the owner picks once for the whole file
when no column is mapped to that field, sent under the field's name (the
catalog's item type). The preview and import RPC types come from the catalogue's
names (`get…ImportPreview`, `import…`). The wizard knows no feature. The
window reads the picked file, never the service: `src/lib/import-file.ts` reads
CSV (UTF-8 with or without a byte-order mark, comma or semicolon, chosen from
the header row) with papaparse and an `.xlsx` workbook's first sheet with fflate
and the platform's XML parser. Limits, refused before the rows are fully parsed:
5 MB per file, 5,000 rows below the header and 100 columns (the RPC schema checks
the rows and columns again, `importSchemas` in `src/shared/rpc-schemas/common.ts`); an
`.xlsx` whose parts unpack past 100 MB or declare a document type is refused.
Formulas are read as their text (`=…`) and never evaluated. The wizard sends
`{ rows, mapping: { field: columnIndex }, fileName }` to a kind's preview (a
read, writes nothing) and import: `customers.getImportPreview` /
`importCustomers`, `suppliers.getImportPreview` / `importSuppliers`,
`catalog.getImportPreview` / `importCatalogItems` and
`inventory.getOpeningStockImportPreview` / `importOpeningStock`. Both share the
kind's row check (`checkImportRows` and `runImport` in `src/local/imports.ts`):
the save's own schema and stored-fields builder, with row numbers as in the
file (the header is row 1); the wizard adds the definition's `form` checks
(customers and suppliers). Amounts take a decimal point or comma. Catalog items
take their type from a mapped column (`product`/`service`) or the request's
`itemType`, the owner's one choice for the file; the classification code is
kept as given and never changes it. Catalog items and opening stock take the
location a column names (by name, code or LOC- id, ignoring case) or the
default location; a value matching none is the row's error and no location is
created (`importLocationMatcher`). An opening stock row is the item with its
SKU at that location, created when there is none (a new one needs a name); its
stock is recorded as one `initial` movement with reference `import` and the
import's client mutation id, and an item that already has movements is the
row's error, its stock untouched. The import is one write transaction with an
idempotency receipt, its row check inside it: an invalid row refuses it before
any write (`IMPORT_ROWS_INVALID`), a row failing while written rolls it all back
(`IMPORT_FAILED`), both with `details.errors` of `{ row, field, message }`. Each
record gets its own History entry, plus one `customer_import`,
`supplier_import`, `catalog_import` or `opening_stock_import` entry that lists
first; undoing it undoes every entry written under its client mutation id, or
none while a live record uses one (the `imports` kinds in `src/shared/entity-types.ts`). Undoing
opening stock removes its movements (never a compensating adjustment), deletes
the items it created and puts existing items' stock back, refused while another
live movement touches one of its items. Tests: `service/tests/local/*-import.test.ts`,
`src/lib/import-file.test.ts`, `src/components/import/ImportDialog.test.tsx`.

**Bulk changes** (the ticked rows of Inventory's items and of the store
catalog): one price set to an amount or moved by a percent, a tax group, a
status, and for inventory items a category and a preferred supplier; a field
left out stays as it is. `inventory.updateInventoryItems` and
`catalog.updateCatalogItems` (closed to agents) take `bulkChangeArgs`
(`rpc-schemas/common.ts`: the records at the versions read, 5,000 at most) and
run `runBulkChange` (`src/local/bulk.ts`): one write transaction, every record
or none. `bulkPatch` (`src/shared/bulk-change.ts`) works out one record for the
window's preview and the service alike, so the prices shown are the prices
saved; a record it leaves as it is is not written, and a percent gives no price
to one without. An inventory item's price never changes its product's. Each
record gets its own History entry, plus one `inventory_item_bulk` or
`product_service_bulk` entry (`changes` in `src/shared/entity-types.ts`) that
undoes them all or none; stock movements do not block it. Bulk changes are
undone newest first and never over a value set since: a later change of a field
it changed, or the deletion of the category or supplier it set, is a blocker
(`changesSince`, `src/local/reverse.ts`), while one record's own edits are
undone in any order. `activity.list` shows only that one line and its undo,
unless it is asked for one record's history. The line names no record: the page
reads the changed ones when it is unfolded (`activity.listBulkItems`, the first
50 with their old and new values) and finds it by a record's name or id
(`activity.findBulkChanges`), both from the records' own entries. An item's
`primarySupplierId` alone says which supplier is preferred: `itemSuppliers`
(`routes/inventory.ts`) works out each link's `isPrimary` from it, and the
stored flag only picks the link where that supplier has two. A
bulk change of another kind is its entry type, its schema, a `runBulkChange`
handler and a dialog around `BulkChangeDialog`. Tests: `service/tests/local/bulk-changes.test.ts`,
`src/shared/bulk-change.test.ts`, `src/features/inventory/InventoryBulkDialog.test.tsx`,
`src/features/history/HistoryPage.test.tsx`,
`desktop/e2e/bulk-changes.spec.ts`.

There is no sign-in, no organization switch and no roles: every surface is
the fixed local owner. The business profile (the optional issuer details on
business documents) is `businessProfile.getBusinessProfile` /
`saveBusinessProfile`, one `business_profile` row per business file. The
general (base register amount and business currency), payment and
procurement settings, the business time zone, the internal schedule's
rules and what the country preset seeded are one `settings` row, created
with the business file (holding the computer's time zone and the preset's
settings; every business file has it, and `settings.getSettings` returns the
defaults for anything not saved). Its sections are independent (`writeSettings`
in `routes/settings.ts`): each save names the sections it sets (a data key, or
"general" for the base register amount and the currency) and the settings
version the caller read; the row keeps the version each section was last
written at (`data.sectionVersions`, `local/business-settings.ts`), and a save
is refused as a conflict only when one of its sections was written after the
version it read, so two windows saving different sections both apply. Nothing
reads History for this. Undoing a settings change from History (`undo:
"sections"`) puts back only the sections that change touched and marks them
written, so later changes to other sections stay. The business profile is
its own row with its own version.

The catalog (`routes/catalog.ts`, `routes/productCatalogLinks.ts`) is on the
business file: items, the owner's own templates, bundles, inventory components
and product suppliers; the products and services page reads
`catalog.listCatalogItems` and `catalog.listTemplates` itself. `catalog.upsertCatalogItem` takes the
owner's `itemType`; an edit without one keeps the item's. A manual item needs
only a name: its classification code and label are optional. Units are stored as
unit codes, one vocabulary in `src/shared/units.ts` (`INVENTORY_UNITS`,
`CATALOG_UNITS` with `vehicle` for a vehicle sale's line, `findUnit` reading
older worded labels); the window names them with `formatUnitLabel`
(`src/lib/unit-options.ts`), a document words them in its language with
`documentUnit` (`document-wording.ts`), and the service types the codes it
writes (`UnitCode`; a repair line's is `repairLineUnit`). The Greek starter
catalog (`data/greek-starter-catalog.json`) ships with the app and is never
copied into a business file: `catalog.listTemplates` filters it, and its
templates have stable `TPL-NACE<code>` ids. For now every business file offers
it, whatever its business country; it is to become the Greek preset's. Test:
`service/tests/local/catalog.test.ts`.

Price lists (`routes/priceLists.ts`, PLS-, with quantity tiers PLI-) run on
the business file, with customers' list assignment and credit limits.
`priceLists.getResolvedPrices` is the one price oracle the sale and quote
dialogs ask: the highest quantity tier the quantity reaches, else the list's
percentage adjustment on the item's default price, else the default price,
rounded to the currency's decimals. A sale, quote or repair-order line saved
without a price takes the same price. Each list keeps `pricesIncludeTax` (a new list takes the
business default, an edit that leaves it out keeps the list's), and each
resolved price says whether it includes tax: a tier or adjustment price as its
list says, a plain catalog price as the business default (`pricesIncludeTax`
in settings, as the country preset seeded it; `readSettings(db).pricesIncludeTax`).
The customer sale save takes each line's basis from the same oracle
(`resolveCustomerPrices`). Tiers refer to their list and catalog item, and
customers to their list, by public id under foreign keys. A list customers
use refuses deletion, saying how many. A save replaces the list's tiers, and
its History entry carries them (`items`), so undoing an edit puts them back
(`replacedChildren` on its ENTITY_REGISTRY entry, `src/local/activity.ts`). Tests:
`service/tests/local/price-lists.test.ts`, `desktop/e2e/price-lists.spec.ts`.

Suppliers (`routes/suppliers.ts` + `rpc-schemas/suppliers.ts`, the `suppliers.*` RPCs) run on the
business file with their contacts (`inventory_supplier_contacts`): a save that
sends `contacts` replaces them, and deleting a supplier deletes them. Their
item and catalog product link counts read those modules' tables; the open
order count is its orders in `ACTIVE_PURCHASE_ORDER_STATUSES`, as on its page
(the delete guard uses `UNRECEIVED_PURCHASE_ORDER_STATUSES` for `kind = 'order'` rows). Tests: `service/tests/local/suppliers.test.ts`, the supplier cases in
`deletes.test.ts` and `desktop/e2e/suppliers.spec.ts`.

Inventory (`routes/inventory.ts`, the other `inventory.*` RPCs) runs on the
business file: categories (CTG-), items (ITM-) with their item suppliers
(`inventory_item_suppliers`, replaced by a save that sends `suppliers`) and
mandatory location, stock movements (MOV-), transfers between locations and
the low-stock list (active items that track stock, at or below their reorder
point). A movement whose id is already stored returns that
movement and changes nothing. A transfer takes the quantity off the item and
adds it to the item with the same SKU at the destination, creating it there
when there is none, with linked `transfer_out` / `transfer_in` movements, in
one write transaction. Tests: `service/tests/local/inventory.test.ts`,
`stock-transfer.test.ts`, the inventory cases in `concurrency.test.ts` and
`deletes.test.ts`, and `desktop/e2e/inventory.spec.ts`.

**Barcodes.** Only a stock item has one (`inventory_items.barcode`, not unique:
a transfer copies it to the other location's item). A catalog item answers with
the `barcode` of the stock item it is sold from, and a purchase order's line
with its item's; both are read, never stored. A barcode is scanned into a
`ScanField` (`features/inventory/ScanField.tsx`): a new sale's or an edit's
lines (one more of a product already on a line, else what the empty line's
quantity says), Receive items (the first scan sets every line to 0, then each
adds one to the item's first line with some outstanding) and Inventory > Counts
due (it opens the item's count, or says that a serial- or lot-tracked item is
not counted). `sameBarcode` compares codes, blind to leading zeros, which
scanners add and drop. A product picker's search finds an item by its barcode
too. A scanner ends with Enter, which presses a dialog's save: a field meant
for a code (a barcode, a lot number) prevents it. A scan that lands in the
counted quantity is left out by `useScanGuard` (`use-scan-guard.ts`), which
tells a scanner from hands by the speed of the keys: a test that types a count
there gives its keys a delay. An item without a barcode can be given one in its
dialog (`makeBarcode`: 12 digits starting with 2, digits because scanners type
like a US keyboard). Its More actions menu prints labels (`PrintLabelsDialog`,
`label-document.ts`): name, price (the product sold from it, asked when there
are several, else the item's own) and bars, one 50 x 30 mm label a page, greyed
with a reason (`labelProblem`) without a barcode or with one the bars or the
label cannot hold. The bars are Code 128 (`code128`, `src/lib/code128.ts`),
whatever kind of code it is. Tests: `ScanField.test.tsx`, the scan cases in the
three windows' tests, `code128.test.ts` and `label-document.test.tsx` (both
read the bars back with ZXing), `PrintLabelsDialog.test.tsx` and
`desktop/e2e/barcodes.spec.ts`.

Unit tracking (spec story 90; the register engine in `src/local/stock.ts`, the
RPCs in `routes/tracking.ts`) runs on the business file:
serials (SER-, with warranty) and lots (LTN-, with expiry dates, listed
earliest expiry first) of items whose `trackingMode` is `serial` or `lot`.
The strict rules: the mode changes only while the item's stock is 0 (a new
tracked item starts at 0) and an item save cannot change a tracked item's
stock; manual movements and transfers must name the serials or lots
(`serials` / `lots`), while a repair order's consumption is auto-picked FIFO
for serials and FEFO for lots. A customer sale line takes the serials or lots
it names (`serials` / `lots`, for the one tracked item the line takes; the
sale dialog asks for them) and auto-picks the same way otherwise; an unknown
serial or a short lot is refused, the impact keeps its allocation
(`tracking_detail`, `src/routes/customerSaleStock.ts`), and an edit, a delete
or a History undo gives back exactly those units. Every movement
stores the allocation it carried (`tracking_detail`), and undoing it in
History inverts exactly that allocation (found through the movement's
mutation receipt) on the compensating movement; any other stock change of a
tracked item is refused by undo. `tracking.lookupSerial` is a read. The
register helpers are synchronous so History undo can call them.
Stock counts (`inventory.reconcileStockCount`, `listStockCounts`) write one
adjustment movement per changed item, replay nothing for a repeated client
mutation id or count id (`id`), refuse tracked items and take the counted
item's location when none is given. Each counted item carries its own
`expectedVersion` (the Count dialog sends the item's); a top-level one is
refused; `inventory.listCountDueItems` (Inventory
> Counts due) lists active stocked untracked items never counted or not in
90 days. Tests: `service/tests/local/tracking.test.ts`, `stock-counts.test.ts` and
`desktop/e2e/tracking.spec.ts`.

Purchase orders (`routes/purchaseOrders.ts`, POR- with lines POI-) run on the
business file with their receipts, replenishment drafts
(`createReplenishmentDraft`: one draft per primary supplier from the low-stock
items) and the Suppliers & Orders page's read (`pageData.getProcurementPageData`).
Only `receivePurchaseOrder` changes stock: a receipt adds what it received with
an `in` movement referencing the order, a receipt id or client mutation id
already stored receives nothing, and an edit keeps each line's received
quantity: a line that received goods is not removed, given another item or
ordered for less than came in (409), and an edit that leaves nothing to come
makes a partly received order received (`allReceived`, as a receipt does), or
its approval does when the new total needs one. A draft or pending order may be placed (ordered) directly. An order
at or over the procurement settings' `poApprovalThreshold` can't move to ordered, partial, received or closed, or be received, until
`approvePurchaseOrder`, which needs no role (the owner approves) and is in
History. A serial- or lot-tracked item's receipt line must carry its
`serials` / `lots`, which the registers take in. Tests:
`service/tests/local/purchase-orders.test.ts`, `desktop/e2e/purchase-orders.spec.ts`.

**Expenses and recurring expenses** (spec story 93) run on the business file.
An expense is a purchase order of `kind` `expense` (`PURCHASE_ORDER_KINDS`,
fixed on create; an order is `kind` `order`): no lines, its amount the subtotal
it is saved with (`upsertPurchaseOrder` with `kind: "expense"` on create, then
`subtotal` on an edit), its title in the notes; it never changes stock. An
expense or order may have a `dueDate` (null clears it, left out keeps it): the
expense form (`BillDialog`), the only one that edits it, fills a new expense's
from the supplier's payment terms (`dueDateByTerms`, `src/shared/balances.ts`)
until it is chosen or cleared by hand, and never fills a saved one's; the order
form leaves it out. The service fills none for a caller that sends none. Never
tell an expense from an order by counting its lines: read `kind`. The Expenses tab reads
`pageData.getExpensesPageData` (`routes/pageData.ts`: the suppliers and every
live order as an expense). Recurring expenses (`routes/recurringExpenses.ts`,
REX-) keep an amount, a `RecurrenceRule` (`src/shared/recurrence.ts`, edited
through `RecurrenceFields`), its anchor `firstDueDate` with `postedCount`, and a
calendar-date `nextDueDate` (its schema refuses one that does not exist).
Nothing posts on its own: `generateRecurringExpenseBill` is the owner's one
click, which creates the expense dated and due on the due date and steps the next due
date from `firstDueDate` (`nthRecurrenceDate`, so month-end dates never slide;
a series that hits its `count` or `until` deactivates) in one write transaction
(a repeated client mutation id replays it), with a History entry for each. That
schedule is one rule for expenses and sales alike (`src/local/recurring.ts`:
`savedSchedule`, `steppedSchedule`), and so are `isRecurringDue` (active and within
7 days; Needs attention and the panels) and the list over the ledger
(`src/components/RecurringPanel.tsx`, which opens when one is due and marks it). Tests:
`service/tests/local/expenses.test.ts`, `recurring-expenses.test.ts`, the
expense cases in `purchase-orders.test.ts`
and `desktop/e2e/expenses.spec.ts`.

**Customer sales and receivables** (`routes/customerSales.ts`,
`routes/receivables.ts`; sales SAL-, lines SLI-, stock impacts SSI-) run on the
business file. A line keeps the catalog item as sold; what it takes out of
stock (the inventory item a product is sold from, `products_services.inventory_item_id`,
one for each one sold; a made-in-house product's components
with wastage, or a bundle's children) is a stock impact
(`src/routes/customerSaleStock.ts`) with one `sale` movement per inventory
item. Saving, editing (the old lines' stock comes back, the new lines' goes
out) and deleting a sale move stock and the customer's totals in one write
transaction; a sale short of stock is refused (409), as is one that sends the
same line twice (400). A line another record gave its sale (a repair order, a
rental, a sold vehicle) keeps its figures until what they come from is
corrected (`keepsFigures`, `src/shared/sale-lines.ts`, the window's dialog
too), takes no stock, and keeps every field an edit leaves out; a
`taxGroupId` of null is said, not left out: Automatic. A repair's sale line
has its share of the order's own discount in its `discountAmount`
(`orderLineDiscounts`); kleaf 1.0 left it out, so read a sale's lines through
`loadSaleLines`, which works it out from the order for those. Prices come from the sale
dialog, which asks `priceLists.getResolvedPrices`. Each line runs through the
tax engine (see "Tax engine" below) on the basis the price oracle gives it
(the customer's list for a price the list sets, else the business default):
`lineTotal` is the gross, and the line keeps `taxGroupId`, `netAmount`,
`taxAmount` and the `taxes` snapshot, which History undo restores; the sale's
`netAmount` and `taxAmount` are the sums of its lines. Document lines (sale,
repair order, quote, purchase order) store no single rate: the accountant
export and printed documents read the `taxes` snapshot. What was paid is the
sale's payments (see "Payments" below), and
`receivables.getAging` groups what is open by customer, currency and age
bucket on the business date, with one total per currency (amounts in two
currencies are never added). `receivables.getReminder({ customerId })` is a read
that returns a payment reminder's facts (the customer's name, the address on
file, what they owe, one amount per currency) and writes nothing; the window
(`PaymentReminderDialog`) words the letter like every customer document
(`reminderDocument`, `src/features/sales/reminder-document.ts`: `documentWording`
in the chosen document language, amounts in `Business.documentLocale`) and hands it
to `DocumentActions` like every printed document (see "Printed documents"
below): Save PDF, Email draft (the letter as a PDF beside a `mailto:` draft)
and Print. Nothing is sent. The
Sales page's read is `pageData.getReportsPageData`, and the calendar shows
sales again. Tests:
`service/tests/local/sales.test.ts`, `receivables.test.ts`, the sale cases in
`catalog.test.ts`, `deletes.test.ts` and `calendar.test.ts`,
`src/features/sales/PaymentReminderDialog.test.tsx` and the sales case in
`desktop/e2e/offline.spec.ts`.

**Recurring sales** (`routes/recurringSales.ts`; RSL-, table `recurring_sales`)
are what a customer is sold again and again: the customer (never none), the lines
as JSON on the row, a payment method and the schedule a recurring expense has.
- `recurringSales.generateSale` is the owner's one click, or an agent's call:
  `createSale` with the kept lines, always unpaid, on the due date or today when it
  is made early (no sale is dated ahead), and the stepped schedule, in one
  transaction. A refused sale (stock, an inactive item) leaves the date alone, and an
  ended one is refused. Undoing the sale in History does not move the date back, nor
  the other way round.
- A line keeps the price typed, and whether tax was in it then (`pricesIncludeTax`,
  which only a price that is sent can say): what the customer's price list or the
  business says later never changes what they are billed. A line sent without a price
  takes the customer's price of that day, as the list has it; in the form a price filled
  in from the list does too (`lookedUp`). Its tax group is kept as chosen (null:
  automatic, worked out for each sale), never the one `prepareSaleItems`
  resolved. `amount` is what the lines came to when they were saved, for the list and Needs attention only. `currency` is the
  business currency on the day it was agreed: edits keep it, and its sales are made in it.
- Goods with serial numbers or lots are refused, on the save and again on the sale
  (`assertNothingTracked`, `customerSaleStock.ts`: bundles and recipes too): an ordinary
  sale shows which units it takes, and here nobody would see them.
- The lines name catalog items inside JSON, so no column check finds them: the item's
  delete blocker and its `blockRefs` entry read them with `json_each` (`activity.ts`).
- Window: `RecurringSalesPanel` over the ledger; its form is `CustomerSaleDialog` with
  `recurring` (null for a new one), never a second line editor.
Tests: `service/tests/local/recurring-sales.test.ts`, `RecurringSalesPanel.test.tsx` and
`desktop/e2e/recurring-sales.spec.ts`.

**Payments** (`src/local/payments.ts`; PAY-, table `payments`) are the money
received for a sale or paid for an order or expense, each with its day
(`paidOn`), amount and method. The record keeps their sums (`paidAmount`,
`paymentStatus`, and the last payment's `paymentMethod`), which every list,
balance and report reads: they are written only from `paidSums`, never by hand,
and no new writer of `payments` belongs outside that file.
- `customerSales.recordPayment` / `deletePayment` and `purchaseOrders.recordPayment`
  / `deletePayment` take the record's `id` and version (and `paymentId` to correct
  one), touch no line, tax or stock, and answer the record. A payment is never
  more than what is owed; there is no overpayment and no payment on account.
- A save of the record says what is paid with `paymentStatus` or `paidAmount`
  (`paidTarget`): one payment is added for what is missing (on the sale's date
  for a new sale, else today), or the latest ones are lowered. A save that says
  neither, or sends back the stored sums, leaves the payments as they are, so a
  raised total is owed; a total below what is paid is refused unless the save
  says `paymentStatus: "paid"`, which the window does after saying so
  (`LoweredPayments.tsx`). A payment dated on the record's own day follows a
  corrected date.
- History: a payment made by a save is in that record's entry (its snapshot's
  `payments`), one recorded by itself has its own `payment` entry, and every undo
  settles the record's sums again (`undoRecordPayments`, `settleAfterPaymentUndo`).
- Files of 1.0.4 kept only the sums: migration `0001_payments` makes one payment
  of each, dated on the sale or bill.
- Window: `src/features/payments/` (`PaymentsDialog`, its sidecar button and row
  button, `PaymentList`), for sales, orders and expenses alike.
- Not payments yet: a rental's deposit, a booking's price, a refund.
Tests: `service/tests/local/payments.test.ts`, the 1.0.4 case in
`upgrades.test.ts`, `PaymentsDialog.test.tsx` and `desktop/e2e/payments.spec.ts`.

**Returns** (`src/local/sale-returns.ts`, `routes/saleReturns.ts`; RET-, lines
RTI-) are goods a customer brought back from a sale, on their own day. The sale
stays as it was sold: `amount` is what was sold, `returnedAmount` and
`refundedAmount` the sums of its live returns. What a sale comes to by now is
`saleTotal` (`src/shared/sale-returns.ts`), and `paidAmount` is its payments less
what was paid back.
- `customerSales.recordReturn` takes lines, quantities, `damaged` and, where only
  some of a tracked line came back, their serials or lots. The service works out
  the rest from what is stored, never from today's price, tax or recipe: each
  part is its share of the line (`returnedFigures`) and of the stock the line took
  (`takenByLines`, `stockComingBack`), the last part taking what the rounding
  left. A repair order's part is found by the sale line's `sourceLineId`, one for
  one and never more than the order took. It lowers what is owed first; only the
  rest is paid back.
- Everything that follows from a return, or from it going away, is
  `followReturn`: stock, serials and lots, the customer's totals, the sale's sums.
  Recording, deleting and undoing either all run it; no other code may.
  A deleted return is not brought back where the sale changed since (its line sells
  other goods, or fewer) or where its goods are back another way: with another return
  of the line, or of the same lot's or serial's units (`assertStillSold`).
- Damaged goods come back and leave at once as `damaged`, so stock does not rise.
- While a return stands, the sale's items cannot change, the sale cannot be
  deleted and its creation or a line edit cannot be undone. A return whose credit
  note stands cannot be deleted or undone either. A vehicle's sale takes none.
- `invoices.createCreditNote` with `returnId` credits only what came back; a
  document is credited whole or by its returns, never both and never for more
  than it says. That rule is `src/local/credit-notes.ts`, asked when a credit
  note is made, when its draft is issued and when an undo brings one back.
- A sale is never dated after its first return.
- Totals over time count a return on its own day, below zero where more came back
  than was sold: `salesByDay` (tiles, revenue, the customer's chart), the tax
  quarters, the register closure (by the way it was paid back), the reports'
  "returned" and "less returns" figures, and the accountant's journal (a credit
  note, or the return itself for a sale whose document was issued outside kleaf).
- Tests: `service/tests/local/sale-returns.test.ts`, `ReturnsDialog.test.tsx`,
  `desktop/e2e/returns.spec.ts`.

**A customer's statement** (`receivables.getStatement`, a read) is their account
between two days: every sale, return, payment and refund on its own day with the
balance after it, one account per currency (`customerStatement`,
`src/shared/customer-statement.ts`). With no last day it closes at what they
owe; up to a given day, what is dated later is left out. A deleted customer's can
still be read. The window prints it (`statement-document.ts`,
`StatementDialog.tsx`, from the customer's page and Receivables) in the sheet
layout. Only one up to today says "Amount due" and gives the bank account: an
earlier balance may be paid by now. It is no tax document: no number, no
validity notice.

**What stock costs.** `inventory_stock_movements` is the ledger: signed
quantity, reference, units, and `unit_cost`. A delivery's is its order line's
price after its discount and its share of the order's, without tax
(`cost_basis` "net", `deliveredCost` in `src/local/delivery-costs.ts`; shipping
is not in it); a line with no price or in another currency, and every other
movement, carries the item's typed cost at that moment. A "net" 0 was free; any
other 0, or none, is not known. Beside a typed cost, `unit_tax` keeps the tax in it
if typed costs include tax, at the rates of that moment (`keptCost` in
`local/stock.ts`, `taxInCost`), so a rate or a tax group changed later leaves past
sales alone; only a movement from before the column was there is read by today's.
What a sale cost is worked out from this ledger, oldest delivery first: nothing
else keeps it, so no writer may skip a movement, and a movement's cost changes only in `recostDeliveries`: when a partly received
order is corrected, and when the business first says whether its costs include tax
(`followFirstAnswer`: every delivery received before it is read by that answer; a
later change of the answer leaves them as they are). No order's own figures change
with it. A delivery also renews the supplier's own price on their link
(`inventory_item_suppliers.cost_price`, `supplierPrices` in `local/stock.ts`),
which an order line to them takes when it is sent without one. Tests:
`service/tests/local/delivery-prices.test.ts`, `profit-costs.test.ts`.

**Profit** (`reports.getProfit({ from, to })`, `routes/profit.ts`, a read) is
net sales less what their goods cost, all from one call: totals, by item,
customer and month. `costedLines` (`src/local/sale-costs.ts`) gives each sale
line, and each part that came back, on its own day with its cost, from the
ledger (`stockCosts`, `src/shared/stock-costs.ts`) or a sold vehicle's own. It
rounds each of them, once, so every table adds up to its tile.
- `stockCosts` is a pure replay: units out of stock are in the hands of the
  record that took them, and what comes back comes out of those hands. A movement
  says whose units it moves (`record`), which movement's very units (`of`: a
  damaged return on its way out, a transfer) and what it undoes (`undoes`, `undo`).
  Goods that left before they were entered are `short`: the next arrival is them,
  also where they went to another location or came back meanwhile.
  `costedMovements` reads that from what is stored: the movement's reference, the
  History entry a `reversal` names (its `movement_id`, or the sale's stock impacts
  before and after), and the `movementIds` a return keeps. So a writer that moves
  stock by hand logs `movementId`, and nothing guesses from what left last.
- An undone change of a sale leaves its cost as it was before; an arrival undone
  never counted: the replay leaves it out, and whoever got some of it, also at
  another location, has other goods instead. Goods sold beyond the stock there was
  count at the last cost known, else the typed one, and come back at what the
  delivery that filled them cost; goods moved before their delivery cost what it does.
- A repair's part counts no more goods than its sale line sells: what the order took
  beyond that stays with the order and is not in the profit.
- The parts of a line that came back add up to the line to the last cent: the one
  that brings the last of it back takes what the rounding of the others left.
- `customer_sale_items.other_goods` says, as the line is saved, what goods in it
  took no stock: a cost of 0 for none (a service, or all of it came from stock),
  null for one nobody knows, or the typed cost of a sold vehicle or of a repair's
  part whose stock is not counted, with the `tax` in it as `unit_tax` has it. A
  recipe, a kind of item or a cost changed later never changes a past sale; only a
  line saved before the column was there is read by today's catalog. A new writer of
  sale lines sets it.
- A cost nobody knows is never taken for nothing: those sales are `unknownNet`,
  outside `profit` and the margin. A service has no goods in it (`serviceNet`).
  A cost typed later does not repair a past sale.
- Only business-currency records are in the figures; the others are
  `otherCurrencies`. Expenses are the live ones of kind `expense` as typed, never
  orders (those are the goods), and are not taken off the profit.
- `procurement.costsIncludeTax` is the business's one answer on whether what it
  pays is typed with tax: item costs, suppliers' prices, order lines, vehicles.
  `settings.getSettings` returns the answer (null: not asked yet);
  `readSettings(db).costsIncludeTax` and the window's `useTaxSettings()` give the
  one in use, the catalog prices' until there is one. Never mix the two up: the
  first asks, the second counts.
- Window: `ProfitSection.tsx`, the Sales page's Profit tab, which shows the
  question in place of the figures until it is answered, and Settings > Costs.
  The stock item dialog and a made-in-house product's cost summary work out their
  margin without tax the same way. A closed purchase order shows the figures it
  was saved with.
Tests: `service/tests/local/profit.test.ts`, `profit-costs.test.ts` (undo,
returns, later changes, the tax answer), `profit-random.test.ts` (random histories
against a model that follows every unit; `SEEDS=1-300` tries more),
`src/shared/stock-costs.test.ts`, `ProfitSection.test.tsx`.

**Quotes** (`routes/quotes.ts`; quotes/pro-formas QUO-, lines QUI-) run on the
business file: draft, sent, then accepted or declined. A quote takes its
number in the quote series (`documentNumber`) when it is first saved. There are no share
links: the owner sends the quote themselves and records the customer's answer
with the quote's own actions. `updateQuoteStatus` takes sent and declined;
`convertToSale` accepts, saving an unpaid sale from the catalog-linked lines
with the sale save itself (`createSale` in `routes/customerSales.ts`) inside
the same write transaction, so stock, the customer's totals and the quote's
link commit together. An accepted quote returns its sale for any client
mutation id and can't be edited or deleted. A quote that leaves draft (sent,
or accepted straight away) freezes its issuer in `issuerSnapshot` with the
same `buildIssuerSnapshot` an issued invoice uses (`src/shared/business-documents.ts`);
later profile changes never touch it, and moving it back to draft clears it, so
a draft prints the live profile. A profile missing an issued document's details
(`missingIssuerDetails`, the check invoices refuse to issue on) is not frozen:
the quote keeps printing the live profile until its next move. The quote view's "For the
customer" group is `DocumentActions` with one `quoteDocument`
(`src/features/quotes/quote-document.ts`: the business file's quote title in the
quote's language, else the interface's, with the quote's number, business
profile, customer, lines, totals, validity, the draft's subject and body; see
"Printed documents" below). Nothing is sent. Tests:
`service/tests/local/quotes.test.ts`, `src/features/quotes/quote-document.test.ts`, `src/components/documents/quote-pdf.test.tsx`
and the quote case in `desktop/e2e/offline.spec.ts`.

**Printed documents** (`src/components/documents/`). Every document the
owner prints, saves or mails is a `PrintedDocument` view model
(`src/lib/printed-document.ts`): a `sheet` (invoice, receipt, credit note,
delivery note, quote), a `letter` (appointment confirmation, payment
reminder) or `labels` (an item's, copies and all). One builder per kind makes
it and also answers the list, menu and metric questions for that kind: `invoiceDocument` with
`invoiceDisplayNumber`, `isDraftInvoice`, `isCancelledInvoice`,
`invoiceCurrency` and `invoiceEmailDraft` (`src/features/invoicing/invoice-document.ts`),
`quoteDocument` with `quoteDisplayNumber`, `repairEstimate` and `jobCard`
(`src/features/vehicles/repair-order-documents.ts`), `appointmentConfirmation`,
`reminderDocument`. One layout (`DocumentLayout`, `document-layout.tsx`)
draws a view model through two adapters: `DocumentSheet` (HTML, the preview,
the dialogs and the print sheet) and `DocumentPdf` / `renderDocumentPdf`
(react-pdf), so the preview, the printout and the PDF never drift. A line and the
foot (`wrap={false}`) stay whole on one page; one taller than a page goes on to
the next, in the PDF through `Whole` (`DocumentPdf.tsx`), never react-pdf's own
`wrap={false}`, which cuts it off. A label is
its own page (`LABEL` in `paper.ts`, `@page kleaf-label` in `documents.css`; all
else is A4), pure black, and its bars are one SVG path on a grid of 0.25 mm, two
dots at 203 dpi: never boxes, which the window rounds to whole pixels. Colours
and sizes are `PAPER` / `PAPER_STYLES` (`paper.ts`, in pt; the accent is the
light `--accent` token, `paper.test.ts` checks it); the font is Noto Sans,
registered for PDFs once in `pdf-fonts.ts` and for the sheet in `documents.css`.
It has no minus sign (U+2212), so `pdf-fonts.ts` also exports the one PDF `Text`,
which draws an en dash for it (eslint refuses `Font` and `Text` from
`@react-pdf/renderer` anywhere else).
`DocumentActions` (or `useDocumentActions` where a list row needs the
actions) is the one Save PDF (a download, so the native save dialog), Email
draft (`kleafDesktop.emailDraft`: the shell saves the PDF, opens a `mailto:`
draft and reveals the file) and Print (the document alone on the
`kleaf-print-only` sheet). A document's language is `documentLanguage`
(`src/shared/document-wording.ts`): the document's own if it is one of the
six, else the interface language in the window (in the service, the
business country's first language, `readSettings(db).documentLanguage`),
else English. Tests read PDFs back with `src/test/pdf-text.ts` (text
through each font's ToUnicode table, the fonts used and any missing-glyph
boxes) after `src/test/pdf-fonts.ts` points the fonts at `public/fonts/`.

**Business documents and document series** (spec stories 13, 14, 66-69, 75
and 80). A business document is one of five kinds (`DOCUMENT_KINDS` in
`src/shared/business-documents.ts`): invoice, receipt, credit note, delivery
note and quote/pro-forma; the web era's eight Greek kinds and fixed series
(`TIM`, `ALP`, …) are gone. What a kind can do (priced, payable, creditable,
tracks delivery, its sign in the books) is `DOCUMENT_KIND_TRAITS` in the same
file, read through `documentKindTraits(kind)` by the service guards, the
accountant export, the report SQL, the actions menu, the payment details and
the document builder; never compare kind literals for a capability. Each kind
numbers from its own document series: the owner's prefix and an optional
yearly restart, kept in settings `documentSeries` (`settings.getSettings`
returns all five, defaults `INV`, `RCT`, `CRN`, `DLN`, `QUO`;
`settings.saveDocumentSeries({ kind, prefix, yearlyReset })` changes one,
from the next number on; Settings > Document series). `allocateDocumentNumber`
(`routes/documentSeries.ts`) takes the next number in the caller's write
transaction from `invoice_sequences`, one row per series key (`invoice`, or
`invoice/2026` while it restarts yearly, the year of the document's business
date): `INV-00042`, or `INV-2026-00042`. Titles are the business file's
`documentTitles` (the country preset's, edited with
`updateCountrySettings`) in
the document's language, else English: no handler or template carries a
title. Tests: `service/tests/local/document-series.test.ts`,
`business-documents.test.ts`, `src/features/settings/DocumentSeriesSettingsCard.test.tsx`.

**Non-fiscal documents** (spec stories 70-72). The business file's
`documentValidity` setting alone decides what a document says about its
validity (`documentNotice` in `src/shared/business-documents.ts`; no code
looks at the country): where `requiresCertifiedChannel` is true (Greece and
the other presets whose tax documents need certified software or an online
channel), every business document is non-fiscal and carries the notice,
whatever its `on`; where it is false, documents are ordinary with none; where
it is null (Other), the neutral notice while `notice.on`, which Settings >
Notice on documents turns off (`switchDocumentNotice`, through
`settings.updateCountrySettings`). A setting whose flag is not false and has no
wording is refused. Each document keeps the notice it was issued with in its
`notice` (`{ nonFiscal, text }` by language, or null): invoices, receipts,
credit notes and delivery notes take it when issued (a draft shows the one it
would get and takes it again on issue), a quote when first saved.
`noticeText` prints a non-fiscal notice in every language it has (the Greek
one bilingual, "ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ / NOT A TAX DOCUMENT") and the
neutral one in the document's language, else English: on top of every page of
every printed sheet, in the PDF, the preview and the printout. Tests: `service/tests/local/non-fiscal-documents.test.ts`,
`src/components/documents/document-notice.test.tsx`, the preset cases in
`invoice-no-fiscal-marks.test.tsx`, `src/features/settings/DocumentNoticeSettingsCard.test.tsx` and the invoice
case in `desktop/e2e/offline.spec.ts`.

**Invoices and credit notes** (`routes/invoices.ts`, INV-, spec stories 76-79,
83 and 94) run on the business file: a customer sale's invoice or receipt
(`createCustomerSaleInvoice`: the customer's type picks it, a business
customer's an invoice, unless the owner passes `kind`; the Sales page's
dialog pre-selects it and lets the owner switch), a credit note against an
issued one (`createCreditNote`: it copies the original's lines, totals and
customer and references it by `relatedInvoiceId`; one per document, or one
per return of its sale with `returnId`; never for a credit note, a delivery note, a draft or a cancelled document), a
delivery note with its status (`createDeliveryNote`, `updateDeliveryStatus`),
the document language and removal. A document (and a quote, by its
`language`) is in any of the interface's six languages; its fixed wording,
from the labels it snapshots to the PDF, print, email-draft and reminder
templates, is `src/shared/document-wording.ts`, one block per language, and
nothing else hard-codes a language. Every customer letter words itself from
there too, never with the window's `t()`: the appointment confirmation takes a
`language` (the interface's by default) and reads `appointment` and
`email.greeting`. The total in words is `amountInWords` there, from
`numberWords` (`src/shared/number-words.ts`, every document language) and each
language's `amountWords` (its "and" and minor-unit names by currency). Each create takes `draft: true` to save the document
unnumbered with no issuer details, whatever the business profile holds;
`invoices.issueInvoice` issues a draft.

**A sale has one live invoice or receipt**, whether it is made from the sale or
from the repair, rental or listing that recorded it (`src/local/sale-documents.ts`,
`sourceInvoice` in `routes/invoices.ts`). Both make the same document
(`saleDocument`): the sale as it stands now, in the words and with the details of
that record, and what the person chose over it. Once it has a number, making
another gives it back with `existed`, and the window says that the sale already
has it. A draft that waits gives way to what the person makes, issued or a draft
again; an agent is given it back. `issueInvoice` refuses a draft whose sale has a
numbered document, and undoing a removal is refused while the sale has another.
Files from 1.0.4 may hold two of one sale: they keep both, and a test that needs
two seeds them (`seedSecondDocument`). A draft is a copy, so `issueInvoice` also
refuses one whose sale was deleted, or that copied what has changed since. What it
copied is in its `draftedFrom` (`takenFrom`: date, payment method, kind, notes,
the customer but the phone, every line, the record's details; not what the person
chose instead), which no invoice call returns and History never shows; a return since does not count, and a payment
only by its method. Tax documents recorded against a draft that is gone go to the
document the sale has (`handOverRecords`). Tests:
`service/tests/local/invoice-drafts.test.ts`.

Issuing (a create without `draft`, or
`issueInvoice`) needs the business profile's company name, address, city,
postal code and, where the business country has a tax-ID format, tax ID, and
is refused otherwise with `BUSINESS_PROFILE_INCOMPLETE` (`details.missing`,
named in the window's toast with a way to the business profile); it numbers
the document in its kind's series and copies the issuer details onto it
(`issuerSnapshot`, `buildIssuerSnapshot` in `src/shared/business-documents.ts`),
which later profile changes never touch. Undoing an issue
in History cancels the document, keeping its number. The business file keeps
document numbers unique per series and one live document per source, so a
repeated client mutation id or sale returns the document it issued and uses
no new number. A repair order's invoice (`createRepairOrderInvoice`) is
issued with the order's sale in the same write transaction (see "Vehicles,
repair orders and the vehicle check-in log" below), and so are a vehicle sale's
and a rental's (see "Rental agreements and vehicle sales listings"). The
window issues all of these through one dialog, `InvoiceDraftDialog`
(`features/invoicing/`): the source's own fields as children, then
language, issue and due dates, notes, the payment method when the source
has one (its default is `SOURCE_PAYMENT_METHOD`,
`src/shared/business-documents.ts`, which the service uses too), Save draft
and hold to issue; the issued document shows as a `DocumentSheet`. Nothing is
emailed: the Invoicing page's Save PDF, Email draft (a draft naming the
document, `invoiceEmailDraft`, in its language) and Print are
`useDocumentActions` on `invoiceDocument` (see "Printed documents"). Tests:
`service/tests/local/invoices.test.ts`, `src/features/invoicing/invoice-pdf-scripts.test.tsx` and the invoice case in
`desktop/e2e/offline.spec.ts`.

**Recorded fiscal documents** (`routes/fiscalDocuments.ts`, FDC-, spec stories
73 and 74). The app transmits nothing to a tax authority: the myDATA layer
(submit, cancel, credentials, transmission records and the invoice's
transmission fields) is deleted. Instead the owner records a tax document
issued elsewhere, through the tax authority's app, a provider or a fiscal
device, by its `channel` (`authority_app`, `provider`, `fiscal_device`),
`documentNumber` and `authorityMark`, against exactly one sale (`saleId`) or
business document (`invoiceId`), both foreign keys by public id
(`fiscalDocuments.upsertFiscalDocument`, `deleteFiscalDocument`,
`listFiscalDocuments({ saleId? , invoiceId? })`). An edit keeps what the
record covers. Records are in History (`fiscal_document`) and undo there, and
undoing a sale's recording waits while one covers it. The window
(`FiscalDocumentsDialog`, from the Sales and Invoicing rows) labels every
record "Entered by you, not verified", and no wording says a tax authority
confirmed it. The app's own business documents never print an authority mark,
a QR code of any kind or a fiscal document-type code (`mydataDocType`, which
new documents no longer store, is never printed); a payable document prints
the business's bank account (Settings > Bank account) and its RF payment
reference as text (`documentPayment`, `src/features/invoicing/payment-details.ts`): `renderDocumentPdf` makes the PDF the
Invoicing page saves and emails, and Print shows the same document on the
print sheet (`DocumentSheet`). Tests:
`service/tests/local/fiscal-documents.test.ts`,
`src/features/invoicing/FiscalDocumentsDialog.test.tsx`,
`src/features/invoicing/invoice-no-fiscal-marks.test.tsx` and
`desktop/e2e/fiscal-documents.spec.ts`.

**The accountant export** (`routes/accountant.ts`, spec stories 65, 81 and
82). `accountant.getExport({ from, to })` is a read that returns a period's
sales journal, expenses journal, tax summary and staff hours as rows; the
window writes them into CSV files (`accountantCsvFiles` in
`src/features/invoicing/accountant-export.ts`) with the comma or semicolon separator and dot
or comma decimal the owner picks in `AccountantExportDialog` (it starts with
the computer's number format) and saves each one as a download, so through a
native save dialog. Nothing is emailed. The sales journal holds issued
business documents (drafts, cancelled documents and delivery notes stay out;
credit notes count negative), each with the recorded fiscal documents
covering it or its sale, under headings saying the owner entered them and
nothing verified them; a sale with a recorded fiscal document and no
business document is a row of its own, in the sale's currency. Nothing the
web era's transmission stored (the document-type code, its mark) is read.
Expenses take the business currency when they name none, and the tax summary
is one block per currency: no total adds two currencies together. Every CSV
the app writes goes through `buildCsvContent` (`src/lib/csv-export.ts`),
which writes numbers plain (a negative credit-note amount too) and puts an
apostrophe before a text cell that begins with `=`, `+`, `-`, `@`, a tab or a
carriage return, so a spreadsheet never runs it as a formula. Tests:
`service/tests/local/accountant-export.test.ts`, the accountant cases in
`currency-never-mixed.test.ts` and `shifts.test.ts`,
`src/features/invoicing/accountant-export.test.ts`, `src/features/invoicing/accountant-export-routing.test.tsx`
and `src/lib/csv-export.test.ts`.

**Register closures** (`routes/registerClosures.ts`, RCL-, spec story 96) run
on the business file: each location closes its register once a day, declaring
its cash and card takings and the counted drawer. A live closure per date per
location is the rule (the handler's check and a partial unique index); a
second one is refused with 409 "A register closure already exists for this
date and location", and so is an undo in History that would bring one back. A
closure without a location takes the default one. `listRegisterClosures` and
the page's read (`pageData.getRegisterClosurePageData`, with the opening float,
business currency and totals) reconcile against the cash and card payments
customers made that day (`paidOn`), whichever day their sale was: a
date with one closure checks it against the day's totals and expected cash, a
date with several checks the day's declared totals and each drawer's own
arithmetic. Payments carry no location, so with several live locations a day
reconciles against them only once every location has closed it; before
that each drawer is checked against its own arithmetic, and the closure dialog
hides the expected figures (`reconcilesBusinessWide` in
`src/shared/register-closure.ts`, used by the service and the dialog).
Suggestions are the dates with such payments and no closure at all. A bank
transfer or another payment never passes through a register, and what the
business pays its suppliers is not counted.
Closures are on the Register closure calendar and are the dashboard's daily
takings. Tests:
`service/tests/local/register-closures.test.ts`, the closure case in
`calendar.test.ts` and `desktop/e2e/register-closures.spec.ts`.

**Accommodation bookings** (`routes/bookings.ts`, BKG-, spec story 108) run
on the business file: the guest (country and phone normalised, an unknown
country refused), the stay, its nights and guests, what the guest paid, the
fees, the host's earnings and one per-stay tourist or city tax
(`touristTax`, the Greek climate fee before), each stored as given and
rounded to the cent; a booking that names no currency takes the business
currency, and one that names no platform keeps its own or is `direct`
(`DEFAULT_BOOKING_PLATFORM`), so a booking's read saves back as it is. The accommodation page's read is `pageData.getAccommodationPageData`
(the live bookings, latest check-in first, with the total and confirmed
counts), and the Accommodation calendar shows each stay from check-in to
check-out. The window names the tax with the business file's `touristTax`
wording in the interface language (Greece: the climate resilience fee), else
the neutral "Tourist or city tax" (`useTouristTaxLabel`). The retired
platform integrations' tables (accommodation config, tax and myDATA
submissions, platform credentials, sync logs, webhooks, webhook events,
processed emails, booking documents) are not in the business file, so a
deletion touches only the booking; the myDATA submission flags and their
delete guard went with them. Bookings are in History and undo there. Tests:
`service/tests/local/bookings.test.ts`, the booking case in `calendar.test.ts`,
`src/features/accommodation/BookingDialog.test.tsx`
and `desktop/e2e/bookings.spec.ts`.

**The dashboard and Needs attention** (`routes/pageData.ts`,
`routes/reminders.ts`, spec stories 110-111) run on the business file.
`pageData.getDashboardPageData` reads the Expenses tab's suppliers and
expenses (each with its currency, the business currency when it names none),
the register closures as each day's takings and the settings, and totals
today, this month and all time on the business date. No figure is added
across currencies: `unpaidAmounts` and the sales figures are one total per
currency (`CurrencyTotal[]`), as are the Sales page's revenue, average and
quarters of tax and the Register closure page's totals.
`reminders.listReminders` computes Needs attention when it is read, by
category: low stock (`low_stock`), unpaid sales from 7 days before their issued
invoice's due date, or after 30 days without one (`receivable`), unpaid bills
from 7 days before their due date, or at once without one (`bill_due`),
appointments within 2 days (`appointment`),
recurring expenses and sales due within 7 days (`recurring_due`, `recurring_sale`), lots with stock left
that expire within 30 days or have expired (`expiring_lot`, the record being
their item) and open leads whose follow-up is today or earlier (`follow_up`).
The 7 days are one rule (`isDueSoon`, `src/shared/balances.ts`), and a sale or
bill is late from the day after its due date (`isOverdue`): `meta.overdue` says
so, as a warning. A bill without a due date has no `meta`; rows a version up to
1.0.4 recorded have no `overdue` either, and read as a late sale or an unpaid bill.
Nothing runs on a timer and nothing is emailed: the scheduled report emails,
alert digests, their settings and their cron entry point are gone. The
card opens an expiring lot's item with its lot register
(`/operations/inventory?lots=<ITM->`), a due follow-up's lead to edit
(`/operations/crm?lead=<LED->`) and an overdue sale's customer. After the
first unlock of a run the desktop shell shows one OS notification saying how
many items need attention (`desktop/attention-notice.ts`), none when the list
is empty, and none for later unlocks. Tests:
`service/tests/local/dashboard.test.ts`, `needs-attention.test.ts`,
`src/features/dashboard/NeedsAttentionCard.test.tsx`,
`desktop/attention-notice.test.ts` and `desktop/e2e/dashboard.spec.ts`. Each
reminder is data only: its category, the record's own `name` when it has one
(an item, a customer, a bill's supplier, an expense, a lead, an appointment's
customer), the record id, `amount`, `date`, `meta` (an appointment's type), and
its `link` (where it is resolved, see "Links" below), which the card opens and
the notification center keeps. It carries no text: the window words the title
and the detail line (`formatAttentionTitle`/`formatAttentionDetail`,
`src/lib/attention-detail.ts`; a record with no name of its own is named as
lists name it: the walk-in customer, the appointment's type), and an attention
notification stores no title of its own.
`AttentionFacts` (`src/shared/vocabularies.ts`) is a union by category, so
each category's `meta` is typed (a lot's `expired`, stock's `stock` and
`min`); the detail line and the notification keys narrow on the category.

**Links** (`src/shared/links.ts`): where a toast, a notification, a Needs
attention item or a calendar event leads is a `Link`, `{ to, id? }`: a target
(`LINK_TARGETS`: a page, a tab of Vehicles, or a record for `customer`,
`supplier`, `vehicle`, `invoice`, `lead` and `lots`) and the record's public
id. The service and the business file hold only links, never an in-app route,
a label or a colour; `resolveLink` in `src/lib/toast-actions.ts` is the one
place that turns a link into its route (built with `modulePath`/`recordPath`
from the module registry) and button label (an English key), and
`toastLinks` builds the toast actions from it. A new place to lead to is a new
target there, never a route string in a handler.

**Notifications** (`routes/notifications.ts`, table `notifications`, migration
`0036_notifications`) are the notification center's history in the business
file: every toast shown, the update alert and each new Needs attention item,
for that business only. They are not business records: no History entry, no
version, no public id, and they never reach `localStorage`, IndexedDB or a
file outside the business file. A row has `source` (`toast`, `update` or
`attention`), `kind` (`success`, `error`, `warning`, `info`), `title`, `body`,
`actions` (links only, see "Links"; a live-only callback such as Undo is
never stored), `attention` (an attention row's
reminder: category, record, amount, date, meta, so the window words it in its
language), `readAt`, `dismissedAt` and `dedupeKey` (unique per business when
set). Reads: `notifications.list` (the shown rows, newest first) and
`notifications.unreadCount` (`{ count }`). Writes, each with its receipt:
`notifications.record` (`source` `toast` or `update`; with a `dedupeKey`
already recorded it leaves that row unchanged; it returns `{ id }` only, so
its receipt keeps no notification text), `notifications.markRead` (one
`id`, or all), `notifications.dismiss` (one `id`), `notifications.clear` (all)
and `notifications.syncAttention`, which records each Needs attention item not
recorded yet under `attention:<category>:<record>:<condition>` (low or out of
stock; a sale due or overdue; a bill due, overdue, or unpaid when it has no due
date; the appointment's or follow-up's date; the recurring
expense's or sale's due date and due or overdue; a lot expiring or expired; never reword
one that shipped, or every such item is announced again) with its
reminder's link (its `body` is empty: the window words the detail). An item that no longer applies gives up its key, so it is
recorded again if it comes back; dismissing or clearing only hides a row, so a
dismissed item that still applies is not recorded again. Retention: every
record keeps the newest 1000 rows of the last 90 days
(`NOTIFICATION_RETENTION`), except a Needs attention row that still holds its
key: it stays while the item applies, or the next sync would record it
again. Client: `src/lib/notifications-storage.ts`; every toast is recorded by `toast()` itself (`lib/toast.ts`: fire and forget,
only while the toast viewport is connected, which is only while a business file
is open and unlocked), the update alert as `source: "update"` with
`dedupeKey: "update:<version>"` (its kept action is the `about` link, which
opens Settings on its About section; Restart to update is the live toast's
only). Needs attention is recorded silently by
`useAttentionSync` (in `Layout`): it reads the dashboard's
`reminders.listReminders` query and calls `syncAttention` when it first loads
after unlock and whenever it changes (structural sharing keeps `data` the same
object otherwise), so a change in any window re-syncs it and nothing polls;
the bell's count shows what is new, no toast does. The window shows the
history in the notification center (`components/notifications/
NotificationCenter.tsx`, opened by the bell; see `DESIGN.md`, "The shell").
Tests: `service/tests/local/notifications.test.ts`, the notification case in
`upgrades.test.ts`, `src/lib/query-client.test.ts`,
`src/components/notifications/NotificationCenter.test.tsx` and
`desktop/e2e/notifications.spec.ts` (a toast survives lock and restart; an
action, Mark all read and Clear all; the sample business's overdue sale is
recorded once across unlocks).

Staff members (`personnel.*`, PER-) and their worked shifts (`shifts.*`, WSH-)
run on the business file. A staff member is an ordinary record and grants no
access. Working hours, bookable services and per-service overrides are JSON
text. The official job title (an ESCO occupation) is optional and stored only as
its ESCO code (`officialTitleCode`, checked against the dataset); its URI,
English and Greek labels and ISCO code and group are read on every response
from `src/shared/official-job-titles.ts`, never stored. A save without one
clears it. Shift hours are computed on
save (`computeShiftHours`). Both log to History as `personnel` and `work_shift`.
Undoing a staff member's creation waits until no shift, appointment, repair order or job hours name them. Deleting one is refused while they have an upcoming appointment or hours recorded on a job (set their status to Offboarded instead); a cascade delete takes them off open repair orders (closed ones and worked shifts keep naming them) and deletes their availability entries. The
accountant export lists the period's shifts. Tests:
`service/tests/local/staff.test.ts`, `service/tests/local/shifts.test.ts`.

**Calendar and CRM** (`routes/calendar.ts`, `routes/crm.ts`). Custom events
(`CAL-`, with recurrence expanded into occurrences by `listCalendarPageData`;
a recurring master is not editable) sit on a built-in calendar (one per module
the projection shows, plus Custom events: `BUILT_IN_CALENDARS` in
`src/shared/calendar.ts`, with its colour; its id is the module's id, so the
window titles it with that module's label; add one only with the records it
shows, and a new record source to the `CalendarRecordTable` type) or a local
calendar (`CLS-`: title, colour, shown by default). `calendar.upsertCalendar`
and `calendar.deleteCalendar` edit local calendars, and an event saved with
`newCalendarTitle` creates one (the app instead creates a calendar first, from
the event dialog's "New calendar" sidecar); a local calendar with live events refuses
deletion (`DELETE_BLOCKED`). The projection shows records only from modules
on the business file (customers, sales, register closures, appointments,
bookings, rentals and sales listings so far). An operation event carries
data only: `label` (its kind, an English key such as `Sale` or `Rental`),
`title` (the record's name) and `link` (see "Links"); the window words
`label · title` (`withEventTitle` in `src/features/calendar/calendar-events.ts`). Leads (`LED-`) move through new,
contacted, offer, won and lost, each stage change logged as a lead activity
(`LDA-`); `crm.convertLead` creates one customer in the business country
(none for Other; a repeated conversion returns it) and `crm.listDueFollowUps({ onOrBefore })` lists open leads due
by that day, soonest first. Events, local calendars, leads and lead
activities are in History and undo there. The calendar file export
(`src/features/calendar/calendar-export.ts`) is a browser-style download, so it goes
through the native save dialog. Tests: `service/tests/local/calendar.test.ts`,
`crm.test.ts`, `desktop/e2e/calendar-crm.spec.ts`.

**Appointments on the internal schedule** (`routes/serviceAppointments.ts`,
`src/shared/schedule.ts`, which the schedule view uses too). There is no public booking page: the owner books customers
(APT-) into staff members' free slots. `serviceAppointments.getAvailableSlots`
(`{ staffId, serviceId?, durationMinutes?, from?, to? }`, business dates)
runs the slot engine: the staff member's working hours (the schedule's opening
hours as fallback) on the slot grid, minus business closures, their time off,
breaks, live appointments and anything already past in the business
time zone. The rules (`settings.data.schedule`: slot length, buffer,
back-to-back off/on/only, anchoring on the clock or the shift start, duration
rounding, opening hours and closures) are saved by
`settings.updateScheduleSettings`; the one business time zone is
`settings.updateTimeZone`'s. Double-booking (an overlap, or two appointments closer than the
business buffer, by the shared `clashes` rule the slot finder and the grid
use) is refused by `assertStaffSlotFree` (`src/local/staffSlots.ts`), run inside the write
transaction by every write that leaves an appointment active, History undo
included (`SLOT_TAKEN`); cancelled, no-show and deleted appointments free their
time. An appointment lasts from its start to its end and is always saved with
both: a `scheduledEnd` that is sent decides `durationMinutes`, else the minutes
that are sent (then the length it had with the same service, then the service's)
decide the end. Staff availability is ONE model, `staffAvailability.*` (SAV-,
`routes/staffAvailability.ts`): an entry is time off (`kind: "off"`, all day
or hours, once over a span of days or repeating) or special hours
(`kind: "hours"`, which replace the weekly hours and break on the days it
covers) for several staff members (`personnelIds`) or for everyone
(`everyone`, staff hired later included); editing or deleting it changes it
for all of them, and `availabilityFor` is the one test of whom it covers.
Deleting a staff member takes the entries for them alone (a list `EntityRef`
in the History registry); shared ones stay. Time off over booked appointments
is allowed: `staffAvailability.listOverlappingAppointments` lists them for the
dialog's warning before the save, and the save still goes ahead. The entry has
a `recurrence` in the calendar's vocabulary
(`src/shared/recurrence.ts`: frequency, interval, weekdays, until or count,
limits in `RECURRENCE_LIMITS`). Weekly hours stay on the staff member
(`personnel.workingHours`, ISO weekday keys `WEEKDAY_KEYS` only, refused
otherwise). A day's hours have ONE shape, `DayHours` (`open`, `from`, `to`,
optional `breakFrom`/`breakTo`), for the business's opening hours and a staff
member's alike, and ONE parser, `readDayHours`/`readWeek`: a day a staff member
has not set follows the business's hours, in the editor and in `staffDay`. `staffDay`
(`src/shared/schedule.ts`) is THE reading of a staff member's day: the slot
engine, the `STAFF_CLOSED` refusal (an appointment inside time off) and the
schedule grid all go through it; never read hours, breaks or time off another
way, and never block time with a fake appointment. `slotStarts` (same file) is
THE list of booking start times (the slot grid from the anchor, plus starts
right after a booking and the buffer when back-to-back allows), used by
`getAvailableSlots` and by the grid's drag and quick-create; `slotIsFree` /
`clashes` then decide a clash. A break or time off is not a booking: it keeps
no buffer and gives no back-to-back start. Appointments create no
repair order, stock movement, sale or invoice; only
`serviceAppointments.convertAppointmentToRepairOrder` makes one: a new order
(an estimate, `DEFAULT_REPAIR_ORDER_STATUS`) for the appointment's vehicle and customer, at its location (else the
vehicle's), and the appointment moves to in progress. Repeating it returns that
order. The confirmation for the customer is a letter built in the window
(`src/features/appointments/appointment-confirmation.ts`) with `DocumentActions` (see "Printed
documents"). Nothing is emailed. Tests:
`service/tests/local/appointments.test.ts`
and the confirmation case in `desktop/e2e/offline.spec.ts`.

**Vehicles, repair orders and the vehicle check-in log** (`routes/vehicles.ts`,
`routes/repairOrders.ts`, `routes/checkInLog.ts`; VEH-, ROR- with lines ROI-,
VCI-; spec stories 104-106) run on the business file, with the Vehicles page's
read (`pageData.getVehiclesPageData`, rentals and sales listings included); a
vehicle's own page reads `pageData.getVehicleDetailPageData({ id })`, that
vehicle with its own records and the customers they name. A
vehicle change writes the vehicle alone. A repair order or converted appointment without a location takes the
vehicle's. Completing an order (`completeRepairOrder`) takes each part line out
of stock once, an `out` movement referencing the order (serials FIFO, lots
FEFO), and marks the line consumed; an edit keeps a consumed line consumed.
Invoicing (`invoices.createRepairOrderInvoice`, the one way, which makes the
document too, from the window's `InvoiceDraftDialog`) records the
order's sale and takes nothing out again. The order side is
`invoiceRepairOrder` in `routes/repairOrders.ts`: an open order is completed on
the way (its parts leave stock, the vehicle leaves the check-in log), a
cancelled one is refused until it is reopened. A repeated client mutation id, or a second request,
issues no second sale, invoice or movement. Its document shows the sale as it stands now, like a rental's. **The estimate is the order
itself**, never a quote: `RepairOrderPrintDialog` prints an open order through
`quoteDocument` under its own name and code, with the vehicle, the validity
notice and a line to sign, as it is saved now. Moving it to approved is the
customer's yes: `acceptedAt` and `acceptedTotal` take the day and the order's
total (`acceptanceAfter` in `src/shared/vocabularies.ts`, which the dialog reads
too); draft and estimate clear them and any other status or edit keeps them, so
the dialog warns once the order comes to more, says how to record a new yes, and
refuses nothing. Moving it to approved again accepts the new total, on an
approved order too (`updateRepairOrderStatus`; an edit only sends its status
along, so it keeps the old total). An undone status takes the two along
(`alongside`). The same dialog
prints any order but a cancelled one as the workshop's **job card** (`jobCard`):
complaint, diagnosis and recommendation as rows, then the lines with a column
left blank to write the hours in and the job hours recorded so far. It shows no
price, carries no notice and its email draft names nobody. An order opens on
its estimate until the customer accepts it, then on the card. The vehicle check-in log records a
vehicle's arrival and departure and never transmits anything (it replaced the
Greek digital client registry, whose submission is deleted): while the
automatic-entries setting is on (`settings.vehicleCheckInLog.autoEntries`,
seeded from the country preset's `modules.vehicleCheckInLog`, on for Greece
only, changed with `settings.updateCountrySettings`), a repair order (converted
appointments included) or a rental agreement keeps one entry open while it holds
the vehicle: an open repair order, a rental on rent (active or overdue; a
reserved one has not left yet). One rule (`service/src/local/checkIns.ts`, run
through `followCheckIn` by every status write and by History undo through the
descriptors' `recheck`) closes the entry when the record lets the vehicle go
(completed, invoiced, returned, cancelled) and reopens it when the record is
reopened; walk-ins are added, closed and deleted by hand
(`checkInLog.addEntry`, `closeEntry`, `deleteEntry`). History undo of a repair
order's edit puts its lines back (`snapshotLines` on its ENTITY_REGISTRY entry,
`src/local/activity.ts`); undoing its creation takes its automatic check-in entry
with it, while deleting the order keeps the entry (the log is a register); a completed
or invoiced order is not undone. Tests: `service/tests/local/vehicles.test.ts`,
`repair-orders.test.ts`, `check-in-log.test.ts`, `vehicle-history.test.ts`
and `desktop/e2e/vehicles.spec.ts`.

**Job hours** (`routes/jobHours.ts`; JHR-, table `job_hours`) are what each
staff member worked on a repair order, by day: `repairOrders.listJobHours` (by
order, person or period), `upsertJobHours`, `deleteJobHours`. They change no
price, tax, stock or version of the order, whose labour lines say what is
billed, and they are not shifts: never add them to the accountant's hours or to
profit. An invoiced order takes them too, a cancelled one does not. They go
with their deleted order and come back with it, and hold the undo of its
creation until they are deleted; History logs them as `job_hours`. No undo
gives hours back to a deleted staff member, whether it is of the hours, their
order or its vehicle: it is refused until that person's deletion is undone
(`assertWorkersOnFile`, run by both `recheck`s in `src/local/activity.ts`). An
agent is told when it dated them ahead. Window: the Vehicles page's Job hours
tab (`JobHoursTab`: a period, a person filter, the sum of the rows shown) and
an order's own from its row's menu, worked against billed (`JobHoursDialog`
with `order`), one table for both (`JobHoursTable`). A new entry is for its
order's technician until somebody is picked. Tests:
`service/tests/local/job-hours.test.ts`,
`src/features/vehicles/JobHours.test.tsx` and `desktop/e2e/job-hours.spec.ts`.

**Rental agreements and vehicle sales listings** (`routes/rentalAgreements.ts`,
`routes/vehicleSalesListings.ts`; RNT-, VSL-; groundwork for spec story 107)
run on the business file. A rental rents a rental-fleet vehicle to a customer
by the day (its total is the days, rounded up, times the daily rate:
`rentalDays` in `src/shared/business-dates.ts`; one returned late is charged
the days it was out unless a final amount is given). Its check-in entry opens
when it goes on rent, not when it is reserved, under the automatic-entries
setting. Closing it (`invoices.createVehicleRentalInvoice`, the one way, which makes
the document too, from the window's "Close rental" `InvoiceDraftDialog`,
through `returnRental`) records its customer sale, the return mileage and the
rental completed and paid, and closes the check-in entry. A listing offers a
dealer-stock vehicle for sale; marking it sold (`invoices.createVehicleSaleInvoice`, the one
way, from the window's "Mark as sold" `InvoiceDraftDialog`, through
`sellListing`) records the
sale and makes the vehicle the buyer's. A rental with a sale or a listing with
a sale is closed or sold once: a repeated client mutation id, or a second
request, records no second sale, invoice or document number. Their invoices are
an invoice or a receipt by the customer's type, taxed by the tax engine like
every document, and show the recorded sale as it stands: a corrected sale's
customer, date, payment, price and added lines (`saleDocument` in
`routes/invoices.ts`). Listing and rental CRUD
creates no repair order, appointment or stock movement. A vehicle with a
reserved, active or overdue rental or an unsold listing refuses deletion
(manual blockers); a completed rental or sold listing can't be deleted, so it
never blocks. Changes are in History (closing and selling too) and undo there
until the rental is completed or the listing sold; undoing a rental's creation
takes its check-in entry with it (deleting the rental keeps it). The Vehicles calendar shows a rental from
pickup to return and a listing's acquired, listed and sold dates. Tests:
`service/tests/local/listings-rentals.test.ts`, the rental and listing case in
`calendar.test.ts` and
`desktop/e2e/rentals-listings.spec.ts`.

**Double bookings** (`src/shared/double-bookings.ts`) are told, never refused
(a staff member's appointments apart, which `assertStaffSlotFree` refuses): two
rentals of one vehicle, a rental of a vehicle with an open repair order (it
holds its vehicle from the day it was opened, with no known end) and an order
for one that is out on rental or has an open order already, two stays on the same
nights in one place (two with no place named are in the same one), two shifts of
one person, and two appointments at once for one vehicle or in one bay
(`bayLabel` by `searchKey`, at one location), or for a vehicle out on rental.
One may start as the other ends, to the minute where both have an hour; a rental
that is late and still out counts through the end of today. The rules answer with
the records, and each side words its own: the rental, repair order, stay, shift
and appointment dialogs in a `FieldWarning` as the dates are picked
(`clashList` in `src/lib/double-bookings.ts`, `vehicleClashText` in
`src/features/vehicles/vehicle-clashes.ts`), an agent in the notes of its change
(`agent-notes.ts`; an appointment's say nothing of the vehicle, the bay or its rentals). A
dialog reads the lists only while it is open and not saving, or the record just
saved would show as a clash with itself. A status menu and a drag on the
schedule show no warning. Tests: `src/shared/double-bookings.test.ts`,
`src/features/vehicles/vehicle-clashes.test.tsx`, a case in each of the other
dialogs' tests and in `agent-notes.test.ts`.

**Agent access** (spec stories 125-137, ADR-0005). An AI agent the person runs
reads the open business file through the local connector, never through
anything in the product itself:
- *Agent grants* (`routes/agentGrants.ts`, AGT-): `agentGrants.createGrant`
  takes the agent's name and returns the grant with its token (`kleaf_` plus 43
  base64url characters) this once; the business file keeps only its SHA-256,
  and a replayed client mutation id returns the grant without it.
  `revokeGrant` cuts the agent off at its next call; `listGrants` lists the
  live ones with `clientLabel`, what the agent's client last reported about
  itself this run, a display label only, held in the service's memory (an
  agent's read writes nothing to the business file), and with `connected`,
  whether a bridge holding that grant's token is attached to the connector
  this moment (`agentConnected` in `service.ts` counts them by token hash and
  announces an `agents` change when one attaches or leaves; the window
  then refetches the grants list). Grants are access settings, not in History.
  The top bar's `AgentConnectionIndicator` (`src/features/settings/`), a
  ghost label with a status light right of the search, reads that list and
  the connector's switch: "MCP off" (grey), "MCP ready" (amber, listening
  with nobody attached), or "MCP:" and the names of the agents attached
  (green). It is absent until the connector is
  on or a grant exists, and opens Settings > Agents.
- *Tools* (`src/local/agent-tools.ts`) are declared one way: `name`, `title`,
  `description`, `input_schema`, `annotations` and their own `run`.
  `runAgentTool` checks the token on every call, reads the input against the
  tool's schema (`readInput`) and hands the grant to the tool's `run`, which
  reaches records only through `dispatch` with the grant's change source, so
  validation, the read/mutation classification and History attribution apply.
  There are eight: `business_overview` (the day, the money, what the grant
  allows, what waits), `find_records` (any kind of record by name, number,
  phone or id, over the window's own lists in `SEARCHABLE`), `search_catalog`
  and `stock_summary` (`listTool`: an allow-list projection of a list RPC that
  never holds a price), `list_operations`, `read_records`, `change_records`
  and `update_record` (some fields of one record; the rest is kept). There are
  no agent-only list RPCs. The tools' calls go out and their answers come back
  through `agent-calls.ts` (what the grant allows, the arguments worded for an
  agent, what the grant may see of the answer); the two that change records are
  in `agent-changes.ts`.
- *Answers* are cut to what an agent can use by `src/local/agent-records.ts`:
  `pageOf` searches, narrows, sorts and pages every list of an answer, at most
  `AGENT_ROW_CAP` (50) rows and about `ANSWER_MAX` characters a call, with
  `total`, `truncated` and `nextOffset`; a record read by its id comes whole.
  Whatever is left out is said in `notes`. A save answers with the record it
  saved (`saved`, `changed`, `result`), so every save's handler returns its
  record as its module reads it. A moment, stored in UTC, is read and written on
  the business's own clock (`2026-12-24T09:30`, no zone). A grant with reading
  off gets ids and versions only, from a change too, and no note or refusal that
  would tell it what a record holds: not a name, a count, the status it is in,
  whether a closure adds up, nor that a value it sent is the one there
  (`withoutRecords`; a `check` gives no version, for one that stayed would say
  it). It changes a stored record with `update_record` only, since a refusal to
  empty a field would name what is filled. A rule of the business still answers
  whoever tries values: a movement of more than there is in stock is refused, and
  so is a slot that is taken. Reading off keeps records from being handed over,
  and is no wall against guessing. Its guide and its next steps name no read
  (`answerAgent` passes the grant's switch on).
- *An edit never loses a field quietly.* `asSaved` fits what an agent read to
  the operation's schema (a `null` the schema does not take is left out, the
  `version` goes out as `expectedVersion`), `keepHiddenFields` puts back the
  prices the agent cannot see, and `refuseSurprises` tries the edit first
  (`dispatch` with `check`, rolled back) and refuses one that would empty a
  field the agent did not send, or keep one it sent as `null`. An argument the
  operation does not have is refused by name (`unknownArguments`): zod would
  drop it without a word. In a list of `set` whose stored lines have ids (a
  quote's items, a supplier's contacts, a price list's prices) a line sent with
  its id keeps the fields it leaves out (`keepInside`), for another item only
  its quantity and notes; a line without one is new, and a stored line that is
  not sent is removed, which a note says. A weekday that is not sent keeps its
  hours, one sent in part the rest of them, and a null takes it out. A stored
  field that a sent one decides is not sent back with it (`DECIDES`: a
  moved appointment its end), nor are the paid sums of a record with `payments`,
  which would say that a changed total is paid too, and
  neither is one that goes with another record than before (`DECIDES_ANEW`: an
  appointment for another service takes its price). What was saved otherwise
  than sent is told, in a line too (`savedOtherwise`). Keep these there, not in
  each handler.
- *A call sent again is saved once.* With a `retryKey` the change's
  `clientMutationId` is made from the key and from what the call asks for, and
  `savedBefore` looks for its receipt before anything is read: the same call
  gets the first one's answer, and another call under the same key is refused
  with `IDEMPOTENCY_KEY_REUSED`. An action that finds its work done already
  answers `saved: false` and says so: one that wrote no History entry
  (`logged` of `dispatch`) or left the version as it was. So an action that has
  nothing to do must log nothing. No operation takes an id for a record it
  makes beside its own (a receipt, a movement): one used twice would look saved.
- *What an agent is told* is written in four files. `agent-operations.ts` has
  one line for every operation, with a note and a working example where agents
  go wrong: a new RPC with an area needs its line, and the tests fail without
  it. `agent-guide.ts` has the server's instructions and the prompts a person
  picks in their agent's app. `agent-errors.ts` turns every failure into
  `{ error: { code, message, reason, next, retry, details } }`: a service error
  an agent can act on needs a code or `details` of its own there, never a
  sentence for the agent to read apart, and a handler's own refusal with a way
  out gets it in `WAYS_OUT`, by the refusal's words
  (`service/tests/agent-errors.test.ts` fails when the words change).
  `agent-notes.ts` has the notes of a change: what kleaf chose because nothing
  was sent, what looks wrong beside the other records (a double, a clash of
  dates, a price of 0) and what is left for the person. A note never refuses
  anything, never fails the change it is about and never names what the grant
  hides. `skills/kleaf/SKILL.md` says the same at length and ships in the setup
  prompt.
- *Limits.* Each grant may make `AGENT_CALLS_PER_MINUTE` (60) calls in any
  minute; `authorizeAgent` keeps that in memory and refuses the rest at once
  with `RATE_LIMITED`, so a grant at its limit slows no other caller. Agent
  access (the token check and its hash, the rate limit, the last call saved at
  most once a minute, the attached bridges) is `src/local/agents.ts`, not the
  business-file lifecycle in `service.ts`; what it knows about each grant this
  run reaches the grants list as `session.agents`.
- *What an agent's operations reach* is declared per RPC in the catalogue
  (`src/shared/rpc-catalogue.ts`: its area, `agent: false`, `money`,
  `getter`, the read an edit's record comes back from), never in a tool. No
  agent deletes, imports, changes records in bulk, undoes History, touches
  settings or grants, or issues, replaces or removes a document. It may leave one as a draft: a
  sale's (`invoices.createCustomerSaleInvoice`), and a repair's, a rental's or
  a listing's, whose operation also closes the record and records its sale, as
  the person's own Save draft does. An agent's call always carries
  `draft: true` (the catalogue's `agentSends`), which never replaces anything,
  and only the person issues it: its notice leads to the draft's preview (that of
  several to the list of drafts), and the Invoicing page's Drafts to issue tile
  lists them all. Keep every other
  document operation `agent: false` (`invoice-drafts.test.ts` tries them all).
- *The local connector* (`src/local/connector.ts`) is off until the person
  turns it on in Settings > Agents (`localConnector` in
  `desktop-settings.json`). On macOS and Linux it listens on
  `agent.sock` in the 0700 folder `~/.kleaf` (`KLEAF_CONNECTOR_DIR`
  overrides it), never on a TCP port or an abstract socket, and refuses a peer
  of another OS user (`service/native/peer-user.c`, a Node-API addon). On
  Windows the service starts `agent-pipe.exe` (`service/native/agent-pipe.c`),
  which owns a named pipe that only this logon session may open and no network
  client can reach, checks each client's user, and passes the clients' lines
  over its standard input and output; if the pipe can't be made that way the
  connector refuses to start. It serves MCP with the official TypeScript SDK
  v2 in both protocol eras. Its names are declared once: the folder, socket,
  pipe prefix and native file names in `desktop/layout.mjs` (`CONNECTOR`,
  `bridgeFile`, `peerCheckFile`), the environment variables in
  `src/shared/connector.ts` (`CONNECTOR_ENV`). `native/build.ts` writes them
  into `kleaf-mcp-generated.h`, so the C, the service, the shell, the window
  and the tests spell none of them.
- *The bridge* `kleaf-mcp` (`service/native/kleaf-mcp.c`) is what an agent's
  client starts, with the token as `KLEAF_GRANT`. It relays to the connector and
  never starts the app. With no app to reach, it gives the tools, the prompts and
  the instructions and answers every call with the locked error itself, and when
  the app goes away it answers the requests it had relayed and not yet seen
  answered the same way. `service/native/build.ts` builds it and the addon with `cc`, and on Windows `kleaf-mcp.exe` and `agent-pipe.exe`
  with Visual Studio's compiler (the test setup and `desktop/build.mjs` run
  it), and the packages ship the bridge as a resource, a second binary to sign
  (#66). The Store's package gives it the command `kleaf-mcp.exe`
  (`docs/microsoft-store.md`).
- Tests: `service/tests/local/agent-grants.test.ts` and `agent-tools.test.ts`
  (Seam 1: the grant's switches, no prices, row caps, the rate limit, and a
  revoke, a lock and a window's save beside an agent's read),
  `agent-records.test.ts` (reading, finding, editing and every refusal, on the
  sample business: each save there keeps every field it was not asked to
  change), `agent-notes.test.ts` (the notes, lines and payments of a change),
  `agent-operations.test.ts` and `agent-policy.test.ts` (every
  operation has its words and its policy), `mcp-bridge.test.ts`
  (Seam 2: an SDK v2 client with no model starts the built bridge, in both
  protocol eras), `mcp-second-account.test.ts` (another OS account, with
  `KLEAF_SECOND_ACCOUNT`; CI's `mcp-second-account` job) and
  `desktop/e2e/agent-access.spec.ts`.

**Dev HTTP adapter** (`src/local/http-adapter.ts`): serves dispatch as
`POST /api/rpc/<module>.<function>` (change source `"desktop"`) and stored
files as `GET /api/files/<id>`, so the SPA
runs on the local service with the RPC client unchanged. `bun run dev:local`
(root or `service/`) opens or creates `service/dev-business.kleaf` (git-ignored;
`KLEAF_BUSINESS_FILE` overrides it; a new one's business country is
`KLEAF_COUNTRY`, Greece by default) and listens on `127.0.0.1:8787`, where
`bun run dev` proxies `/api`. It runs on Node through `tsx`. It has no
sign-in or pairing (it is not the deferred browser view), so it serves only a
business file whose passphrase is public, the development one ("development
only") or the sample's (`src/local/dev-unlock.ts`), and answers only JSON
bodies sent to a loopback host name, which a web page elsewhere can't forge.

A business file is a folder: `business.db` (SQLCipher v4 format through
SQLite3 Multiple Ciphers, which `service/package.json` installs under the
`better-sqlite3` alias; WAL, `synchronous=FULL`, `temp_store=MEMORY`, foreign
keys on), `key-envelope.json` (the data key wrapped by an Argon2id
passphrase slot, an HKDF recovery slot and, once remembered on a Linux
computer, an HKDF keyring slot) and, once a backup folder is
chosen, `backups.json` (the folder, the last attempt and the automatic
backups to prune; no records). On Windows and Linux, `create` and `restore`
also write the file the file manager reads the folder's icon and type name
from (`src/local/folder-look.ts`, no records): a hidden, system `desktop.ini`
(the running program's icon, "kleaf business file" as its tip) in a
folder marked system, so Explorer reads it, or a `.directory` file for KDE.
A failure there is logged, never thrown. The packaged app ships
`service/drizzle/` (the migrations) and unpacks the `better-sqlite3` addon.

**The sample business file** (`src/local/sample-business.ts`, spec story 145):
`bun run sample [folder] [--seed <n>] [--date <YYYY-MM-DD>]` (`scripts/sample-business.ts`,
default `service/sample-business.kleaf`) creates a Greek business file with
made-up records in every module, each written through `dispatch` with change
source `"desktop"`, never inserted directly, so it follows the schema and shows
in History. Its passphrase and recovery key are the published sample-only
`SAMPLE_PASSPHRASE` and `SAMPLE_RECOVERY_KEY` (CONTRIBUTING.md): the generator
swaps the random recovery slot for one over a fixed public secret
(`newRecoverySlot`'s `secret`), which nothing else passes. A seeded PRNG draws
every value, so the same seed and date give the same records (ids the service
draws aside); tax IDs are invented with the Greek mod-11 check digit, emails
are `example.com`. Tracked-item sales stay out until they are ported (#74).
When a module gains a record kind, add it there. Tests:
`service/tests/local/sample-business.test.ts` (Seam 1: integrity and foreign-key
checks, every module's list call has rows with History, the recovery key,
determinism) and `desktop/e2e/sample-business.spec.ts` (it opens and unlocks in
the app, and the dashboard and module pages show it).

**Adding a table or a module:**
1. Add its tables to `src/local/schema.ts`: money, rates and quantities use
   `money()`, `rate()` and `quantity()` (REAL rounded to 2, 4 and 3 decimals on
   save), JSON uses `text({ mode: "json" })`. A table with a `location_id`
   adds `locationReference(...)`, the foreign key to the location's LOC-
   publicId. A table with a currency stores the business currency
   (`settings.currency`) when a request names none, never a default one.
   A schema change is a new migration: `bun run db:generate`. kleaf 1.0.4
   was released on `0000_baseline`, so never regenerate it (every business
   file in use would be refused as too old), and never edit or reorder a
   migration that has shipped: the chain only grows at the end, since a file's
   schema version is how many it has applied.
2. In the route file, import the schema from `../local/schema`, `Db` from
   `../local/database`, `runMutation` and `NEXT_VERSION` (the one version
   bump, `"version" + 1` inside the UPDATE, for `.set()` and hand-written SQL
   alike) from `../local/mutations`, `logEntityActivity` from `../local/activity`,
   `guardDelete` from `../local/deleteGuard` (delete handlers),
   `resolveLocation` (create) / `optionalLocation` (edit) from `./locations`, and
   `LocalRpcHandler` from `./types`. `pool` always comes from dispatch. Check
   for a duplicate or a missing reference with a read inside the mutation's
   write transaction (nothing else writes the file meanwhile) and throw an
   `RpcError`, rather than catching a constraint violation. Dates of today and periods go through
   `session.today` and `session.timeZone`.
3. Declare each RPC in `src/shared/rpc-catalogue.ts` (kind, and its agent
   area/`agent: false`/`money`/`getter`), then spread the module's handler
   table (`satisfies RpcTable<RpcHandler>`) into `localRpcHandlers` in
   `routes/registry.ts` and its schema table into `src/shared/rpc-schemas/index.ts`.
   An args schema is a plain `z.object` (never `.passthrough()`): a field it
   does not declare is dropped before the handler runs, so a handler reads
   only what its schema names, and the window's `RpcArgs` is exactly that.
4. Test it in `service/tests/local/*.test.ts`, each on a fresh business file
   (`tests/local/helpers.ts`; `inspect()` gives raw-SQL access, and
   `{ writable: true }` seeds rows directly). Take `call`/`mutate` (or
   `clientOf(service)`), `refused(promise)`, `saveCustomer(service, name)`,
   `addLocation(service)`, `customerNames(service)` and `readEnvelope(path)`
   from there too; don't redefine them per file. The test passphrase lives in
   `service/tests/passphrase.ts`, shared with the desktop tests and e2e harness.

## Desktop shell (`desktop/`)

Electron, latest supported major (ADR-0001). `desktop/main.ts` serves `dist/`
over `app://kleaf` and forwards `/api/*` to the local service in a Node
utility process (`desktop/service-process.ts`, running `createProcessAdapter`
from `service/src/local/process-adapter.ts`), so no TCP port opens and the RPC
client is unchanged. The desktop and dev HTTP adapters share one route,
`handleApiRequest`.

- Renderers run with context isolation and the sandbox on and no Node
  integration. Their only API is `window.kleafDesktop`, defined once in
  `src/shared/desktop-contract.ts`: `DesktopCalls` (every call's arguments and
  result), `DesktopEvents`, the subscriptions, the sync values and notes, and
  `desktopChannel(kind, name)`, which names every IPC channel. The preload
  (`desktop/preload.ts`) is generated from those lists, `desktop/ipc.ts`
  registers one typed handler per call (its `satisfies` makes the list
  exhaustive) and the window reads the bridge through `desktop` in
  `src/lib/desktop.ts`, the one cast of the global. Never spell a `kleaf:`
  channel or cast `window.kleafDesktop` anywhere else; add a call to the
  contract and the compiler shows the three places to fill in. Desktop types
  the service already has (`ServiceResult<"status">`, `BackupRecord`,
  `LocalChange`, `LoggedChange`) are imported there, never redeclared. A
  component that needs the bridge is wrapped in `desktopOnly(...)`
  (`src/components/desktop/desktop-only.tsx`): it renders nothing in the web
  build and receives `api`, which tests replace. The main process picks every
  path in a native dialog (`desktop/dialogs.ts`): never add a preload call
  that takes a path.
- Main talks to the service process through one contract: `ServiceRequest`
  (derived from the lifecycle operations in
  `service/src/local/process-adapter.ts`, plus `rpc`), `ServiceResult<op>` and
  one reply shape, `ServiceReply` = the result or a `ServiceRefusal`
  (`served()` in `desktop/reply.ts` tells them apart). `desktop/service-client.ts`
  starts the process and sends requests; `desktop/session.ts` owns the open
  business file (open, create, unlock, lock everywhere, backup failures, and
  `closeToQuit`: quitting waits for the lock and its backup, at most
  `QUIT_LIMIT_MS`, so a drive that never answers can't keep kleaf running);
  `desktop/windows.ts` the windows and the menu; `desktop/main.ts` only wires
  them together at start-up. The passphrase floor `MIN_PASSPHRASE_LENGTH`
  (`src/shared/passphrase.ts`) is enforced by the window, main and the service
  (`PASSPHRASE_TOO_SHORT`).
- One home for each constant the shell, the build, CI and the harness share:
  the app's name, ids, protocol, build paths, bridge and Store identity in
  `desktop/layout.mjs` (plain JavaScript so node runs build.mjs; only
  `installer.nsh` and `appx-extensions.xml` spell the names themselves);
  every `KLEAF_*` variable in `desktop/env.ts` (`SHELL_ENV` for what the
  shell reads, test knobs honoured only in a test build by `readShellEnv`;
  `SERVICE_TEST_BUILD_ARG`, which a test build forks the service process
  with so its test-only operations, such as `connectionSettings`, answer;
  `HARNESS_ENV`/`harnessEnv()` for the e2e harness and the CI spike);
  `desktop-settings.json`'s schema and defaults in `desktop/settings.ts`; the
  business file's name, extension and parts in `src/shared/business-file.ts`;
  the title bar height, traffic lights and window size in
  `src/shared/shell-chrome.ts`, which the window emits as CSS variables
  (`applyShellChrome`) and main reads directly. The menu's commands (id,
  native submenu, translated label, accelerator, separators) are
  `MENU_COMMANDS` in the contract, in the native menus' order; the native menu
  (adding only OS roles), the window's menu button and aria shortcuts are
  built from it, and the commands the app runs itself are `AppMenuCommand`.
- electron-updater internals the app patches are reached only in
  `desktop/updater.ts`, and the electron, electron-builder, electron-updater
  and @electron/fuses versions are pinned exactly: `desktop/updater.test.ts`
  fails when an upgrade changes them, so the internals are checked again.
  The renderer's update state is `useUpdateState` (`src/hooks/use-update-state.ts`).
- `BusinessFileGate` (`src/components/desktop/`) renders nothing from the
  records until the business file is unlocked. The gate is one stage that
  stays mounted (`GateStage`, the `kleaf-gate*` classes in `src/gate.css`): a
  logo bar, a canvas mosaic of tiles (`GateBackdrop` in `UnlockPattern.tsx`)
  and one panel on the mosaic's grid. A screen (`Screen`) supplies only the
  panel's content: its title (the page's `h1`), one line of intro, the form
  and the primary action, plus its `pattern` (how the tiles split) and, in
  setup, its step (`StepProgress`, which the stage keeps in place). Changing
  screen is one orchestrated move, and so is opening onto the app (DESIGN.md,
  "Gate motion"): never remount the stage or animate a screen by hand. Its logo
  bar is the window's title bar while locked. It shows: first-run setup (the business
  country, the passphrase, the recovery key, then the backup folder; never the
  business profile), restoring a backup, or the unlock screen. A
  business file this version can't use gets its own screen instead
  (`FileProblemScreen`): damaged (Restore a backup), from a newer version
  (update kleaf) or a failed upgrade (nothing changed, Try again), also
  when the last business file can't be opened at start (`status().problem`).
  The dev web build has no gate.
- Backups: Settings > Organization shows `BackupSettingsCard` (folder, last
  backup, Back up now, Restore a backup). The person picks the backup to
  restore and the new business file's place in native dialogs. A failed
  automatic backup (on lock, quit, opening another file or restoring) is shown
  in a message box and in Settings, never hidden.
- Settings > Business file security (`BusinessFileSecurity`, desktop only)
  changes the passphrase, issues a new recovery key and reveals the database
  key, each after the secret is typed again. `RecoveryKeyPrintout` is the one
  recovery-key sheet (setup and reissue); printing shows only it.
- "Remember on this computer" (Linux only, `desktop/keyring.ts`): the keyring
  slot's secret, encrypted by `safeStorage`'s async API, is the business
  file's keyring entry in `keyring.json` in the user-data folder (by business
  file path). It is offered only when the keyring is positively real: the
  backend is `gnome_libsecret` or `kwallet*` and a probe ciphertext carries a
  keyring key's tag (`v11` Secret Service, `v12` Secret portal), never
  Chromium's hard-coded `v10` fallback; the backend name alone follows the
  desktop name, not a running daemon. Turning it on asks for the passphrase
  and shows the trade-off; turning it off removes the slot, then the entry.
  The unlock screen tries it only until the first lock of a run (after a
  lock, the passphrase until a restart) and falls back to the passphrase with
  the reason: `KEYRING_ENTRY_MISSING`, `KEYRING_UNAVAILABLE` (locked or no
  keyring), `KEYRING_CHANGED`, `KEYRING_FILE_DAMAGED` (`keyring.json` can't be
  read: shown as on so it can be turned off, which replaces the file) or
  `WRONG_KEYRING_SECRET`. CI's
  `desktop-linux-keyring` job runs `desktop/e2e/keyring.spec.ts` with no
  keyring and with GNOME Keyring.
- Lock (File > Lock, Ctrl/Cmd+L, the idle period, sleep, or screen lock on
  macOS and Windows) locks the service and reloads every window. The reload is
  what clears the query cache and all UI state, so the desktop app keeps its
  query cache in memory only. The idle period (`desktop/idle-lock.ts`) is a
  setting, 15 minutes by default, kept in `desktop-settings.json` in the user-data
  folder. Only the person's input restarts it (`isPersonInput`): a window passing
  over a resting pointer sends pointer events with no movement, which don't.
  Sleep and screen lock come from Electron's `powerMonitor` (`suspend`,
  `lock-screen`). Linux locks on sleep and idle but not on screen lock:
  Electron reports none there (`docs/offline-research/linux-screen-lock.md`).
- The window has no native frame on any OS (`desktop/window-chrome.ts`,
  `frameOptions`): the shell's top bar (and the page panel's head) is its title
  bar (`DESIGN.md`, "The window's title bar"). macOS keeps its traffic lights (`titleBarStyle:
  "hidden"`, `trafficLightPosition`) and its menu bar; on Windows and Linux
  (`frame: false`) the app draws minimise, maximise or restore and close
  (`WindowControls`, at the top bar's right end) and a menu button for New window, Open business file…,
  Lock and Quit. Those go through the preload bridge: `windowChrome` (read
  once, synchronously), `windowState`, `onWindowState`, `windowControl` and
  `menuCommand`, which clicks the application menu's own item by id
  (`isMenuCommand` allows only `MENU_COMMANDS`), so a command has one definition
  and its accelerator keeps working. The bars are `-webkit-app-region: drag`
  (`.kleaf-drag`); controls in them and every layer that opens over them are
  `no-drag`. `KLEAF_WINDOW_CONTROLS=custom` (test build only) draws the app's own buttons on
  macOS for `desktop/e2e/window-chrome.spec.ts`. Not yet verified on Windows
  and Linux themselves: edge resizing, snapping, the accelerators without a
  menu bar and the close button's hover (`docs/packaging-spike.md`).
- Network policy (`desktop/network-policy.ts`): a deny-by-default Content
  Security Policy on every app page (no inline scripts, nothing remote), a
  session-level block on every request not addressed to the app protocol, a
  permission handler that grants only the camera (barcode scanning) and
  handing a contact's `mailto:`/`tel:` link to the person's own app (the
  window's `will-navigate` does the same for those two schemes), no
  spellchecker on Windows and Linux (its dictionary download comes from the
  browser process, past the session block) and no proxy resolution
  (`--no-proxy-server`; Windows would look up `wpad`). A Chromium feature that
  fetches on its own must be switched off at its source: the session block
  sees only requests from pages. The window cannot write the clipboard:
  copy goes through `kleafDesktop.copyText`. The one outside address the app
  hands over is the "Report an issue" page, opened in the system browser; an
  email draft is a `mailto:` link the shell builds itself (`desktop/email-draft.ts`),
  with or without a document saved beside it, and hands to the person's mail
  app, which sends nothing unless they do.
- Updates (`desktop/updates.ts`, ADR-0004, `docs/updates.md`): electron-updater
  checks the project's GitHub Releases at launch and daily while the setting
  (Settings > Updates, `updateCheck` in `desktop-settings.json`, on by default)
  is on, and nowhere else; it downloads in the background (SHA-512, and the code
  signature on macOS and Windows) and never installs on quit. Restart to update
  (a toast and About) backs up the open business file, locks it once a running
  write commits, then installs. It runs on its own session
  (`UPDATE_PARTITION`), which `applyUpdatePolicy` limits to the update host's
  endpoints (`isUpdateRequest`) while the check is on and strips identifying
  headers; turning the check off aborts the updater's requests. Every package
  updates itself: Windows ships NSIS only, never an MSI, for that reason.
  `KLEAF_UPDATE_FEED` (loopback
  only, and never in a release: only from source or in the test build) points
  it at a test's fake release feed.
- Opening or creating another business file closes every other window and
  starts on the dashboard. Every download goes through a native save dialog.
- On macOS a business file is a document package of the app's own file type
  (`app.kleaf.business-file`): Finder shows it as one item, and opening it
  there sends `open-file`, which opens it locked. Explorer and the Linux file
  managers give file types to files only, so there it stays a folder with the
  app's icon and type name (see "Local service") and an "Open in kleaf"
  action (`docs/packaging-spike.md`, item 1). The NSIS installer
  (`desktop/resources/installer.nsh`) writes the Explorer verb
  `Directory\shell\kleaf.Open` for folders named `*.kleaf`. On Linux the
  desktop entry lists `inode/directory`, so Files and Dolphin offer the app
  under "Open With" for every folder. Uninstalling removes both.
- A business file's path on the command line (`desktop/command-line.ts`; a
  file URL too, as Linux file managers pass; never the value of a macOS user
  default such as `-AppleLocale de_DE`) opens it locked, at launch or
  handed over to the running app by a second start. A path with no key
  envelope is refused with a message before anything is closed; File > Open
  Business File… and Finder get the same check.
- The main process's dialogs, OS notification and IPC replies go through its
  own `t()` (`desktop/messages.ts`, the window's translation files), in the
  interface language each page reports (`kleafDesktop.setLanguage`, also kept
  in `desktop-settings.json` for dialogs shown before a window opens).
  With no language chosen, both sides pick from the same list of computer
  languages: the main process reads `app.getPreferredSystemLanguages()` and
  hands it to the window as `kleafDesktop.systemLanguages`
  (`computerLanguages()` in `src/shared/desktop-contract.ts`; the dev web
  build falls back to `navigator.languages`). The `<html>` marks come from
  `documentMarks` over `DOCUMENT_PREFERENCES` (`src/shared/preferences.ts`),
  the one derivation boot.ts and the window's store both call.
  `desktop/messages.test.ts` fails for a string there with no English key.
  The menu's labels are translated, the File and View headers included
  (`buildMenu` in `desktop/windows.ts`).

`bun run desktop` builds the SPA and the shell (`desktop/build.mjs`) and starts
it from source. The service bundle goes to `service/build/desktop/` so its
migrations folder and packages (the SQLite addon is never bundled) resolve as
from `service/src/local`. `bun run test:desktop` runs the Playwright Electron
suite in `desktop/e2e/` (English UI; `KLEAF_USER_DATA_DIR` isolates a run).
The harness lives in `desktop/e2e/app.ts` and specs never copy it: `rpc` /
`mutate` (typed by the RPC catalogue), `watchApiFailures`, `tableRow`,
`moveStatus`, `pickOption`, `pickDate`, `rowAction`, `closeWithEscape` (a
dialog a slow runner shows before it takes the key), `ISSUER_PROFILE` (a
complete business profile for issuing documents), `makeSampleBusiness` and
`SAMPLE_PASSPHRASE` (from `service/src/local/sample-passphrase.ts`, which
the sample generator imports too).

**Packaging** (`bun run desktop:package`, add `--x64` or `--arm64`): `node
desktop/build.mjs desktop/build/app` stages the app with the repository's
layout (the service bundled apart from the SQLite addon, `dist/`,
`service/drizzle/`, the addon's JavaScript and prebuilds), then
electron-builder (`desktop/electron-builder.config.ts`) makes unsigned dmg (+ the
zip macOS updates from), NSIS or AppImage + deb + rpm installers in
`desktop/build/release/`, with the GitHub Releases update metadata
(`latest*.yml`, and `app-update.yml` inside each package). The
addon is never rebuilt, is unpacked from the ASAR archive, and each target
ships only its own prebuild. The release fuses (`desktop/fuses.ts`: run-as-node,
the Node-options variable and the inspector off, ASAR-only loading and ASAR
integrity on) are flipped and checked before any installer is made, so a wrong
fuse fails the build. Playwright needs the inspector, so the **test build** is
the installed release with that one fuse turned on (`bun desktop/fuses.ts
test-build <app>`). `KLEAF_APP=<its executable> playwright test --config
desktop/e2e/playwright.config.ts` runs the whole desktop suite on it, including
`packaged.spec.ts` (the first-milestone acceptance and the spike checks).
`.github/workflows/desktop.yml` does all of this on every target, installing
and launching each package offline and running the suite with all outbound
traffic blocked and monitored (`desktop/ci/spike.ts`, a dispatcher over one
module per command: `install.ts`, `store.ts`, `glibc.ts`, the three egress
monitors in `offline.ts`, and the shared steps in `steps.ts`: running,
`waitFor` polling, temp folders and the Windows launch check). The gate allows the
update host alone, and only to launches with the update check on
(`desktop/ci/egress.ts`); the e2e `launch()` starts the app with the check off.
It also runs the Seam 1 business file folder test on each OS, and checks that
every installer registers "Open in kleaf" and every uninstall removes it.
Results and the failed gate items are in `docs/packaging-spike.md`. Its
`install-over` job builds and installs an older version (`OLDER_REF`; move it
to the newest release once there is one), runs `upgrades.spec.ts`'s
install-over test in its `older` phase, installs this build over it
(`spike.ts install-over`) and runs the `newer` phase, all offline-checked;
locally, `KLEAF_MAIN=<another checkout's desktop/build/main.cjs>` runs the
older phase unpackaged.

## Shared UI primitives — never re-code these inline

The look is one design system, described in `DESIGN.md` (principles, tokens
for colour, type, space, elevation and motion, the states every primitive
has, the shell, the recipes with their checklists, and the anti-patterns to
remove): "midnight", layered cool-grey surfaces (near-black in dark, the
light counterpart in light), hairlines instead of shadows, regular-weight
text with medium (510) headings, one shamrock green accent kept for the
primary action, what is checked or on, and small accent text, muted status
colours used only where they mean a state, **no module colours**, and no
colour hard-coded anywhere, Inter and JetBrains Mono. Every interactive
element shares one state scale defined in its primitive: rest → the hover
wash (`bg-fill-hover`) → the selected wash (`bg-fill-selected`) for
pressed/selected/on/open; never restate a state in a consumer or patch it
with a global CSS selector. Its tokens
are the CSS variables in `src/index.css`. Every module is on the recipes;
Customers (list, dialog, detail page) is the reference implementation.
**Before touching a module's page or dialog, read `DESIGN.md`,
"Recipes", and follow the checklist for that kind of screen.**

The app looked consistent only by copy-paste: the dialog field-label class
string existed **241 times across 31 files** before it was folded into its
primitive (2026-07-05). Styles live in exactly one place; consumers stay bare.

**Before styling anything new, check whether a primitive/class already covers
it.** Canonical homes:

| What | Canonical home | Usage |
| --- | --- | --- |
| A feature's own files (page, dialogs, tables, pickers, `*-ui.ts`, `*-storage.ts`, their tests) | `src/features/<module id>/`, one flat folder per module of `lib/modules.ts` (see "Feature folders" above) | a file lives with the records it is about; anything no one feature owns stays in `src/components`, `src/lib`, `src/hooks`. Shared code never imports a feature, a feature imports another's file by `@/features/<id>/<file>` and its own by `./file` (ESLint) |
| What this computer remembers (theme, corners, language, formats, discreet mode, master key, sidebar, calendar, schedule) | `src/shared/preferences.ts` (the key registry: JSON under `kleaf:<name>`, one parse per key, the `<html>` writer) and `src/lib/preferences.ts` (the window's store: `getPreference`, `setPreference`, `usePreference`, `setTheme`) | add a key to `definitions` there; never call `localStorage` directly, never write `.dark`/`.sharp`/`lang`/`data-discreet` on `<html>` elsewhere. A stored value that no longer parses falls back to the key's default. The boot script is `src/boot.ts`, built to `/boot.js` by `vite.config.ts`; the e2e tests set preferences with `storePreference` (`desktop/e2e/app.ts`). Theme and language controls share `THEMES`/`THEME_LABELS` and `LANGUAGES` (Preferences, the gate's bar) |
| Dialog field labels | `FieldLabel` (`ui/field.tsx`) — style is built in | bare `<FieldLabel htmlFor=…>`; **no** `className` with text/size classes. It is the only label component (there is no `ui/label`, and no CSS restyles labels); a raw `<label>` above a form control is drift. A `FieldLabel` with no `htmlFor` names the `SelectTrigger` in its `Field` |
| Required asterisk | `FieldLabel required` (`ui/field.tsx`); the look is `kleaf-dialog-required` (index.css) | `<FieldLabel htmlFor=… required>`; a picker takes the same `required` prop. Never type the `*` span by hand |
| Fields side by side | `FieldRow` (`ui/field.tsx`) | two equal columns, or `columns={3}`, `gap-4`. Never a hand-typed `grid gap-4 grid-cols-2` in a form |
| Groups of fields in a long form | `FieldSection` (`ui/field.tsx`) | a titled group, its title beside the fields on a wide dialog and above them on a narrow one, groups divided by a hairline; prefer it to tabs, which hide fields. Reference: `features/customers/CustomerDialog.tsx` |
| The lines of a document in a dialog (a sale, a quote) | `LineItemList`, `LineItemRow`, `LineItemFields`, `LineItemActions`, `LineItemTotal`, `LineItemsFooter`, `DocumentTotals` (`ui/line-items.tsx`) | one bordered list with a hairline between lines, never a box per line. The lines' state is `useLineRows(blankLine)` (`hooks/use-line-rows.ts`): each row has a stable `key` (React key, field ids, error names), `add`/`update`/`remove`/`reset`/`fill` (a quick-added item into the first blank line), and removing the last line leaves one blank line (`keepOne: false` for a purchase order, whose lines come from picking); never a hand-kept array keyed by index; a line's main fields sit on one row, what is rarely changed on it (tax group, note) folds into a `CollapsibleRegion` behind an icon button with `aria-expanded`, and the totals sit under the list at the trailing edge. `LineItemFields` aligns its cells at the bottom, so what has no label (the item's name, `LineItemActions`) lines up with the controls under the labels: no `mt-[…]`/`pt-[…]` label-height offsets. A line's total is `LineItemTotal` (its "Line total" label built in). The list closes with `LineItemsFooter` (the Add line button, an optional field beside it) holding `DocumentTotals`, which owns the totals' labels, order (subtotal, discount, shipping, tax, total), the discount's minus sign and the money format: a dialog passes figures and the currency only. `LineItemTotals`/`LineItemTotalRow` stay for summaries that are not a document's totals (a bill's paid and remaining). Reference: `features/sales/CustomerSaleDialog.tsx`, `features/quotes/QuoteDialog.tsx`; a price list's tiers (`features/customers/PriceListsDialog.tsx`) are lines too |
| Field warning (a value that looks wrong but still saves) | `FieldWarning` (`ui/field.tsx`) | under the control, which points at it with `aria-describedby`; it never blocks the save (refusals stay destructive toasts) |
| Help text under a control | `FieldHint` (`ui/field.tsx`) | one or two lines in the caption size; the control points at it with `aria-describedby` when it explains a rule. Never a hand-rolled `<p className="text-xs text-muted-foreground">` in a form |
| A form's closing Notes group | `NotesSection` (`ui/field.tsx`) | `<NotesSection value onChange />`: the "Notes" section, a screen-reader label and a two-row textarea with the "Optional" placeholder, 2000 characters unless the field's own limit differs (`maxLength`); `error` under the box, children (a notice about the whole form) under that. Every record's notes box is one, at the end of its form, small dialogs too; a form with two (a purchase order's internal notes) gives the second its own `title`. Never rebuild it from `FieldSection` + `sr-only` label + `Textarea`, nor a labelled `Textarea` inside another section |
| A record's notes, read-only | `NotesDisplay` (`ui/field.tsx`) in a detail dialog; `NotesPageSection` (`ui/section-header.tsx`) on a detail page | Both render nothing without notes and keep line breaks. `title` on `NotesDisplay` names other free text shown the same way (a calendar event's description). Never a hand-made `FieldSection` + `whitespace-pre-wrap` paragraph, and never notes as a one-line fact in a page head |
| A switch or checkbox setting in a form | `FieldToggle` (`ui/field.tsx`) | its label and one line of help at the leading edge, the control (the child) at the trailing edge; `htmlFor` is the control's id. Reference: `features/inventory/InventoryItemDialog.tsx` |
| Metric-tile grid | `kleaf-metric-grid` (`ui/metric-tile.css`) | replaces `grid gap-4 md:grid-cols-2 xl:grid-cols-4`; 1, 2 then 4 across, a row of two or three shares the width, `data-figures="long"` keeps tiles with long figures two across until 60rem (Profit), and each tile is a subgrid so a row's labels and figures line up |
| Uppercase micro-heading | `kleaf-eyebrow` (index.css) | replaces `text-xs uppercase tracking-[0.08em] text-muted-foreground` |
| A label over a group of rows | `kleaf-group-label` (index.css) | a sidebar group, a command palette group, a day of notifications, a filter popover's title: caption type in sentence case. Replaces `text-xs font-medium text-muted-foreground`; the uppercase eyebrow is for a table group label only |
| A key beside what it triggers | `Kbd` (`ui/kbd.tsx`) | `<Kbd>/</Kbd>` (the `.kleaf-key-hint` look: a search's "/", the palette's footer) or `<Kbd macro>` (the master-key shortcut while the key is held, on the accent). Hidden from assistive tech; the control carries `aria-keyshortcuts`. Never hand-roll a `<kbd>` look. Event chips (the calendar's and the schedule's) share `--kleaf-event-color` and the `--event-tint`, `--event-tint-hover` and `--event-edge` tokens |
| How many, beside a label | `Count` (`ui/count.tsx`) | a quiet figure after a tab's label (`TabsTrigger count`), a group's or column's heading, a card's title; `unread` is the bell's accent pill. Never a `Badge` or a hand-rolled `tabular-nums` span for a count |
| A figure or a code in text or a fact | `Figure` / `Code` (`ui/figure.tsx`) | `Figure`: an amount, a count, a record's id or a digit code in running text: mono, tabular digits; `negative` for a figure below zero. `Code`: a SKU, serial or lot number, plate, VIN, path, URL or snippet. In a list table use `DataTableAmountText` / `DataTableCodeText` or `TableCell numeric`. ESLint fails a hand-typed `font-mono` outside `ui/` |
| A disclosure's open/shut mark | `DisclosureChevron` (`ui/collapsible.tsx`) | points right while shut, down while open; a sidebar group, a table's expanded row, a folding card. Never rotate a caret by hand |
| A button that opens and folds a region | `DisclosureButton` (`ui/collapsible.tsx`) | the chevron then its title, `aria-expanded` and `aria-controls` (the `CollapsibleRegion`'s id) set for you; `wholeRow` makes the nearest `relative` row its target. Never hand-wire `aria-expanded` + `DisclosureChevron` on a bare button |
| A sliding indicator | `useActiveBox` + `SlidingIndicator` (`ui/sliding-indicator.tsx`) | the one measure-and-slide for an indicator under the current item (the tabs' line or pill, the segmented control's chip, a menu's highlight via `GlideHighlight`): `useActiveBox(ref, { active, items, attributes, deps })` measures the current item's offset box (layout, so a list's open transform does not skew it) and whether the items wrap onto more than one row (`wrapped`: the first and last item start at different heights; the tabs switch from line to pill on it) once per frame on change, `SlidingIndicator` springs from one shown item to the next; appearing, hiding and reduced motion are instant. Never add another measuring effect for an indicator |
| A choice between a few options in a row | `SegmentedControl` (`ui/segmented-control.tsx`) | one control high, `text-control`; `square` for icon-only segments, `fill` to stretch across its container. `itemClassName` only for segments drawn as pictures (Preferences) |
| Secrets: shown once, or typed | `SecretText`, `PassphraseField`, `UnlockSecretField` (`ui/secret-text.tsx`); new-passphrase rules `passphraseProblems` (`lib/passphrase.ts`, the length floor in `src/shared/passphrase.ts`) | the database key, an agent grant's token; `prominent` for the recovery key someone writes down. A new passphrase is checked by `passphraseProblems(next, repeated)` (length, then the repeat), never a restated length or message. A passphrase typed in full (new, repeat) is a `PassphraseField`; the passphrase-or-recovery-key field with its switch link is `UnlockSecretField` (the gate's unlock and restore, Change passphrase) |
| Metric tiles / stat cards | `MetricTile` (`ui/metric-tile.tsx`) + charts in `ui/metric-charts.tsx` + series in `lib/metric-series.ts` | `DESIGN.md`, "Metric tiles" (the variant table and the per-page table). Its label is text, not a heading, so the page outline stays h1 → h2. ONE primitive, seven `variant`s chosen per metric: `standard` (default: figure, line, small chart), `hero` (the page's one most important figure, first in its grid, two columns, `change` chip, wide chart), `progress` (`unit={ofTotal(…)}` + `Meter`), `breakdown` (`Breakdown` bar + text legend, built from the enum's vocabulary: `<Breakdown vocabulary={QUOTE_STATUS} counts={…} format={formatNumber} values={…} />`, counts often `countBy(rows, …)` from `lib/vocabulary.ts`; labels and tones are never retyped, a value without a tone takes the accent, then soft, then grey), `attention` (`items` + `tone`: the first records by name, tinted while any, "All clear" when none), `compare` (`change` + `CompareBars` with labels), `status` (a date/name/reading at text size on the quiet surface). Never restyle a tile per page; add a variant here. The tile owns its figure's type (a number in the mono face, a `status` reading in text): pass the formatted `value` bare, never wrapped in `font-mono tabular-nums` (ESLint fails it). The icon is neutral grey (an attention tile's takes its tone); `value` + `unit`; `hint` is one quiet line that puts the figure in context; `chart` is one of `Sparkline` (money over time), `DayBars` (counts per day), `DayChecks` (a daily routine done or not), `DotGrid` (a count of a small whole) or the variant's own picture, accent unless the chart is about a status. Derive an attention tile's `items` in the same memo as its count (the count is `items.length`), so the figure cannot drift from the list. A figure that depends on time passes `periods` instead (`seriesPeriods(dailySeries(…))` for a sum over days; `comparedPeriod(period, current, previous, format)` for a figure that is not a sum over days (an average); an `all` view first for a figure that was always all-time) and gets the period switch. `to` (another page) or `onSelect` (this page) makes the whole tile one link or button; never invent a filter for it. A tile that filters a table goes through `useTileFilters(setTab)` (`ui/data-table/tile-filters.ts`): `onSelect={() => tiles.show(ITEM_FILTERS.lowStock, "items")}` and the table's `filterRequest={tiles.requested("items")}`. The presets are exported beside the table's columns (`export const ITEM_FILTERS = {…} satisfies Record<string, TileFilters>`; in the feature's light `*-ui` module when another page links to them, so the link does not load the table); a page never writes a column id, and `DataTable` throws in development on a requested column it does not have. `loading` holds figure, line and chart with skeletons. Derive in `useMemo` from what the page loads, by business date, never adding currencies |
| List tables (THE table pattern) | `ui/data-table/` kit (TanStack): `useDataTable`, `DataTable`, `DataTableToolbar`, `DataTableColumnHeader`, `DataTablePagination`; `rowActionsColumn` (`ui/data-table-actions.tsx`); `useRowDelete` (`hooks/use-row-delete.ts`) | Reference: `features/customers/CustomersTable.tsx`, `features/suppliers/SuppliersTable.tsx` (plain) and `features/purchase-orders/PurchaseOrdersTable.tsx` (rows that expand). **Every list table is built with `useDataTable`** (`ui/data-table/use-data-table.tsx`), never `useReactTable` directly: it adds every row model (faceted values and min/max included), opens on 20 rows a page (`DEFAULT_TABLE_PAGE_SIZE`), pins the `actions` column right, draws a sortable `DataTableColumnHeader` from `meta.label` when a column has no `header`, and builds the search column's filter from `meta.search` (the row's searchable fields: for a customer, supplier, inventory item, catalog item or vehicle, its `SEARCH_FIELDS` entry, `src/shared/search.ts`, which the service's list filter `q`, the palette's `pageData.searchRecords` and the agent's list tools read too, so a record found on one surface is found on all; a table adds only words it translates itself, a colour's label) and `meta.searchAmounts` (figures, matched as 0.00, left out in discreet mode) through `matchesSearch`, and `meta.searchPhones` (every phone the row has, found however it is spaced or prefixed) through `matchesPhone` (`filters.ts`); never a hand-written search `filterFn`. The search field's placeholder (`meta.placeholder`) is the record kind's `RECORD_WORDING[kind].search` (`lib/record-wording.ts`: "Search suppliers", one full key per kind, shared with the kind's picker), never a hand-written list of the fields searched. Every text search on either side compares `searchKey(query)` with `searchKey(field)` (`src/shared/search.ts`: case and accents folded), never a bare `toLowerCase()`. A table passes only what differs: `getRowId`, initial `sorting` (sort through `initialState`, never by pre-sorting the data for the table; a page keeps a sorted copy only when the same list also feeds a picker, a metric or an export; a name column sorts with `localeCompare` so accented and Greek names land where people expect), hidden columns. A list's CSV export is the table itself (`ui/data-table/table-csv.ts`): the export writes the visible columns under their header text (`meta.headerLabel` when the header is shorter than `meta.label`, which still names the filter), the rows left after the filters in the current sort, every page; a cell is `meta.exportValue(row)`, else its accessor's value (an option's label for a coded value, an amount with `meta.money` as `csvAmount` in the business currency); the actions and expand columns are left out. Every list table offers it: its `DataTableToolbar` takes `exportName` (and `exportInclude` to leave out rows that are not records, a suggestion or a draft), which puts the Export CSV button (`ui/data-table/export-csv-button.tsx`) beside Columns; the file is `kleaf-<exportName>-<business date>.csv`. Never a page-level export button. Every exported file is named by `fileName(title, extension)` (`lib/download.ts`): the title as written, letters of any script kept, only the characters a file name can't hold dropped; never a hand-built name or a per-feature sanitizer. Never hand-pick the fields of a list export. A field the export needs that the list does not show is a column that starts hidden (`initialState.columnVisibility`), shown under Columns; shown, it exports. Column meta places the cells: `align: "right"` for figures (header and cell; no `text-right` wrappers), `truncate: true` for long text (one width, `DATA_TABLE_TRUNCATE_CLASS`, the whole text in the tooltip; no per-cell `max-w-*`). The actions column is `rowActionsColumn(row => buttons, { buttons })` (sr-only header, width from the button count, four at most). A row's state colour is `rowTone` (`"muted"` for a suggestion or an inactive row, `"attention"` for one with warnings), never row classes: the pinned cell repeats it from `data-dt-tone` (index.css). A row delete is `useRowDelete(rows, remove, { kind, rowId, name })` (`kind`: the row's EntityType, which its toast names) with `remove = (row, options) => deleteX(row.id, options)`: spread its `dialogProps` into `DeleteConfirmDialog`, pass its `pendingRowIds` to the table and its `ask` to the button (`rows` must be a stable array, the query's data or a memo: a new one each render resets it in a loop; a record deleted from its own dialog passes `null`). Every record delete goes through it, list or dialog: never a hand-written pending/deleting state and try/catch. The two exceptions: a purchase order's button cancels any order past draft (a status move, with its own wording), and a saved report is configuration with no History to name in the toast. The dialog asks the service what depends on every row (`entities.deleteAnalyze` reads the record's type from its public id; one without a guard has nothing) and `remove` gets `{ cascade }`, which every delete storage function and every delete schema (`deleteArgs`, `src/shared/rpc-schemas/common.ts`) take the same way; it shows the server's refusal. Columns shared across tables live beside their domain (`features/vehicles/vehicle-columns.tsx`). Cells read current handlers by listing what they read in the columns' memo deps, never through a `latest` ref. `DataTable` has NO variant — its one look is a hairline frame on the card (`border-hairline`): the header reads as the first row, its bottom rule the same `border-border` hairline as the row dividers and frame, so the whole table is one border color. Header labels are 13px medium in the muted text colour, sentence-case (no eyebrow caps), and take the text colour while their column is sorted — set once via `DATA_TABLE_HEAD_CELL_CLASS` in `data-table-styles.ts` (overrides the primitive `TableHead`'s eyebrow-caps micro-type through tailwind-merge; don't restyle per page, and don't touch the bare `ui/table.tsx` header type — dialog micro-tables still use it). The header row has NO band (`kleaf-dt-head` is only the header cells' hook); rows are divided by `border-b-hairline` rules, hover on the hover wash (`bg-fill-hover`), selected on `bg-accent-soft`. The frame is `rounded-lg` to match `Card`/`MetricTile`. Per-cell borders (`border-separate`, so sticky cells keep their rules), and TanStack column pinning of the `actions` column (useDataTable sets it) to keep row actions visible during horizontal scroll. The pinned cell is a FROSTED-GLASS panel (the shadcn/data-table29 look): a translucent fill plus `backdrop-filter: blur() saturate()` so the columns scrolling under it stay visible through it, blurred, instead of being masked. Two non-obvious invariants: (1) the blur MUST sit on the cell's `::before` (`inset:0; z-index:-1`), never on the `td`/`th` itself — **Gecko does not apply `backdrop-filter` to table cells**, so a rule on the cell silently does nothing in Firefox/Zen; set both `-webkit-` and the unprefixed property, and keep the `@supports not (backdrop-filter)` fallback that renders the cell opaque (a translucent cell with no blur shows the columns underneath SHARP). (2) `--dt-row` is the OPAQUE colour the row renders at for the current state and `--dt-glass` is that SAME colour at the glass alpha — that identity is what makes the pinned cell composite to exactly the row colour over its own row (`a·C + (1−a)·C = C`), so the actions column hovers identically to the row; tinting the glass with a *different* mix lands it several levels off. The muted and hover states are washes, so the pinned cell lays the same wash over its glass as a `background-image` (`tr:hover > td[data-dt-pinned]`), which keeps it within a fraction of a step of its row while the glass is on and exact once it is opaque; order the muted rule BEFORE the hover rule (equal specificity) so a hovered muted row takes the hover wash. The glass switches OFF entirely (blur `none`, opaque fill) once that side is scrolled to its end or the table doesn't overflow — nothing sits under the column then — via `useScrollEdges` (`ui/use-scroll-edges.ts`, the one "is there more to scroll?" reading, also behind `ScrollFades` and the dialog sidecar's arrows) → `data-dt-scroll-*` on the scroller, which flips `--dt-glass` opaque so every state (rest/hover/muted/attention) turns solid together. `.kleaf-dt-frame` keeps the frame an opaque `--dt-surface` (the card colour unless a parent sets it) so the glass has a seam-free backdrop at rest. Pinning only honors a column's DECLARED `size` — TanStack's 150px fallback would stretch action columns. Body cells never wrap (the kit sets `whitespace-nowrap`; a narrow window scrolls the table sideways, and long text truncates inside its own cell through `meta.truncate`). Header click cycles sort (no menus); a list opens on 20 rows a page, the footer always counts the rows ("Showing X of Y") and shows its page controls only when the list is longer than a page; row actions are ALWAYS-VISIBLE icon buttons (`IconActionButton`, `ui/icon-action-button.tsx`: muted at rest, the text colour under the pointer, never the accent; only a removing action, `tone="danger"`, turns red) inside `DataTableRowActions` (`ui/data-table-actions.tsx`, which marks itself `data-row-click-ignore`, so no `stopPropagation` on it), three at most: the frequent ones, then one "More actions" button that opens the record's `ActionsMenu` (`ui/actions-menu.tsx`; reference: `features/inventory/InventoryItemsTable.tsx` with `InventoryItemActionsMenu`); row-selection checkboxes only on a list with a bulk change (see the Bulk changes row below). Every row does its most obvious thing when clicked: `onRowClick` (the edit dialog when a row only has edit and delete, the detail page where one exists, a warnings dialog before the edit when the record has warnings); a row with no `onRowClick` that expands opens and closes on click and Enter. A closed record whose actions are all off (an invoiced repair order, a finished rental, a sold listing) passes `rowClickable` so its row takes no click and no pointer. The kit ignores a click that lands on a control inside the row (links included; mark anything else `data-row-click-ignore`). `onRowClick` rows get a pointer; no cell is underlined. States are props, not per-page markup: `loading` (skeleton rows under the real header), `error` + `onRetry`, `pendingRowIds` (rows being removed dim at once), `filterRequest` (filters set from outside, a metric tile's click: each new array replaces the column filters, shown in the toolbar) and, for a table with `getRowId`, a row that was not there on the last render is washed with the accent for a moment. Pure presentation micro-tables (dialog item lists) stay on the bare `ui/table.tsx` primitives, whose rows do not tint on hover (nothing happens on their click; only `DataTable` rows tint); a figure there is `<TableHead align="right">` over `<TableCell numeric>` (right edge, mono digits) or `<TableCell align="right">` for plain text, never hand-written `text-right font-mono` |
| Table controls (search + filters + columns) | `DataTableToolbar` (`ui/data-table/data-table-toolbar.tsx`) — ONE component | Never hand-roll a search field + filter popovers + column picker for a list table. Search is an expandable button unfolding a full-width field, driven by the first `meta.variant:"text"` column (or `searchValue`/`onSearchChange` when the search runs outside the column filters). Filters are faceted popovers from column `meta` (`select`/`multiSelect` + `options`); enum equality MUST use `arrIncludesExact` (`ui/data-table/filters.ts`) — TanStack's built-in `arrIncludesSome` substring-matches, so "active" wrongly matches "inactive". Numeric columns use `variant: "range"` (dual-thumb slider popover; `rangeFormatter` for currency display) with `filterFn: "inNumberRange"` (useDataTable includes the faceted min/max the slider's bounds come from). Every dropdown is modal (opening one freezes page scroll). Extra controls go in `children`. Lists are table-only: no card view, no view toggle. A table with neither search nor filters still has the toolbar, for Columns and Export CSV |
| Bulk changes of a list | `selectColumn(row => name)` (`ui/data-table-actions.tsx`) as the first column; `BulkChangeButton` in the toolbar's `children`, `BulkChangeDialog`, `BulkStatusField` (`components/BulkChangeDialog.tsx`) | Inventory's items and the store catalog only. The head's box takes every row the filters leave, on every page; the count and the save read `getFilteredSelectedRowModel`, so a ticked row that a filter hides is never changed. The feature's own dialog gives its prices and pickers (reference: `features/inventory/InventoryBulkDialog.tsx`), each starting at "Leave as it is"; the shared one shows how many records change and the first new prices, old and new, before saving. Never a bulk delete or status move: each has its own rules |
| Extra display controls | `DataTableDisplayPanel` (same file) | Display options beside Columns (lists are table-only; this is never a card view) — density switches, sort pickers, sliders — passed as toolbar `children`. It is built on **Popover, never DropdownMenu**: a Radix menu swallows Tab and roves only between menu items, which makes interactive content inside it keyboard-unreachable. Don't rebuild this panel per page |
| Search + filters on a NON-table surface | `FilterToolbar` / `FacetedFilters` (same file) | Kanban / timeline / calendar surfaces (CRM, History, Calendar) get the SAME expandable search + faceted filter popovers as list tables, driven by plain state instead of a TanStack column. `FilterToolbar` is the whole bar (search + `filters`/`filterValues`/`onFiltersChange` + `summary` + `trailing`); `FacetedFilters` is just the filter buttons, to drop into a real table's toolbar `children` when its filters feed something other than a column (e.g. server query args). Never hand-roll a search field and filter popovers for these |
| Tables (rows/cells/text/state) | `ui/data-table-content.tsx`, `ui/data-table-actions.tsx`, `ui/table.tsx`; states in `ui/state.tsx` | incl. `DataTableCodeText`, `DataTableAmountText`, `DataTableTextStack` (a name and its secondary text on one line), `DataTablePlaceholder` (an empty cell: bare `<DataTablePlaceholder />` draws the one "—"), `DataTableContactLink kind="email"|"phone"` (THE email/phone cell: a mailto:/tel: link, the phone shown spaced, the placeholder when empty; never a bare email or phone in a cell, and the CRM lead cards use it too; the desktop shell hands those two link kinds to the person's own mail or phone app, `desktop/windows.ts` and the network policy), and the action cell's `DataTableRowActions` (its buttons are `IconActionButton`, `ui/icon-action-button.tsx`, which list rows and `ActionsMenu` use too). State surfaces live in `ui/state.tsx`: `ZeroState` (replaces the whole table when the dataset is empty, and is the one boxed empty notice elsewhere too, a missing record and the 404 page included — never hand-roll `Card > CardContent py-10 > EmptyState`; the page that offers the first record's action owns it, not the table) and `ErrorState` (what `DataTable error` and the page shell draw for a failed read, wherever something could not be loaded). Filtered-empty is the kit's own `emptyContent` — not these. `ui/table.tsx` holds the bare primitives + density (`--table-cell-p*`); the list-table look lives in `ui/data-table/data-table.tsx` — restyle there, never per-page. |
| A record's own records (related list) and a party's history dialog | `relatedListPreset(related, recordColumns, hidden)` (`ui/data-table/related.ts`); `HistoryDialog` (`ui/history-dialog.tsx`) | A list table that also shows one record's rows (a vehicle's repair orders, a supplier's orders, a customer's sales) takes `related` and `emptyLabel`: the preset hides the columns naming that record and the toolbar. The same table serves the record's page (`PageSection`) and its history dialog: `HistoryDialog` is a line of `DetailFacts` over that related table, which keeps its own loading, error and empty states. Row actions show only when the owner passes their handlers. Never a second, slimmer table per party |
| Page tabs and what is under them | `Tabs` / `TabsList` / `TabsTrigger` (`ui/tabs.tsx`); `SectionHeader` without a `title` | Page tabs are text tabs: each as wide as its words, left-aligned on one hairline, the current one's line sliding to the next; hover changes the text colour only (no fill). A count goes in `TabsTrigger count={n}`, never in the label. **The tab is the title of what it holds**: a tab with one block (a table, a board) has NO heading under it, the toolbar follows directly; if that block has help text or actions, use `<SectionHeader className="pt-1" description=… actions=… />` with no title. Only a tab with several blocks titles each block. `TabsContent` stacks its blocks (`space-y-4` under the bar) by itself: no `space-y-*` on it or on `Tabs`. `keepMounted` keeps a hidden panel's state. `<Tabs orientation="vertical">` is the other look, a list of navigation rows beside the panels (Settings): same `TabsList` / `TabsTrigger`, never a raw Radix list or `NAV_ITEM_CLASS` on a trigger. Filters always sit after Search on the left of the toolbar (`leading` for filters that are not columns); the right-hand cluster is for Columns and view options only |
| Quick-add buttons beside a dialog | `.kleaf-sidecar-action` (index.css), set by `FormDialogShell`'s `quickAdd` | they float on the dimmed, blurred page, so they are solid pieces of the dialog surface, never see-through (a menu button keeps its solid surface while its menu is open). **Every record a dialog picks gets its quick-add here** (New customer, vehicle, inventory item, staff member, supplier, location, product / service): the new record is merged into the picker's options (`useAddedRecords`, `ui/entity-picker.tsx`) and picked at once. A dialog reads its own option lists, through its domain picker hook (`useCustomerPicker`, `useVehiclePicker`, `useStaffPicker`, `useSupplierPicker`, `useLocationPicker`) or `useRpcQuery`; its caller never passes them in as props. A rental's New vehicle opens the vehicle dialog on the rental fleet (`defaultOwnership`) |
| Badges / status chips | `Badge` (`ui/badge.tsx`) | universal ICON + LABEL chip (4px corners, 12px text, one `tone`: `neutral`, `info` (the default, the accent), `success`, `warning`, `danger`; one tint per status, no edge, one size). Keep `info` for the one status that matters in a list. Colour means status only: a type or module chip is `neutral`. Tones carry default icons; pass `icon` for a specific glyph or `icon={null}` for numeric count badges. A vocabulary's value (a status, a type) is always `<VocabularyBadge vocabulary={X} value={v} />`: label, tone (neutral when the value has none) and icon (else the tone's) from the vocabulary (a type vocabulary declares an icon per value, as `LOCATION_TYPE` and `SUPPLIER_TYPE` do), never a hand-built `<Badge tone={X.tone(v)}>{X.label(v)}</Badge>`. Never hand-roll `inline-flex … rounded-… border px-2` chips |
| Dialogs | `FormDialogShell` + `FormDialogFooter` (`ui/form-dialog-shell.tsx`); `ConfirmDialog` for a confirm | **The shell is the only form-dialog API.** It owns the modal: `open` and `onClose` (required; Escape, the X and Cancel all run it), `size` (`md` `lg` `xl` `2xl` `3xl` `4xl`, from `DIALOG_SIZES` in `ui/dialog.tsx`; never a `max-w-*` className), `quickAdd` (the sidecar's quick-add actions: the shell hosts the sidecar itself), `fields` (a `useFieldRegistry()`) and `showsMoney` (a dialog with prices, amounts or a document: discreet mode keeps it closed). Never wrap it in `Dialog` or `DialogSidecarHost` (lint-banned outside `ui/`), and render a conditionally mounted dialog as `open`. A dialog tells its caller it saved through ONE optional prop, `onSaved(record?)`, never `onUpdate`/`onCreated`, and a caller with nothing to do passes nothing. The one other shape is a dialog that only collects a value for a save its host runs (a report's name in `SaveReportDialog`, the image in `ProfileAvatarEditorDialog`, the amount in `features/purchase-orders/OrderPayment.tsx`'s part payment): it hands the value to a required `onSave(value)` and the host runs the save. **The body is a `div`, never a `<form>`** (the audit flags one): inside a form a Radix Select mirrors itself in a native `<select>`, which resets a value whose option has not arrived yet, so an edit dialog opened with its saved customer blank (`features/sales/CustomerSaleDialog.test.tsx` pins it). The footer's primary button is `type="submit"` and saves on click (ESLint fails a default-variant footer button with no `type`: `"button"` when Enter must not press it); `FormDialogFooter` registers it with the pane's keyboard engine (`ui/dialog-keys.ts`), and Enter presses it in the pane that holds focus (never from a textarea, button, link, combobox or open popover). Nothing is guessed from a button's variant. A refused save calls `fields.focusFirstInvalid(errors)` (or `fields.focus(name)`), which focuses the first refused `<Field name=…>` in screen order: no DOM ids, no FIELD_IDS lists. Field ids come from `useId` (`id={`${uid}-name`}`), so a sidecar pane never shares an id with its host (the audit flags a literal `id`, `htmlFor` or `aria-*` reference in a dialog file). The form is filled by `useFormFill(open, [record, …], fill)` (`ui/field.tsx`): it runs while rendering each time the dialog opens or what it shows changes, so every field mounts with its value; `fill` sets every field, blank defaults included, so nothing resets on close. Never a fill `useEffect`, a hand-kept `filledFor` state or a reset-on-close branch; effects stay for loading (a fetch, a camera). **A form's state is plain `useState` plus `useFormErrors` (`hooks/use-form-errors.ts`)**, the one form-state path (no react-hook-form): it holds the registry (`form.fields`), the per-field errors, `clear(name)` for a field being edited, and `check(schema, values, { also, name })`, which parses with the form's zod schema, puts each refused field's message under it, focuses the first, toasts a refusal that has no field on screen, and returns the parsed data (send that, not the raw state). `also` adds what only the form knows (a picker left empty), so its refusals show with the schema's at once; `name` maps an issue path (`items.0.quantity`) to the field name when lines are named by their own key (`CustomerSaleDialog`). A form's Field names are the schema's keys, so a refusal lands under its field; there is no `validateInput` and no hand-written "is required" map beside the schema. Any other dialog that saves a record does the save itself and hands the saved record to `onSaved` (`CatalogItemDialog` reads its case from its props: an `item` is edited, a `template` is added from, neither is a hand-typed item; there is no `mode` prop). The title is left-aligned; the footer's actions sit at the trailing edge, primary last, and stay in reach (sticky) while a long form scrolls. The body scrolls only when the form is taller than the viewport cap: `DialogScrollBody` reaches 12px into the dialog's padding and pads it back (the footer, tagged `data-dialog-footer`, takes that bottom room in its own padding), so focus rings, halos and hit areas at an edge are never clipped and never make a form that fits scroll; never add per-dialog `max-h`/`overflow`/padding overrides or `before:right-0` hit-area guards. A refused save goes to a destructive toast (title+description), not an in-dialog div; a field that is wrong says so under itself (`FieldError` + `aria-invalid` + `aria-describedby`, as in `CustomerDialog`). **`FormDialogFooter` must be a SIBLING after the content wrapper**, never nested inside a `space-y-*` div. When a dialog closes, focus goes back to the button that opened it, even a table row's button rendered again meanwhile (`ui/return-focus.ts`, built into `DialogContent` and the sidecar host; rows carry `data-row-id` for it). What was pressed comes from the one opener tracker, `lib/opener.ts`, which the dialog's entrance (`lib/opened-from.ts`) reads too; never add another window press listener for it. While a sub-view is open (an editor inside a list dialog) the dialog passes `onBack`, and Escape and the X step back to the list instead of closing (`PriceListsDialog`, `FiscalDocumentsDialog`); discreet mode still runs `onClose` on a `showsMoney` dialog. A dialog rendered inside a sidecar pane's content (a confirm, a scanner) opens as its own modal, never as another pane. `allowDismiss={false}` only stops an outside click from closing; a leading destructive `ghost`/`danger` button (`className="mr-auto"`, as in the CRM lead dialog) is never pressed by a key. A pane does not host its own sidecar. The sidecar's quick-add buttons are raised `outline` cards (module icon, label, a trailing plus) beside the host: readable on the dim, smaller and less lifted than the dialog. The command palette is the one raw `DialogContent` (`size="2xl"`, anchored by `.kleaf-palette`) |
| Confirm and hold-to-confirm | `ConfirmDialog` (`ui/confirm-dialog.tsx`); `DeleteConfirmDialog` for a record delete | the confirm mode of the shell: `role="alertdialog"`, no X, focus on the hold button, the footer is Cancel plus a hold-to-confirm button (`destructive` for a removal). Leave `onConfirm` out for a notice with only Cancel; pass `loading` while it runs (Cancel is disabled meanwhile). `DeleteConfirmDialog` adds the cascade preview and says "You can undo this from History." by default; `detail` adds what that sentence cannot say (what stays behind) before it, and `description` replaces it only for a delete History cannot undo (never "permanently" on a soft delete). Never compose a confirm from `FormDialogShell` + buttons (it has no confirmation prop; `ConfirmDialog` builds on `ConfirmationShell`), and there is no `AlertDialog`. `confirmDisabled` keeps the hold button showing but off (a box to tick first) |
| Row-level "…actions" | `ActionsMenu` (`ui/actions-menu.tsx`) | A record's rarer actions are ONE dropdown, wherever it is opened: a row's More actions, or a detail dialog's sidecar Actions button (`SidecarAction.menu`, the `ActionsMenu` `trigger` is the sidecar button). `ActionsMenuSection`s with a rule between groups, every action listed, one that cannot run now greyed with its reason in its tooltip (`aria-disabled` + `data-tip`, so it still takes the pointer); the pick runs once the menu has closed. A pick that needs input of its own opens a small form dialog (in a sidecar: `openPane`, which shows the action's `render`). Never a pick-one-then-Apply dialog. A menu is never narrower than its button (built into `DropdownMenuContent`). A card whose only rarer action is Delete shows a Delete button instead of a menu. Each option's `tone` says what the action means (`danger` turns it red), never a module's colour |
| Status in a table row | `StatusSelect` (`ui/status-select.tsx`) | The status badge itself opens a menu to move the record to another status, one line tall so the row stays one line. Use it when the change is a plain status move with no extra input; a move that needs input or has side effects stays in the record's `ActionsMenu`. Its options and its one runner come from `useStatusChange` (`hooks/use-status-change.ts`: the vocabulary, the row's `StatusMachine` and `save` for a plain move): each status carries its badge tone, and a status the row's machine does not reach by a plain move (completed or invoiced repair order, a completed rental, sold, anything out of a final status) is listed but disabled. The status menu makes plain moves only: a dedicated action (Complete and Invoice on a repair order, Mark as sold, return a rental) is the row's own icon button, run through the hook's `act`. The hook also owns the busy row (`actingId`) and the confirmation and error toasts, and `act` runs the row's other actions the same way; never a per-table `if (next === …)` chain. Reference: `features/vehicles/RepairOrdersTable.tsx` |
| Dialog footer buttons | icons required; the dismiss button is `FormDialogFooter`'s | `<FormDialogFooter cancel="Cancel" busy={saving}>` draws the Cancel (or `"Close"`) button first, disabled while `busy`, running the dialog's `onClose` (`onCancel` for a sub-view's own step back); a Delete or Back that leads the row goes in `leading`. Never hand-write the dismiss button. A form's save is `SaveButton` (same file): `type="submit"` built in, so Enter presses it, a floppy disk, or a plus with `isNew` for a record not saved yet; the dialog gives only its label, `onClick`, `loading` and `disabled`. Never a hand-built `<Button type="submit">` with a save icon. Every other footer button carries an action-matched Phosphor icon (`XIcon` cancel/close, `FloppyDiskIcon` save, `PlusIcon` add/create, `CheckIcon` confirm/apply, `TrashIcon` delete, `PaperPlaneRightIcon` send, `DownloadIcon` export). While the action runs the button is `loading` (the spinner takes the icon's place; the label does not change); never swap in a `LoadingSpinner` by hand |
| Section headers | `SectionHeader` (`ui/section-header.tsx`); card titles: `CardTitle` | don't hand-roll `<h2/h3 className="text-lg font-semibold">` |
| A record's note about what made it | `recordNote(record)` / `describeRecordSource(record)` (`lib/record-source.ts`) | The service never stores words about a record's own source ("From quote X", "Repair order X", "Opening stock", "Auto-replenishment draft"…): it stores the source, `sourceType` + `sourceId` on a sale (quote, repair_order, rental_agreement, vehicle_sales_listing) and `sourceType` on an order (auto_replenishment); a stock movement's is its `referenceType`/`referenceId` (`stockMovementSource`). Wherever a note shows (tables, details, search, CSV) read `recordNote(record)`: the owner's own note, else the source worded in the window's language. A new source adds one line to its `WORDING` table, never a stored string. A document's source details (`sourceMetadata`) are stored as `{ key, value }`, the key one of the document wording's `source` labels, and worded in the document's language when shown (`invoice-document.ts`), so a language change re-words them; its sale's source is one of them (`saleSourceMetadata`, `service/src/routes/invoices.ts`). A walk-in customer's name is stored wording, marked `walkIn: true` on the customer snapshot and re-worded by `updateInvoiceLanguage`. Line text built from the wording when the document is made (an unnamed line's `template.item` or `source.repairWork`, the `source.rental` prefix, the `source.vin` note) is stored text and keeps the language the document was made in; a language change does not re-word it |
| What a failure says | `errorText(error, fallback?)` and `errorToast(title, error, fallback?)` (`lib/errors.ts`) | THE one place a failure is worded: a coded failure (the transport's `RpcError`, a desktop shell reply's body; codes from `src/shared/errors.ts`) by the window's own text for its code (`CODE_TEXT`: a wrong passphrase, a service that did not answer, a record gone, a version conflict, a blocked delete naming what still uses the record), else by the service's message translated (its `key` and `params` when it has slots); `INTERNAL_ERROR`, or anything that is not an error, by `fallback` (an English key; "Something went wrong. Please try again." when none). A failed action is `errorToast(t("Couldn't …"), error)`: the title says what failed, the coded reason (or the generic sentence) why. Pass a `fallback` only when it adds an instruction the title lacks (reload the pipeline, the image could not be read), never a sentence restating the title. Never `error instanceof Error ? error.message : …`, never a fixed description that drops the reason, never `console.error` beside the toast, never `catch {}`. Compare codes with `codedError(error)?.code`, never message text. A read that fails shows its error (`DataTable error`, the page shell's `reads`, `ErrorState` with `onRetry` inside a dialog section), and a save that would drop what failed to load waits for the retry (`InventoryItemDialog`'s supplier links). A version conflict reaches `VersionConflictDialog` through `useSave` (`hooks/use-save.ts`), never a global listener or window event. The desktop main process words a service message with `messageText` (`src/shared/errors.ts`), the same template-and-params rule |
| Toasts | `toast()` (`lib/toast.ts`, the store: how long a toast stays, recording it in the notification history, limits from `shared/notification-limits.ts`), drawn by Sileo (its look comes from the `--toast-*` tokens and the `[data-sileo-viewport]` rules in `ui/toaster.css`; never restyle a toast per call) in `Toaster` (`ui/toaster.tsx`, the viewport, mounted inside the business file gate and the router; it connects to the store and is the only file that knows Sileo); related actions from `toastLinks` / `retryAction` (`lib/toast-actions.ts`) | `import { toast } from "@/lib/toast"` and call `toast({ title, description, variant, actions })` (there is no hook); it returns `{ dismiss, update }`. Variants: `default`/`success`, `destructive`, `warning`, `info`. A toast about a record or a fixable problem carries `actions`: a `toastLinks` action follows a link (a record's own page, `?invoice=`, `?lead=`, a `?tab=`, else its list; History after a deletion; Settings' About section) and only its link is kept in the notification history; `{ label, onClick }` (Try again, Restart to update) is live only and keeps the toast until dismissed. Never hand-write `{ label, to }`: a new destination is a new link target (`src/shared/links.ts` + `resolveLink`). Labels are English keys (the toast and the notification center translate them). A record's save or delete confirmation is never worded per dialog: `recordSavedToast(kind, { isNew, name, id, link })` and `recordDeletedToast(kind, name)` (`lib/record-toasts.ts`, `useRowDelete` calls the second) title it Created / Changes saved / Deleted (`completed: true` titles it Completed, for an order fully received), name it "<kind>: <name>" from `ENTITY_TYPES` (a `recordKind` picks a name from the entry's `kinds`: an expense is a purchase order whose kind is "expense", so it reads "Expense" in its toasts and in History) and link it to the record (`entityLink(kind, id)`, or `link` when it was saved from another place) or to History after a delete. Never import `sileo` outside `ui/toaster.tsx` (ESLint fails it), never pass a toast an `id` unless it replaces itself (Sileo replaces toasts that share one), and never invent a deep link a page does not read |
| Keyboard shortcuts | the keyboard layer, `lib/keyboard-macros.ts` (`installKeyboardLayer`, installed once by `Layout` with the shell's actions) | Every global shortcut is matched there and nowhere else: Ctrl/Cmd+K (palette), "/" (the showing search, else the palette) and the master-key macros (pages, Dashboard, master + / for a collapsed table search, the page's tabs, Backspace toggle/peek). One typing rule (`isTextEntryElement`) and one overlay rule (`isOverlayOpen`: a dialog pane open per `ui/dialog-keys.ts` `isDialogOpen`, or a popover); the front dialog is `frontPane()` from the same registry, never a DOM query. A control a shortcut reaches registers a handle with it: `SearchField` (`registerSearchField`, unless `shortcut={false}`), the table toolbar's Search button (`registerSearchOpener`), `TabsList` (`registerTabBar`, which picks a tab through the `Tabs` value, never a synthetic event). Never find a control by a data attribute or click it to reach it. The master key is a store there (`useMasterKey`, `setMasterKey`, `useMacroHeld`, `useMacroLabel` for a chip), named one way per platform by `masterKeyLabel` (`currentPlatform()` is the one Mac/Windows/Linux check); `ui/` reads it from lib, there is no macro context. A dialog's Enter is the dialog engine's (`ui/dialog-keys.ts`), and a menu's own keys stay in the menu |
| Empty states | `EmptyState` (`ui/state.tsx`) + `StaticModuleIcon` | an icon tile, title, one line and the action; it has no frame of its own, so put it in the `Card` or table it explains. `action` lays out one button or several side by side (pass a fragment, outline first and the primary last). A short list inside a dialog or section with nothing in it yet is one quiet `EmptyLine` (same file), never a hand-typed muted `<p>` |
| Content that slides open and shut in place (card details, a toolbar's search field) | `CollapsibleRegion` (`ui/collapsible.tsx`) | shut, it is `inert` as well as `aria-hidden`, so nothing focusable sits in a hidden region; never hand-roll an `aria-hidden` max-height or grid-rows wrapper |
| A desktop-only component | `desktopOnly(Component)` (`components/desktop/desktop-only.tsx`) | a card, toggle or notice that needs the desktop shell is exported wrapped in `desktopOnly`: it reads `desktop` itself and renders nothing in the dev web build. Callers render it bare (`<UpdateSettingsCard />`), never `api={desktop}` or `{desktop ? … : null}`; tests pass their own `api`. A component that still works without the shell (About, window controls) takes `api = desktop` as an optional prop instead; a call with a web fallback is a lib function (`copyText` in `lib/desktop.ts`, `openEmailDraft` in `lib/download.ts`), so features never test `desktop`. A desktop-only Settings tab is `desktopOnly: true` in `MODULES` |
| A stored field's label | `FIELD_LABELS` (`src/shared/field-labels.ts`) | a field shown on several surfaces (its dialog field, table column, detail fact, import column, document line head) reads one key from here: a unit cost (an inventory item's `costPrice`, a supplier link's cost, an order line's), a selling price (`sellingPrice`, a catalog item's `defaultPrice`), an order line's quantity, a licence plate. Never a second wording of the same field on another surface; an import field that files often head differently lists those headers in its `aliases` (`src/shared/import-fields.ts`) |
| How a record kind is worded (add, edit, search, pick) | `RECORD_WORDING` (`lib/record-wording.ts`) with `AddRecordButton` (`ui/add-record-button.tsx`), `dialogWording`, `addWording`, `pickerWording` | each record kind declares its texts once, as full English keys in sentence case (never a templated noun, so every language words each kind in its own grammar): `add` ("Add customer", "Record a sale", "Close the register") is the page's add button and an empty list's action (`<AddRecordButton kind="customer" onClick={…} />`, the animated plus built in), the command palette's quick create (`QUICK_CREATE`), a picker's quick-add (`addWording`) and a new record's dialog title and save button; `edit` ("Edit customer") is a saved record's dialog title and every Edit action, whose save button reads "Save changes" (`dialogWording(kind, isNew)` gives both); `search`, `pick` and `none` are the list's and the picker's. Never type a record's add or edit label in a page, dialog or picker |
| Page shell (THE page) | `ServicePageShell` (`components/ServicePageShell.tsx`) with `useSetPageActions` (`context/PageActionsContext.tsx`) | every module page: it takes the page's `module` id and hands the module's registry label (`MODULES[id].label`, the sidebar's word) to the page head as the page's one `h1`; pages never restate that label, and only a page that is no module (Not found) passes `title`. It then lays out `metrics` and the content. The page passes its `useRpcQuery` results as `reads` and the shell words every load state from them, never the page: while one is pending it draws the page's skeleton (`skeleton` for a page that is neither a list nor a detail page); when one failed with nothing loaded, the `ErrorState` whose Try again refetches the failed reads (`onRetry` only when a retry needs more); when a refresh failed over loaded data, `StaleDataNotice` above the content. So a failed read never reads as a missing record, and no page hand-writes the ternary or the notice. A read that belongs to one tab, not the page, keeps its own notice in that tab. Anything else (no records yet, a missing record) is a `ZeroState` in the content. A detail page also passes `breadcrumbs`, `media` and `description`; `width="narrow"` is for settings and step-by-step pages. Page actions go to the page head through `useSetPageActions`, primary last. A page and its header share the centred content column (`--content-max`). Secondary actions in the page head use ghost styling. There is **no per-module accent**: no page sets a background, a kicker or a tint (`DESIGN.md`, "Recipes") |
| Page heading, breadcrumbs, key facts | `PageHeader`, `Breadcrumbs`, `DetailFacts`, `FactList` (`ui/page-header.tsx`); `PageSection` (`ui/section-header.tsx`) | `PageHeader` is what puts a title in the page head (the shell calls it; Settings calls it directly). `Breadcrumbs items={[{label, to}, {label}]}`: two levels, never an "Operations" level. `DetailFacts` is the one line of label/value pairs under a detail heading; `FactList` a block of them in a card, with no icon or tint per row; `PageSection` a titled part of a detail page |
| A record's identity (customer, supplier, vehicle) | `RecordAvatar`, `avatarFallback`, `initialsOf`, `NotRecorded`, `AddressFacts`, `RECORD_LINK_CLASS` (`ui/record.tsx`); the heading's status badge is the shell's `badge` (`PageHeader`, `SectionHeader` and `PageSection` take one too) | one picture rule everywhere: the photo, else a person's initials, else the record's type icon (`RecordAvatar` in a list row; on the detail page `RecordPhoto` (`profile-avatar/RecordPhoto.tsx`) with `fallback={avatarFallback(name, icon)}` and `save`, which owns the update/remove menu, the editor and the toasts). An empty fact is `<NotRecorded />`; an address is `AddressFacts` (country, then the rest); a link in a fact (an email, the owner's page) takes `RECORD_LINK_CLASS`. Never hand-compose a title + badge span or a `notRecorded` span |
| The shell: sidebar, page panel, page head | `Layout.tsx`; the sidebar's contents are `NAV_GROUPS`, derived from the module registry (`lib/modules.ts`) | add or move a module in `MODULES` only (its `group` and its place in the list order the sidebar and the master-key number shortcuts). Layout alone sets the window title (`kleaf - <module label>`, from the registry): never set `document.title` in a page. Never render a page title or a page-level action bar inside a page, and never add a card page of links: the sidebar lists every module. The page panel (`[data-shell-scroll]`) is the scroll container, not the window: scroll it, listen to it (`SettingsPage` captures scroll on `window`), and stick things under the pinned strip at `top: var(--page-strip-h)`. Its head is sticky with a negative top (`.kleaf-page-head`, `data-stuck` once pinned). The sidebar is open or hidden altogether (`data-state="closed"`, remembered in the `sidebarCollapsed` preference): there is no icon rail and no width at which the shell forces a layout. The top bar (`[data-topbar]`, the window's title bar) holds what is always there: the one sidebar toggle (`[data-sidebar-toggle]`, `aria-expanded`) and the logo on the left, after the traffic lights on macOS; the search (`[data-command-center]`, opens `CommandPalette`) in the centre; the notification bell (`NotificationBell`, `components/notifications/`) and the window buttons on the right. The bell opens the notification center (`NotificationCenter`, `#kleaf-notifications`): beside the page from a 1360px window (`.kleaf-shell-frame` gives up `--notifications-room`), over it below that; the root carries `data-notifications-open` while it is open, which also moves the toasts left of it. Put nothing that belongs to a page there, and never give the page head a sidebar button again. The window is never smaller than 1024 by 680 (`minWidth`/`minHeight` in `desktop/main.ts`), so the shell has no narrow-window code path |
| A printed document (preview, PDF, print, email draft) | a `PrintedDocument` view model per kind (`lib/printed-document.ts`, `features/invoicing/invoice-document.ts`, `features/quotes/quote-document.ts`, …) drawn by `DocumentSheet` / `DocumentPdf` (`components/documents/`) and acted on by `DocumentActions` / `useDocumentActions` | never a per-kind PDF template, preview component, palette, `Font.register` or print effect; a new kind is a new view-model builder. List, menu and metric code asks the kind's builder module (`isDraftInvoice`, `invoiceDisplayNumber`, `invoiceCurrency`, `quoteDisplayNumber`) instead of re-reading the record's fields |
| Issuing an invoice from a source (repair order, rental, vehicle sale, customer sale) | `InvoiceDraftDialog` (`features/invoicing/`) | the source's own fields go in as children; the dialog owns language, dates, notes, payment method, Save draft and hold to issue. Never a second issue dialog. Each source's feature wraps it once (`RepairOrderInvoiceDialog`, `SaleInvoiceDialog`, `CloseRentalDialog`, `MarkSoldDialog`) and a page never composes it inline; `RepairOrdersTable` owns its invoicing, so every list of repair orders can invoice one |
| A document's language and figures | `DocumentLanguageSelect` (`components/documents/DocumentLanguageSelect.tsx`; the kinds and languages in `components/documents/document-kinds.ts`); `src/shared/document-format.ts` | the language an invoice, quote or reminder is written in: `value` + `onChange`, inside a `Field` whose `FieldLabel` names it (or `aria-label` where there is no label). Never map `DOCUMENT_LANGUAGE_OPTIONS` into a `Select` by hand. A document prints its figures with `formatDocumentMoney` / `formatDocumentDate` / `formatDocumentPercent` / `formatDocumentNumber` in the business's format (`documentLocale`, whatever the document's language) and its currency's decimals, the window's sheets and the service's letters alike; the screen's formatters take no document locale |
| Charts in a card | `ValueLineBarChart` (`ui/value-line-bar-chart.tsx`); `CHART_COLOR`, `CHART_HEIGHT`, `CHART_X_AXIS`, `CHART_Y_AXIS`, `CHART_BAR`, `compactTick` (`ui/chart.tsx`) | Any other cartesian chart (the report builder) spreads the same axis and bar recipe and formats its values like its table: a money metric's axis takes `compactTick(v, currency)` and its tooltip a `valueFormatter` in each point's own currency, so discreet mode hides them. THE bar chart: it brings the card header (`title`, `description`, `headerAction`), works out the `average` itself (never pass a precomputed one), draws the value axis when given `formatAxis` (usually `compactTick(v, currency)`), `highlightMax` for neutral bars with one accent, `empty` for the no-data state, `size` from `CHART_HEIGHT`. A chart it cannot draw (the report builder's line, area and pie) still takes its colours, height and ticks from `ui/chart.tsx`: never an `"hsl(var(--…))"` literal, a `h-[NNNpx]` chart height or a hand-made `k` tick (the class audit flags all three) |
| Page width | `.kleaf-shell-content` and `.kleaf-page-head-col` (`components/layout.css`), `.kleaf-page` (index.css) | The centered column uses `--content-max`; keep tables, boards, calendars and charts within it. Wide tables scroll inside their frame. |
| Window buttons and menu (Windows, Linux) | `WindowControls` (`components/desktop/WindowControls.tsx`), `.kleaf-window-control` (`components/layout.css`), `.kleaf-drag` / `.kleaf-no-drag` (index.css) | the window is frameless: the shell's top bar, the page head and the gate's logo bar drag it. Anything new that opens over those bars must be `no-drag` (dialogs, overlays, poppers, toasts, the tooltip and the notification center already are) |
| Loading | `PageSkeleton`, `DetailSkeleton`, `DashboardSkeleton`, `MetricTilesSkeleton`, `LinesSkeleton` (a block of a dialog or panel: `count` text lines, `columns={2}` for two columns, or `controls` for field-high rows), `SkeletonRegion` (`ui/skeleton.tsx`); `ChartSkeleton` (`ui/chart.tsx`, at the chart's `CHART_HEIGHT`); a bare `Skeleton` is for these primitives only (ESLint fails its import outside `ui/`), so a new shape is added there, never hand-stacked in a feature; `DataTable loading`; `MetricTile loading`; `Button loading` | content that is loading keeps its shape; a spinner (`LoadingSpinner`) is only for an action in progress. Never a "Loading…" line or a centred spinner for a page or a list |
| Tooltips | `TooltipLayer` (`ui/tooltip-layer.tsx`), mounted once in `App`, is the only tooltip; its look is `.kleaf-tip` (index.css) | any element with `data-tip="…"`. `Button size="icon"`/`"icon-sm"` sets it from its `aria-label`, so every icon-only button needs only the `aria-label` |
| Motion | the `--dur-*` / `--ease-*` tokens and the named classes `kleaf-page-in`, `kleaf-pop`, `kleaf-dialog-pop`, `kleaf-sidecar-pane`, `kleaf-overlay`, `kleaf-row-in`, `kleaf-skeleton` (index.css) | built into the primitives (`DESIGN.md`, "Motion"). Never write a duration or a curve by hand, never `transition-all`; a new floating layer takes `kleaf-pop`, a new modal `kleaf-dialog-pop` (plus `kleaf-dialog-firm` for a confirmation) and the `DialogOverlay` (its `.kleaf-overlay`), with no `duration-*` class on it (tailwindcss-animate makes that an `animation-duration`). The long durations are tokens too (`--dur-scene`, `--dur-highlight`, `--dur-shimmer`; a hold to confirm fills over `--hold-time`, set on the button from `HOLD_TIME` in `ui/hold-button.ts`). Script-driven motion uses `lib/motion.ts`: `prefersReducedMotion()`, `motionMs("--dur-slow")` (reads the token, no restated fallback) and `INDICATOR_SPRING`. `transition-colors` leaves the background out (hover washes never fade, no global patch); a background that should fade names it in `transition-[…]` |
| Settings pages | `SettingsStack`, `SettingsSection`, `SettingsPanel`, `SettingsRow`, `SettingsEmptyState` (`ui/settings-panel.tsx`) | a stack of titled sections, each one panel of rows: label and one-line description at the leading edge, the control at the trailing edge (`stacked` for a wide control). A section edited as a whole has one `SettingsSaveButton` in its `actions` (disabled until something changed, named "Save <section>", with "Discard changes" beside it when the section can be reset); a dangerous setting is the last section. No cards of cards (`DESIGN.md`, "Settings page"). Each section is its own card component that reads `useSettings()` and keeps its own form state (the page only lays them out). Every settings write is in `src/features/settings/settings-storage.ts`, and every save goes through `useSave()` (`hooks/use-save.ts`): `save(write, done)` toasts "Changes saved" (or `done`) or "Couldn't save changes" with the reason and resolves to whether it saved; `write` may be an RPC write or a desktop shell call (a reply that is not 200 fails). Never hand-roll the saving flag and the two toasts |
| Steps of a flow | `StepProgress` (`ui/steps.tsx`) | "Step n of N" over a bar per step; the gate's setup uses it |
| Module icons | Phosphor icons (`ui/phosphor-icons`); a module's icon is `MODULES[id].icon` (`lib/modules.ts`) | import every glyph from `ui/phosphor-icons` under Phosphor's own name (`TrashIcon`, `MagnifyingGlassIcon`), one export per glyph; the icon type is `PhosphorIcon`. ESLint bans importing `@phosphor-icons/react` anywhere else; add a missing glyph to the barrel. icons do not move on hover. The one exception is `AnimatedAddIcon` (`ui/animated-action-icon.tsx`), the add mark of a page's primary (green) button: it lands on the spring and turns a quarter while hovered (`.kleaf-animated-plus`, index.css). Module icons are neutral grey everywhere (sidebar, tiles, empty states): a module has no colour. Empty states use the still `StaticModuleIcon`; the loader is `LoadingSpinner` (`motion-safe:animate-spin`). Never add an icon pack, a Lottie player or per-icon animation files |
| Product selector | `ProductPicker` (`ui/product-picker.tsx`, on `EntityPicker`) | THE way to pick a product, service or inventory item: a document line (quote, sale, repair order), a purchase order's items, a catalog item's components and bundle items, a price list tier. Each option reads name, then code · details (unit, stock, price) and is searched by all of it. To add on pick, give no `value` and act in `onChange` (purchase orders, components). An item passed as `inactive` (a deactivated catalog item) is never offered for a new pick but stays, marked, where a line already has it: the one inactive rule, so callers pass every item and never filter inactive ones themselves. Its options come from `catalogPickerItem(item, currency)` (`features/products-services/catalog-picker.ts`) and `inventoryPickerItem(item, price, currency)` (`features/inventory/inventory-picker.ts`), and the quick-adds from `catalogQuickAdd(onSaved)` / `inventoryItemQuickAdd(onSaved)` (`catalog-quick-add.tsx`, `inventory-quick-add.tsx` beside them): never map an item to a picker option or build its quick-add in the dialog. Never a `Select` of catalog items or a hand-built search list |
| A field that acts on a scanned barcode | `ScanField` (`features/inventory/ScanField.tsx`) | `items` (id, name, barcode, what tells two apart), `onScan(id)` and `notFound(code)`; it owns Enter, the camera, the choice between items with one barcode and keeping the cursor for the next scan |
| Inputs/controls | `ui/input.tsx` (`Input`; `NumberInput` for numbers, with its steppers — never `<Input type="number">`, lint flags it), `MoneyInput` (a `NumberInput` with the currency), `PercentInput` (`ui/percent-input.tsx`: a `NumberInput` with "%", 0 to 100 from `PERCENT` in `src/shared/rounding.ts` unless the field says otherwise; its label never repeats the "%"), `date-picker-field`, selects — all sized by `--control-h` | icon buttons beside inputs: `size="icon"` matches automatically. The field surface (box, edge, fill, type, transitions) is the one `.kleaf-field-control` rule in index.css: a control adds only its size and padding, never restates `rounded-md border border-input bg-input`. Every state is in the primitive (`DESIGN.md`, "States"): hover, pressed, the one focus ring, disabled, invalid (`aria-invalid`), with a 32px hit area at least (40px for the primary button). No ring is ever cropped (`DESIGN.md`, "Focus-visible"): scrollers keep `scroll-padding: var(--focus-room)` (base rule), a box that clips to animate uses `overflow-clip` + `overflow-clip-margin`, and what fills a clipped frame draws its outline inside; never wrap controls in `overflow-hidden` |
| Buttons | `Button` (`ui/button.tsx`) | `default` (the one green primary: medium weight, `shadow-action`), `outline` (transparent, `border-strong` edge), `secondary` (the solid neutral fill), `ghost`, `quiet` (a ghost whose text rests muted: the shell's and a panel's tool buttons), `quiet-danger` (a quiet button that turns red under the pointer: a table row's delete, via `IconActionButton tone="danger"`), `danger` (a ghost in red: a removing action that is not the hold-to-delete, e.g. a dialog's leading Delete or a settings Revoke), `destructive` (solid red; it no longer implies a hold: `holdToConfirm` + `holdLabel` make any button press-and-hold, and `ConfirmDialog` sets them), `search` (the top bar's search button: a sunken box with a hairline edge), `link`. Sizes: `default`, `sm`, `icon`, `icon-sm`; there are no area-specific sizes (a settings row's fixed-width action passes `className="w-60 shrink-0"`). Hover is the wash, `aria-pressed`/`data-state=on|open` the selected wash, all in the variant. The button sizes its icons (`[&_svg]:size-4`): never pass `h-4 w-4`/`size-4` to an icon inside a Button. The same holds for every primitive that holds an icon: menu, select and command options (`.kleaf-option svg`), field triggers, `SegmentedControl` items (which also own the icon-label gap), `Badge`, `Alert` and `EmptyState`. A destructive menu item is `variant="danger"`, never a `text-destructive` className. `loading` puts a spinner in the icon's place and keeps the label, or shows the caller's `loadingLabel` (translate it in all six files). Never restyle a button's colour, weight or text size from a consumer (no `text-destructive` on a ghost: use `danger`) |
| Pressed toggles | `Toggle` (`ui/toggle.tsx`, Radix) | a button that stays on (`pressed`, `aria-pressed`): weekdays, date presets, saved reports, staff chips. Rest quiet, hover wash, on = selected wash + heading colour; `variant="outline"` adds an edge. One choice of a few is a `SegmentedControl` (sunken track, the chosen segment a raised chip, `.kleaf-segment-indicator`). Never fake a toggle by flipping a Button's `variant` |
| Navigation rows | `NAV_ITEM_CLASS` (`ui/nav-item.ts`) | the sidebar links, the Settings link and Settings' section tabs: muted at rest, hover wash, current (`aria-current="page"` or an active tab) on the selected wash in the heading colour at medium weight, flat (no chip, edge or shadow). A plain class string so it merges over `TabsTrigger` |
| Frames | `.kleaf-frame` (index.css) | THE bordered box at the cards' radius: `Card`, `SettingsPanel`, the calendar and schedule frames (`@apply kleaf-frame`) and the skeletons standing in for them. Never type `rounded-lg border-hairline border-border bg-card`; the field-inset rules recognise `.kleaf-frame` |
| Floating surfaces | `.kleaf-popup` (index.css) | popover, dropdown menus, select lists, the toolbar's filter popovers, chart tooltips: `bg-popover`, a hairline `border-strong` edge, `--radius-popup` (8px), `shadow-lg`. `PopoverContent` already has it: never restate it on a consumer; a third-party popup (FullCalendar's "+more") takes it with `@apply kleaf-popup`. Every `Popover` is modal by default (`ui/popover.tsx`): it holds its own scroll lock, so the wheel scrolls its lists even over a dialog, whose lock would swallow it; never add a wheel handler to a popup list, and test a popup's wheel in e2e (`staff.spec.ts`), jsdom has no scroll lock |
| Modal surfaces | `.kleaf-dialog-surface` (index.css) | `DialogContent` and a sidecar pane (the overlay's dim and blur are `.kleaf-overlay`): the card, a hairline `border-strong` edge, 12px, `shadow-xl` |
| Notices | `Alert` + `AlertTitle`/`AlertDescription` (`ui/alert.tsx`) | an inline notice in a dialog or a page (`tone`: `neutral` (default, a sunken box), `warning`, `danger`: their tone's tint); a warning or danger notice leads with its tone's `TONE_ICON` by itself (`icon` for another glyph, `icon={null}` for none), so text goes in `AlertDescription`/`AlertTitle`, never a hand-placed glyph. Pass `role="note"` for a notice present from the start. Never hand-roll a warning box |
| Stacking | `--z-*` (index.css) as `z-shell`, `z-titlebar`, `z-dialog`, `z-dialog-nav`, `z-popup`, `z-toast`, `z-tooltip` (tailwind) | the one layer order: shell bars and panels, dialogs (and the sidecar's scroll buttons), menus/selects/popovers, toasts, the gate, tooltips. Order inside one component stays local (`z-[1]`, `z-10`). ESLint fails a bare `z-[NN]` |
| Breakpoints | `xl` only (`screens` in `tailwind.config.ts`) | the window is never narrower than 1024px, so there is no `sm:`/`md:`/`lg:` (or `max-*`): write the class that applies at 1024px bare. Tailwind no longer generates those prefixes, and ESLint fails one |
| Type scale | Tailwind `text-micro` (0.625rem), `text-mini` (0.7rem), `text-xs`, `text-control` (0.8125rem), `text-figure` (0.78rem), `text-sm`, `text-title` (0.9375rem), plus the default steps | `micro`: initials, count pills, key caps; `mini`: micro-headings over a table or command group; `figure`: a table's mono figures (the `DataTable*Text` helpers); `title`: `CardTitle` and `Text variant="sectionTitle"`. ESLint fails a bare `text-[N rem]` (the paper invoice in px is the one exception). A stylesheet takes the same steps with `font-size: theme(fontSize.control)`, never a rem literal (the big calendar's `calendar.css` is still literal until its rebuild) |
| Tones | `Tone` + `TONE_TINT` / `TONE_TEXT` / `TONE_FILL` / `TONE_ICON` (`ui/tone.ts`), `NOTIFICATION_TONE` for a toast or notification kind; `.kleaf-tone-neutral\|info\|success\|warning\|danger` (index.css), `--tone-tint` | ONE status vocabulary (`neutral`, `info` = the accent, `success`, `warning`, `danger`) for `Badge`, `Alert`, `ActionsMenu`, `MetricTile`, the metric charts (plus `soft`, a second data part), `ColorDot tone`, notice icons and status text. A tint (chip, box, icon tile) is `TONE_TINT`, coloured text or an icon `TONE_TEXT` (warning text is `text-warning-foreground`, never `text-[hsl(var(--warning-foreground))]`), a dot or bar `TONE_FILL`, the status glyph `TONE_ICON` (Badge, Alert, ErrorState, the toaster and the notification centre all read it, so a toast and its notification entry match). Never write `bg-success/10`, `text-destructive` on a status or a local tone table by hand |
| Inset by the corner | `px-[var(--radius-lg)]` (or `mx-`), built into the primitives | Anything attached above or below a rounded bordered box (a table's toolbar, the tab bar over it, a section label, an expanded row's label) sits in from the box's edge by the box's corner radius, so it lines up with the straight part of the border instead of hanging past the curve. Built into `SectionHeader`, `DataTableToolbar`, `TabsList`, `DataTableExpandedPanel`, `FieldLabel` (as a `Field`'s own label), a control's hint/warning/error in a `Field` (index.css), `FieldSection stacked` (its title over a box, index.css: only the recipes `.kleaf-inset-list`/`.kleaf-subpanel`/`.kleaf-frame` are seen, never a box's utility classes), `SettingsRow stacked` and the page head; it is 0 with the sharp-corners preference. A section whose title sits over its content is `<FieldSection stacked>`, never `className="md:grid-cols-1"`. Never re-add it per page; a page heading that is not attached to a box stays flush, and a field row (a switch, another input) under a box is not attached to it |
| Boxes inside a dialog or card | `.kleaf-inset-list` (a bordered list or table, rows divided by hairlines), `.kleaf-subpanel` (a boxed group of fields), `.kleaf-icon-tile` (an icon or avatar placeholder square), `.kleaf-detail-grid` (a detail page's cards) (index.css) | size, overflow and max-height at the call site |
| Lists of rows, checkbox rows | `InsetList`, `ListRow`, `CheckboxRow`, `toggleId` (`ui/list.tsx`) | `InsetList` is the bordered list in a dialog (`bare` inside a panel or card, which frames it); `ListRow` a row of it (`leading` dot, `title`, `description`, `trailing` buttons or figures); `CheckboxRow` a checkbox and its text (`row` for a full row of an `InsetList` with the hover wash); `toggleId(ids, id, on)` adds or takes out an id once. Never a hand-built `<ul className="divide-y">` or `<label>` + `Checkbox` |
| How a staff member reads (name, colour, official title, its codes) | `staffDisplay(person, language)` (`features/personnel/personnel-ui.ts`); `staffNames(staff, language)` for rows that only name them, by id; `officialTitleLabel`, `officialTitleCodes` for an ESCO title record | `name` (preferred name, else full name), `color` (theirs, else the default), `title` (the Greek label in Greek, the English one otherwise), `codes` ("ESCO … · ISCO-08 …"), `subtitle` (department, else title). Every staff row, picker option, dot and column head reads it; never `preferredName \|\| fullName` or a hand-typed code line |
| Appointment topics and who performs them | `isBookableTopic`, `staffOffersTopic`, `topicForStaff` (`src/shared/schedule.ts`) | a bookable topic (active, a topic), whether a staff member performs it (all while their list is empty), and its duration and price for them (their override, else the topic's, else `DEFAULT_APPOINTMENT_MINUTES`); the dialog, the schedule grid, the settings and the slot engine read these. The Appointments page owns topics: which items are topics, their durations and each staff member's topics live on its tabs, nowhere else. Default times come from the schedule, never a typed clock time: a new form's hours are `businessDayHours(schedule, date)`, a start snaps to `slotMinutes` |
| A colour of someone's own data | `ColorDot` (`ui/color-dot.tsx`); `staffDisplay(person, language).color` (`features/personnel/personnel-ui.ts`), `CUSTOM_CALENDAR_COLOR` (`features/calendar/calendar-events.ts`), `vehicleColorHex` (`features/vehicles/vehicle-data.ts`) | the dot beside a calendar's, a staff member's or a vehicle's name (also a status dot with `tone`); one size, no `size-*` override; never a bare hex fallback in a component |
| Edges | `border-hairline` for a surface (card, panel, frame, sunken box, list, avatar), `border` for a control (input, outline button, a checkbox row) | `--hairline-w` is 1px, 0.5px on a 2x screen; a control's edge stays a full pixel. A red box is `TONE_TINT.danger` or `Alert tone="danger"`, never a hand-picked `bg-destructive/N` + `border-destructive/N` |
| Class merging | `cn` (`lib/utils.ts`) | `extendTailwindMerge` knows the theme's own utilities (`text-control`, `border-hairline`, `shadow-action`, the `tracking-*` tokens); a new custom utility of an existing kind goes there too, or tailwind-merge will drop it beside a colour (`lib/utils.test.ts`) |
| Picker triggers and option rows | `FieldTrigger` / `FIELD_TRIGGER_CLASS` (`ui/field-trigger.tsx`); `.kleaf-option` (+ `-inset`, `-check`; index.css) and `CommandCheck` (`ui/command.tsx`) | `DESIGN.md`, "Pickers". Anything that opens a list or a calendar (select, date/date-time/range pickers, entity, country, currency) has the select's look: value left, one icon right. Every option row (SelectItem, CommandItem, menu items and sub-menu triggers, faceted filter options, the command palette's and Needs attention's rows) is `.kleaf-option`, `--control-h` tall, 4px, ticked on the left, highlighted with the hover wash (Radix/cmdk highlight, `aria-selected`, or the pointer on a plain button). Never build a trigger from `Button variant="outline"` or give a list's rows their own padding |
| A period (a report's, a statement's) | `PeriodPicker` (`ui/period-picker.tsx`) | the date range and the usual periods in a click (`DATE_PERIODS`, `lib/date-periods.ts`, where each is declared once); `until` is the last day a period reaches, `allTime` offers All time, and `children` sit at the end of the row. Used by Reports, the statement and Profit: never a list of periods in a page |
| Calendar pickers | `Calendar`, `CalendarFooter`, `CalendarPopoverContent`, `canPickToday` (`ui/calendar.tsx`); `.kleaf-cal*` (`ui/calendar.css`) | `DatePickerField`, `DateTimePickerField`, `DateRangePicker` and `TimePickerField` (time of day, "HH:mm", in `ui/datetime-picker-field.tsx`) are the pickers; every date, date-time, time and range in `src/` goes through one of them, never `<Input type="date|time|datetime-local|month|week">` or a hand-built date popover. Build a new one from these. A date without a visible label takes `aria-label` (the pickers join the chosen value to it), an optional one `clearable`, an outside label `id` (the value then becomes the trigger's description); a time column is a listbox (`getByRole("listbox", { name: "Hour" })`, options by their two digits); e2e picks a date with `pickDate` (`desktop/e2e/app.ts`). Every picker ends on `CalendarFooter` (Today, always; Clear where it clears); Today respects the field's `disabled` matcher. `CalendarPopoverContent` opens with focus on the chosen day or today (the grid's one tabbable day), never the month arrows; rdp `autoFocus` cannot do it inside a dialog. Restyle in index.css, never per picker |
| Address fields | `AddressFields` (`ui/address-fields.tsx`) | plain hand-typed address, city, postal code, region and (outside the business profile) country, matching the one `Address` shape across customers, suppliers, locations and the business profile; never an online lookup, autocomplete or map |
| Tax ID and tax office | `TaxIdField`, `TaxIdFields` (`ui/tax-id-fields.tsx`) | `TaxIdField` is every editable tax ID (staff included): the country preset's label (`taxIdLabel`), the one limit (`TAX_IDENTITY_MAX`, which the business profile and staff limits reuse) and the country check (`lib/tax-id-warning.ts`), which only warns: the tax ID saves as typed. `TaxIdFields` is the customer's and supplier's pair with the tax office. A read-only view labels a tax ID with `taxIdLabel` too, never a bare "Tax ID" |
| A customer as the pages read it | `useCustomers`, `useCustomer`, `useCustomerSales` (`features/customers/customer-data.ts`) | THE customer read model: the service's `customerResponse` row as it comes (id = publicId, camelCase), the same shape page data embeds. Never map customer rows in a page or keep a second mapper: a fork that drops a field (price list, credit limit, tax group, version) clears it on the next edit |
| Rows the window reads | the service's own response shape (`id` = publicId, camelCase, defaults filled by one `*Response` function in the route) | customers, staff and bookings are typed in their `*-storage.ts` as the row the service returns. Never add a client mapper that renames or re-defaults a service row (the Convex-era snake_case models and the /core Supplier/Bill copies were removed for this); a default the window needs belongs in the route's response function. A record not saved yet has no id (never `0`, never a `tmp-` prefix); a list row that needs a React key before it is saved keeps that key in its own field. Page data (`pageData.*`) passes each module's list on as it comes, never re-keyed or renamed: the dashboard's days are the register closures, the repair order dialog's catalog items are keyed by `id` |
| Service appointments | `AppointmentDialog`, `AppointmentsTable` (`features/appointments/`); `appointmentSaveFields` (`features/appointments/appointments-storage.ts`) | ONE dialog and ONE table for `service_appointments`. A workshop visit (`isWorkshopVisit`: it has a vehicle or a workshop type) gets the vehicle form (vehicle, type, bay, technician; service and staff optional), its convert-to-repair-order action and its Vehicles link wherever it is opened; never branch on the page that opened it. A new visit from Vehicles passes `initial={{ workshop: true }}`; the table's `view` only picks the opening columns. The technician is the appointment's staff member (`personnelId`), as a repair order's is its `technicianId`: staff are always referenced by their PER- id, never by a typed name. A save sends every field; a partial save (drag to move) spreads `appointmentSaveFields(appointment)` first, so it never resets the type or the vehicle. The staff rows of the working-hours and topics editors are `StaffRows` |
| A document's lines, read-only (quote detail, a sale's expanded row, purchase order and bill lines) | `DocumentLines` (`components/documents/DocumentLines.tsx`); `lineName` (`src/shared/document-wording.ts`) | ONE list: Item, Quantity (Ordered/Received/Remaining with `columns.received`), Unit price (`cost`: Unit cost), Discount and Tax by `columns`, Line total; `expanded` gives the list-table look inside a `DataTableExpandedPanel`. A line's name is `lineName([name, notes], wording, repairWork)` on both sides: the first text that is not blank, else "Repair work" for a repair order's work, else "Item"; never `name ?? notes ?? …` |
| Purchase order and bill detail | `useOrderDetail`, `OrderHistory`, `OrderLines` (`features/purchase-orders/order-detail.tsx`) | the detail dialogs share the full-record read, the change history and the lines; the order's actions come from the table's `actionOptionsFor`. A bill saves only its header (`saveBill(BillHeader)`); its payments are recorded on their own |
| Payments of a sale, order or expense | `PaymentsDialog`, `paymentsSidecarAction`, `PaymentsButton`, `PaymentList`, `LoweredPaymentsWarning` (`features/payments/`) | a record is handed over as a `PaidRecord` (`paidSale`, `paidBill`); a dialog that stays open beside it reads `usePaidRecord`, for the sums and the version each payment left |
| A record's photos and PDFs | `FilesSection`, `filesSidecarAction`, `FilesButton` (`components/files/RecordFiles.tsx`) | `FilesSection` on a detail page, before its notes; `filesSidecarAction(id)` among a record dialog's `quickAdd` (nothing for a record not saved yet); `FilesButton` on the row of a closed record, whose dialog no longer opens. Pictures carry `data-amount`, so discreet mode blurs them |
| Lots and serials typed in | `LotRows` and `SerialsField` (`features/inventory/LotRows.tsx`); `parseSerials` (`features/inventory/tracking-entry.ts`) | lot rows (number, quantity, optional expiry; `expiry` wherever lots come in, receiving included) wherever lots are picked or entered, sent with `lotsFromRows`; serials in `SerialsField` (one per line, `hint` for a line that may be left empty) in every tracked-stock dialog, read with `parseSerials` |
| Sale and quote line pricing | `useLinePricing` (`features/customers/use-line-pricing.ts`) | each line's taxes (line, else customer, else item group; the price oracle says whether the price includes tax), the rounded totals, and the customer's own price on an item or quantity change. A failed price lookup shows a toast. A new sale starts on an empty line, never a guessed item; line errors are keyed by a stable row key |
| Supplier links and "one row carries the flag" | `SupplierLinksEditor` + `useSupplierLinkChoices`, `supplierLinkRows`, `linksToSave` (`features/suppliers/SupplierLinkCard.tsx`); `chooseOnly`, `removeKeepingChoice` (`lib/single-choice.ts`) | one link shape for inventory items and catalog entries alike: the fields and bounds are `supplierLinkFields` (`src/shared/rpc-schemas/common.ts`, flag `isPrimary`, `SUPPLIER_LINK_MAX` in `field-limits.ts`), which both RPCs spread, so the card takes a link without mapping. An item's links are edited in its form and saved WITH the item, on create and edit, for inventory and catalog items alike (`suppliers` on `inventory.upsertInventoryItem` and `catalog.upsertCatalogItem`: sent, they replace the item's; left out, they stay), so Cancel discards them; rows are keyed by a stable `key`, never the index. The catalogue marks the catalog save's `suppliers` `windowOnly`: agents are never offered it, so an agent that cannot see prices still edits catalog items. Preferred supplier and primary contact go through the helpers, which never change state in place |
| Components and bundles of a catalog item | `ProductComponentsManager`, `ProductBundleManager` (`features/products-services/`); `componentCost` | both are one sub-list editor: `useSubList` (`hooks/use-sub-list.ts`: add on pick, save a row when its field is left, never per keystroke, reload after a failed save, remove) and `SubListEditor` (`ui/sub-list-editor.tsx`: the picker, the rows with a hold-to-remove button, the empty, loading and error states); the managers give only their columns and storage calls. A component's cost includes its waste, as the local service computes it |
| A colour the person gives their own data (a calendar, an event, a staff member) | `ColorInput` (`ui/color-input.tsx`) | a swatch that opens the system picker beside a hex field; never a bare `<Input type="color">`. Such a colour is data: it shows as a dot or a chip's tint and edge, never as a module colour |
| Picker value contract | `PickerFieldProps` + `PickerFrame` (`ui/field.tsx`), `useFieldControl` | every picker (entity, domain, country, currency, product, date, date-time, time, range) takes the same props: `label`, `required`, `error` (a message shows under it; `true` only marks it invalid), `name` (the `useFieldRegistry` focus key), `clearable`. Given any of them it draws its own `Field`, so a dialog never wraps a picker in `Field` + `FieldLabel` + `FieldError`. The trigger's `aria-invalid`, `aria-labelledby` and `aria-describedby` come from the Field (`useFieldControl`, used by `FieldTrigger` and `SelectTrigger`). Values are plain strings and `""` is none: date `"YYYY-MM-DD"`, time `"HH:mm"`, date-time `"YYYY-MM-DDTHH:mm"` (local wall time; `toDateValue`/`parseDateValue`/`toDateTimeValue`/`parseDateTimeValue`/`dateTimeValueOf` in `lib/formats.ts` convert at the edge), range `{ from?, to? }` |
| What a page's dialog is open on | `useDialogTarget<T>()` (`hooks/use-dialog-target.ts`) | one state per dialog: `openNew()`, `openEdit(record)` (the record to edit, or what seeds a new one: `{ template }`, `{ preset }`), `close()`, then `open` and `record` for the dialog's props. `close` keeps the record so the dialog does not flip to "new" while it animates out. Never an `xOpen` flag beside an `editingX` record, and never one dialog per mode when the dialog handles both |
| Pick one record, or several, from a list | `EntityPicker` (`ui/entity-picker.tsx`), its list `PickerList` | THE combobox: popover, one search (`matchPickerSearch`: accent-blind substring over label, description and keywords), an optional none row (`clearable` + `noneLabel`). `multiple` takes `value: string[]`: rows tick on and off, the list stays open and the trigger lists the picked labels (staff for time off; a domain picker hook takes the id list as `value` so the picked stay listed). `PickerList` is the same list for a faceted filter. The list is named after the field (`EntityPicker` passes its `label`) or the filter's title; a row is named by its label alone, its description and count go to `aria-describedby`; a multi-select row says it is ticked with `aria-checked` (cmdk owns `aria-selected` for the row under the keys) and its checkbox is only the look (`aria-hidden`). Never a raw `Select` of records, a cmdk list of your own or a second popover search |
| Customer, vehicle, staff, supplier, location pickers | `useCustomerPicker` (`features/customers/customer-picker.tsx`), `useVehiclePicker` (`features/vehicles/vehicle-picker.tsx`), `useStaffPicker` (`features/personnel/staff-picker.tsx`), `useSupplierPicker` (`features/suppliers/supplier-picker.tsx`), `useLocationPicker` (`features/locations/location-picker.tsx`) | a domain picker owns its options, wording, quick-add and the merge of a quick-added record. Its texts are `pickerWording(kind, hasRecords)` (`lib/record-wording.ts`): the kind's prompt ("Pick a supplier") and search (the same key its list table shows), and an empty list that reads "No suppliers yet" when there are none, "No matches" when the search found none; its option keywords are the kind's `SEARCH_FIELDS`. A caller never passes a text equal to a primitive's default (`EntityPicker`'s "Search" and "No matches", a date or time picker's "Pick a date"): `const customer = useCustomerPicker({ value, onChange: (id, record) => … })`, then `<EntityPicker {...customer.picker} label=… />` and `customer.quickAdd` in the dialog's `quickAdd`. They read their own list unless given `records`. `useLocationPicker` shows, as its placeholder, the location the server takes for an empty value (its `inherited` candidates in `resolveLocation`'s order, else the default) and never writes it; a form whose server call has no default (a stock transfer's destination, a register closure) sends `value || location.defaultId`. `useCategoryPicker` (`features/inventory/category-picker.tsx`) and `TaxGroupPicker` (`features/settings/TaxGroupPicker.tsx`) follow the same contract. A record is never picked from a raw `Select` (a calendar, a price list, a location filter are `EntityPicker`s too); a filter's "every one" is the none row (`clearable` + `noneLabel`, value ""), never a made-up "all" value |
| A customer's name | `customerDisplayName` / `customerOtherName` (`src/shared/customer-name.ts`, the window and the service alike; a `Customer` record passes as it is) | wherever a customer is shown as a label (pickers, tables, the palette, the detail page, reminders, receivables, quotes, report groups): a business leads with its company name, a private customer with their full name, and the other name is the second line or a picker row's description. Never write `fullName || companyName` or its reverse by hand. A record with no customer (on screens, a picker's `noneLabel`, a filter) is `customerOrWalkIn` / `walkInLabel` (`src/lib/walk-in.ts`), the term its documents print; never type a walk-in wording by hand. A business is `isBusinessCustomer` (its type says so), which also decides invoice or receipt |
| A vehicle's name | `vehicleHeadline` (`src/shared/vehicle-label.ts`, the window and the service alike) | year, make and model, or "" when none is recorded. Each surface adds its own fallback (the plate, the id, a word in the document's language); the service stores no English fallback such as 'Vehicle' |
| Country and currency pickers | `CountryPicker` (`ui/country-picker.tsx`), `CurrencyPicker` (`ui/currency-picker.tsx`) | on `EntityPicker`; values are ISO alpha-3 and the currency code |
| An enum's words (status, type, segment) | the definition in `src/shared/vocabularies.ts` (`defineEnum`), wrapped for the window by `defineVocabulary(X.entries, icons)` (`lib/vocabulary.ts`) | values, label key, badge tone and order are defined once in `src/shared/vocabularies.ts`, which the service's zod schemas (`z.enum(X.values)`), the window's form schemas and its types (`EnumValue<typeof X>`) all read; the window adds only icons. Then: `X.label(v)` for text, `X.tone(v)` for a badge, `X.icon(v)` for a cell's icon, `X.options(disabled?)` for a `StatusSelect`, a faceted filter's `options` and a Select's items (`<SelectOptions options={X.options()} />`, `ui/select.tsx`). Never a second label map, tone map or hand-typed `SelectItem` list for the same enum. Each window vocabulary lives in its feature's ui module (`vehicle-ui`, `quote-status`, `supplier-ui`, `customer-ui`, `inventory-ui`, `personnel-ui`, `location-ui`, `booking-ui`, `invoice-format`, `naceSectors`, …); one that several features word is in a neutral `src/lib` module instead (`lib/payment-vocabularies.ts`: `PAYMENT_METHOD`, `PAYMENT_STATUS`), so no feature imports another to word a value; a rule that groups values (an open repair order, an upcoming appointment, an order that can be received, the aging buckets) is a named list in `src/shared/vocabularies.ts` that both sides use, never retyped as `a === "x" \|\| a === "y"` or a SQL literal. An unknown value reads as itself. Payment status is one enum everywhere: `unpaid`, `partial`, `paid`. Payment method is one enum (`PAYMENT_METHODS`: `cash`, `card`, `transfer`, `other`) for sales, invoices, quotes and purchase orders alike; a supplier's preferred method is its own `SUPPLIER_PAYMENT_METHODS`. Stored values are always enum values: no read-time aliases. Every set a select offers is defined here (or beside its domain module, as `TAX_KINDS` in the tax engine), so the service refuses what the window would never send: no feature-local list and no literal `z.enum([...])`. A list of choices stores a code, never its English word: a vehicle's colour is a `VEHICLE_COLORS` code (`pearl_white`) worded by `VEHICLE_COLOR.label` (a colour an agent or import typed shows as typed), and a vehicle whose make is not listed stores the `OTHER_MAKE` code (`src/shared/vehicle-label.ts`), which `vehicleMakeLabel` words and `vehicleHeadline` leaves out |
| Status changes | a `StatusMachine` in `src/shared/vocabularies.ts` (`starts`, `moves`, `actions`); `assertStatusChange` (`service/src/lib/status-change.ts`) | repair orders, purchase orders, rentals, listings, quotes, leads, appointments and delivery notes. The service checks every status a handler sets, in its upsert and its status endpoint alike, and refuses (409, `STATUS_CHANGE_REFUSED`) a status only a dedicated action reaches (completing or invoicing a repair order, receiving an order, returning a rental, selling a listing, accepting a quote, converting a lead to won) or a move out of a final status. The window asks the same machine what its menus offer (`statusMove`, `statusesOutOfReach`); never a second transition table. A record the window and the service no longer edit is in its machine's `closed` list (invoiced or cancelled repair order, completed or cancelled rental, sold or withdrawn listing, accepted or declined quote), checked by `assertEditable` in the upsert; a plain status change may still reopen it. A status that locks the record against delete is a named `LOCKED_*` set beside its machine, tested with `hasStatus`; never a literal in a handler |
| A select that can pick nothing | `Select none={label}` (`ui/select.tsx`) | "" is the none value both ways and the list opens on that row; never a `"__none__"`/`"none"` item mapped by hand (a real enum value named "none" stays an item) |
| How something repeats | `RecurrenceFields` + `recurrenceError` (`ui/recurrence-fields.tsx`); `normalizeRecurrence`, `recurrenceOccursOn`, `nthRecurrenceDate`, `RECURRENCE_LIMITS` (`src/shared/recurrence.ts`) | THE repeat editor of a calendar event and a staff availability entry (frequency, every N, weekdays with `weekdays`, ends never / on a date / after N), and the one rule both the window and the service read: staff entries ask `recurrenceOccursOn` of a date, calendar events step through `nthRecurrenceDate`; both keep a month-end start at month end and take `until` as the last date a repeat may start on. Never a second repeat vocabulary or hand-kept limits |
| Phone numbers | `PhoneInput` (`ui/phone-input.tsx`) | `onChange(value)` gets the number, E.164 once it resolves; pass the record's `country` as it is stored (the input resolves it, never the caller); the flag shows the default country and nothing is written until the person types |
| Day-by-day navigation | `DateNavigator` (`ui/date-navigator.tsx`) | previous, Today, next and the day/range label that opens a calendar: the appointment schedule, the calendar and shifts use it. Never hand-build these buttons |
| Time views (the calendar, the appointments schedule) | `.kleaf-calendar-frame` / `.kleaf-calendar-shell` (`features/calendar/calendar.css`) and `.kleaf-schedule-*` (`features/appointments/appointment-schedule.css`); `features/calendar/calendar-layout.tsx`, `features/appointments/AppointmentSchedule.tsx` | one frame that scrolls inside itself so day names, staff names and hours stay in sight; events are tinted chips with an edge in the owner's colour (`--kleaf-event-color`, `--event-color`), today and "now" are the accent, off hours a neutral fill, closures neutral and hatched. Restyle there, on the tokens (font sizes from `theme(fontSize.*)`); every calendar rule names `.fc` so it outranks the styles FullCalendar injects. The calendar's resizing (`useCalendarLayout`) is one day-column width and one row height per view, set as `--kleaf-calendar-col`/`--kleaf-calendar-row` on the shell; its dividers are rendered through FullCalendar's content hooks (`dayHeaderContent`, `slotLabelContent`, `dayCellContent`). Never query or patch FullCalendar's DOM from script |

Rules:
- ESLint (`no-restricted-syntax`) **fails the build** if the banned literals are
  re-typed outside `src/components/ui/` — the error names the canonical home.
- When you catch yourself copying a ≥4-utility class string from another file,
  STOP: promote it (component in `ui/`, or `kleaf-*` class in index.css near
  the others), migrate the copies, and add it to the table above.
- Where CSS lives: `src/index.css` holds the tokens and what many components
  share (states, option rows, field controls, surfaces, tones, motion). CSS that
  belongs to one component lives beside it (`components/layout.css`,
  `ui/metric-tile.css`, `ui/calendar.css`, `ui/toaster.css`,
  `features/calendar/calendar.css`, `features/appointments/appointment-schedule.css`,
  `features/appointments/staff-schedule.css`, `components/preferences.css`,
  `command-palette.css`, `features/reports/report-builder.css`; the gate's in
  `gate.css`) and is `@import`ed at the top of index.css, after `tailwind.css`.
  Keep a rule's layer when you move it: `@layer components { }` for what a
  utility may override, plain for what must beat utilities (it then still
  comes after them). Never import a CSS file from a component module.
- Audit tool: `bun tools/audit-classnames.mjs` (part of `bun run lint`) lists
  repeated class literals AND structural drift that an ESLint selector cannot
  express (footer nested in `space-y-*`, raw labels above inputs, hand-rolled
  headings, literal ids in dialogs). A structural finding fails lint: fix it,
  there is no exception list. Anything repeated ≥4× should be promoted.
- Accessibility: a page has one `h1` (the page head's title, handed over by
  `PageHeader`; a detail page's own heading; or the gate screen's title) and
  headings that do not skip levels. Keyboard focus is the one global outline:
  never pair `focus-visible:outline-none` with a ring utility (the ring
  utilities are switched off, so the control would show no focus). A control with a visible
  label is named by it: no `aria-label` that leaves out text it shows, and a
  shortcut hint is an `aria-hidden` `kbd` plus `aria-keyshortcuts`. Text on
  cards meets WCAG AA in both themes (`src/theme-contrast.test.ts` checks the
  unlock screen's colour pairs). The desktop suite fails on any serious or
  critical axe finding on setup, unlock and customers.
- Do not add permanent `transform-gpu` / `will-change-transform` to dialog/page
  containers — stale GPU rasters caused the "labels shift on first hover" bug.

---

## Discreet mode (`docs/discreet-mode.md`)

The top bar's eye switch hides every amount on screen, for when someone else
can see it. It is a preference of this computer (`discreet`), on at one
click, off only with the business file's passphrase. It is screen privacy,
not access control: the business file, backups and an agent's grant are
untouched.

- **The formatter hides amounts, pages do not.** `numberFormat` with
  `style: "currency"` and `formatMoney` (`src/lib/formats.ts`) return a hidden amount, the currency in its place
  and five dots, opened by the invisible `HIDDEN_MARK`. So an amount must go
  through `formatMoney` / `formatNumber`; one written with `toFixed` or
  `String(price)` shows in discreet mode and is a bug.
- **Blur** is CSS on `html[data-discreet]` for `[data-amount]`,
  `[data-hidden-amount]` and `[data-chart]` (`index.css`).
  `DataTableAmountText` and `MetricTile` mark themselves; `blurHiddenAmounts`
  (`src/lib/discreet-mode.ts`) marks any other element whose whole text is a
  hidden amount.
- **A price field is a `MoneyInput`**, never a bare number input: in discreet
  mode it shows dots and takes no typing. It owns the money bounds and the
  currency: `min` 0, `max` `MONEY_MAX`, `step` 0.01 and the business currency
  are its defaults, so a field passes only a real deviation (a unit price's
  finer `min`).
- **A quantity has one definition**, `QUANTITY` in `src/shared/rounding.ts`:
  three places (`roundQuantity`), at least 0.001, at most `QUANTITY.max`. A
  quantity field spreads `QUANTITY_INPUT` on its `NumberInput` (a count or a
  stock level, where none is an answer, adds `min={0}`), a document line's
  argument is `lineQuantity` (`rpc-schemas/common.ts`), and a document copies
  the sale's quantity unchanged.
- **A dialog with money says so.** `FormDialogShell` takes `showsMoney` on any
  dialog that holds a price field, an amount, a document, an export or raw
  figures from a file. While the mode is on such a dialog is never drawn: it
  closes as it opens (or as the mode turns on under it) and the notice offers
  "Turn off discreet mode". Nothing reads the dialog's content to decide.
- **Anything that makes a file or prints** starts with
  `if (blockedByDiscreetMode()) return;`. Every download goes through
  `downloadBlob` (`src/lib/download.ts`), which already does, so every CSV,
  PDF and calendar file is covered; a new print or share path is not.
- A search or filter that matches on an amount is off while the mode is on:
  a column's `meta.searchAmounts` are left out of the search, and a `range`
  filter whose column sets `meta.money` hides itself. History shows no figure
  of a changed record.
- Tests: `src/lib/formats.test.ts`, `form-dialog-shell.discreet.test.tsx`,
  `DiscreetModeToggle.test.tsx`, `desktop/e2e/discreet-mode.spec.ts`.

---

## Data-access standards (server-authoritative)

The client trusts the server. A correct flow:
- **Reads:** `useRpcQuery(api.<module>.<fn>, args, { enabled })`. Never read from a
  hand-rolled cache/snapshot; TanStack owns caching. Derive/sort/filter in a
  `useMemo` over `data ?? []` (a bare `data ?? []` is a new array each render,
  so a memo listing it never holds: memo it, as ESLint's exhaustive-deps says).
  Map load state from `isPending`; "resolved once" is `data !== undefined`.
- **Memo deps are complete** (exhaustive-deps is an error). A table's columns
  memo lists the handlers its cells call: a row action that only runs on a
  click is `useEventCallback` (`hooks/use-event-callback.ts`: one identity,
  the latest code), a helper the cells call while rendering is a `useCallback`
  with its own deps, and a row delete passes `remove.ask` (stable), never the
  `useRowDelete` object.
- **Writes:** call the domain function in its `*-storage.ts`, which does
  `await rpcMutation(api.<module>.<fn>, args)`. `rpcMutation` is the one write
  helper: it adds a fresh `clientMutationId` to every call itself, so no caller
  passes one and no write function takes one as an option. A write function
  takes what the form has, never optional "idempotency hint" ids nobody passes,
  and leaves value checks (a quantity above zero) to the service, whose refusal
  is the message the user sees. **Nothing after it refreshes by hand**: every
  committed write refreshes every read by the one refresh rule (the desktop
  shell's change push; in the web dev build `rpcMutation` applies the same
  rule itself). No per-write query lists, no cache priming from the reply.
  The id is fresh per call, never deterministic (a deterministic id replays a
  stale server receipt). Await the result; surface
  errors via `errorToast` (`lib/errors.ts`). A new record goes out WITHOUT an
  id (its lines too): the service allocates every public id. The window never
  calls `publicIdWith`; an id the window sends names an existing record (an
  edit) or one it read.
- **Edits carry their version:** a record the window edits comes with its
  `version`, and the save sends it as `expectedVersion`, so an edit made on a
  version another window already changed is refused (`VERSION_CONFLICT`, which
  `useSave` shows in `VersionConflictDialog`) instead of overwriting it. An edit function takes
  the row the window holds and the edit (`updateCustomer(customer, edit)`,
  `saveVehicle(form, vehicle)`, `updateRepairOrderStatus(order, status)`): the
  fields the edit leaves out keep that row's values and its `version` goes out as
  `expectedVersion`. An action on a record takes its version next to its id
  (`approvePurchaseOrder(order.id, order.version)`), and a settings section
  save sends the settings version the window shows (`settings-storage.ts`
  reads it from the cached `settings.getSettings`; a second section write in
  the same save passes the version the first returned, since the cache only
  catches up after the refresh). Never read the record
  again before a save to merge over it.
  A dialog that needs a record's full detail reads it with `useRpcQuery` and fills
  its form from the reply with `useFormFill(open, [record, reply], fill)`; no
  `get*ById` functions in the storage modules. The version sent is the one the
  form was filled from, never a later one the cache brought while it was open:
  a dialog that reads its record in full takes it from `useOpenedRecord`
  (`hooks/use-opened-record.ts`). Tests:
  `src/lib/version-routing.test.ts`, `service/tests/local/concurrency.test.ts`.
- **Optimistic UI** is opt-in per latency-sensitive interaction via TanStack
  `onMutate`/rollback, not a global default. Most dialog saves just await + spinner.

## Server idempotency standards

Every mutation is idempotent via `clientMutationId` receipts
(`runMutation` in `service/src/local/mutations.ts`) and stable public IDs.
Dispatch refuses (`MUTATION_WITHOUT_RECEIPT`) a write RPC whose handler returned
without opening `runMutation`, so a write cannot skip its receipt.
A new row's timestamps come from `createStamp(now)` (`service/src/local/schema.ts`):
`createdAt` and `updatedAt` are both set, and `updatedAt` is NOT NULL, so readers
never fall back to `createdAt`.
A repeat with the same clientMutationId replays its receipt. A repeat with the
same publicId and a fresh clientMutationId is a `VERSION_CONFLICT` (no duplicate
row), which the caller retries at `currentVersion`. Also handle retries after
partial success, already-deleted rows and existing side-effect rows. Never create duplicate entity/item/movement/sale/
invoice/receipt/booking/event rows. Rows keep soft-delete (`deletedAt`) +
`version` for the History log and reversal.

## Business semantics to preserve

Do not casually change business rules. Appointment CRUD must not create repair
orders (except the dedicated conversion path), stock movements, sales or
invoices; repair-order completion stock and invoicing stock are separate
dedicated paths; PO CRUD changes stock only on receiving; vehicle CRUD creates no
ROs/appointments/sales/rentals/movements; bills route through canonical purchase
orders. The business owner decides whether a catalog item is a product, a service
or a bundle: the classification code (the NACE/ΚΑΔ code) is optional and never
decides or overrides it.

## Routing & naming

The routes are `/dashboard`, `/operations/<module>` and
`/settings/organization`; `/` opens the dashboard. There are no legacy
redirects: any other path, `/operations` included, shows Not found. There is no
Operations page: the sidebar lists every module in groups.

**The module registry** (`src/lib/modules.ts`, `MODULES`) is the one list of
pages: each module's path, label key, icon, sidebar group, the tabs its
address opens (`?tab=`, the first is the default and is left out of the
address), how one of its records is addressed (its own page
`path/<segment>/:id`, or a query parameter such as `?invoice=` that the list
page opens it from) and its palette keywords. App's routes, the sidebar, the
command palette, the window title, `resolveLink` and History read it. Never
type a route, a tab id or a record URL anywhere else: use `modulePath(id, tab?)`
and `recordPath(id, recordId)`. Every tabbed page declares its tabs there and
renders them with `ModuleTabs` (`src/components/ModuleTabs.tsx`: the tab in the
address through `useModuleTab(id)`, triggers from `MODULES[id].tabs`, `counts`
for the chips) and its panels with `const TabsContent = moduleTabPanel(id)`,
whose `value` is typed by the module's tab ids; never a tab in `useState` or a
hand-written trigger list. A tab that needs the desktop shell is
`desktopOnly: true` (left out of the dev web build). A page
honours a record link with `useLinkedRecord(id, rows, idOf, open)`; a record
page reads `useParams().id`. The records the dashboard and the palette start
are `QUICK_CREATE`: `navigate` with `quickCreate(id)` (router state, never a
window event), and the target page opens the form with `useQuickCreate({ id: open })`. A link that opens a tab with its table filtered is `moduleFilters(id, tab, PRESET)` with the table's tile-filter preset (router state too); the page hands them to its `filterRequest` with `useRequestedFilters`. Never append a page-specific query parameter. Procurement is **Suppliers & Orders**
(`/operations/suppliers-orders`), whose **Expenses** tab holds every purchase
order as a bill, expenses (`kind` `expense`) by their title. Do not reintroduce a `/core` page or older labels.

## ID & identity conventions

Public ID prefixes: Customers `CUS-`, items `ITM-`, POs `POR-`/`POI-`, vehicles
`VEH-`, repair orders `ROR-`/`ROI-`, job hours `JHR-`, vehicle check-ins `VCI-`, appointments `APT-`, vehicle listings `VSL-`,
rentals `RNT-`, invoices `INV-`, sales `SAL-`/`SLI-`, recurring expenses `REX-`, recurring sales `RSL-`, calendar `CAL-`, calendar
sources `CLS-`, leads `LED-`, lead activities `LDA-`, agent grants `AGT-`, bookings `BKG-`, saved reports `RPT-`, locations `LOC-`. `0` is a new/unsaved sentinel, never a persisted id.
Preserve string public IDs; don't coerce them to numbers.

## Locations (`/operations/locations`): mandatory everywhere

`locations` (`LOC-`, `service/src/routes/locations.ts`, on the business file)
holds warehouses, stores, offices, garages and sites with exactly one
**default** while any exist: the first location, until the owner marks another
(`isDefault: true` on `locations.upsertLocation`; the default is never unset
directly), and the oldest live one if the marked one is gone. A `locationId`
(FK by publicId, a real foreign key on the business file) is **mandatory on
create** for `inventory_items`, `products_services`, `personnel`, `vehicles`,
`repair_orders`, `service_appointments`, `purchase_orders`,
`inventory_stock_counts` and `register_closures`. Use
`resolveLocation(db, provided, ...inherited)` on every create, the one rule:
the explicit id (validated) → the first inherited one → the default; 400 if the
business file has none. ROs inherit the vehicle's location, appointments the
staff member's then the vehicle's, stock counts the counted item's, a
replenishment order its items', a posted recurring expense the default. Edits
use `optionalLocation` (validated when sent, else unchanged). Every reference is a **manual**
delete blocker. Client: `useLocationPicker` (`src/features/locations/location-picker.tsx`),
which, with nothing picked, shows (and returns as `defaultId`) the first of its
`inherited` locations in `resolveLocation`'s order, else the business default,
and writes nothing. The location picker is the one
place a record says where it is: no free-text location field beside it (the
staff "work location" text was removed for this).
Test: `service/tests/local/locations.test.ts`.

## Reports (report builder): `/operations/reports`

A report is a whitelisted aggregation on the business file, never client SQL.
`reports.getReportData` checks every selection (source, metric, aggregation,
dimension, filter field) against `SOURCE_REGISTRY` in
`service/src/routes/reports.ts` before any SQL runs, and only *values* are bound
as SQL params: that is the injection boundary. **Add a data source or
metric/dimension by extending `SOURCE_REGISTRY`, never by widening what reaches
SQL.** Its eight sources are expenses, sales, items sold, invoices, repair orders,
rentals, stock movements and register closures. Expenses count what the
Expenses tab lists: every live purchase order of either kind, cancelled ones
left out (`isLiveExpense` in `src/shared/vocabularies.ts`).
Invoices follow the books rule the accountant export and the Invoicing page's
amounts use (`inBooks` and
`booksSign` in `src/shared/business-documents.ts`): drafts, cancelled documents
and delivery notes stay out, and a credit note counts negative. The report
sources hold the SQL form of these rules, built from the same constants. Day, month, quarter and year
buckets use SQLite's date functions; a moment stored as epoch milliseconds
(stock movements) takes its date from `business_date(ms, zone)`, which
`openConnection` registers on every connection, in the business time zone.
Aggregates are rounded after SQL (money to its currency's decimals, quantities to 3 decimals).
A money report also groups by currency (the record's own, else the business
currency): each row carries its `currency`, and `meta.totals` holds one total
and one average per group for each currency, from a query of their own, so they
cover every record when the rows stop at the largest 100 groups (`meta.count`
is how many there are; an export asks for all). The page and the exports never
add two currencies together, and an average, lowest or highest leaves out
records without the metric. A dimension that holds a stored code is an
`enumDim` with its vocabulary: the service sends the code's English label and
the window words it (`reportRows`, `dimensionValueLabel`), so no code shows on
a screen or in a file. `getReportSchema` and
`getFilterOptions` return only labels, kinds and values; the schema also names
the count metric's field (`countMetric`, every source lists it), so the client
never spells that sentinel. On the client `resolveReportLabels(catalog, config, result)`
(`src/features/reports/reports-storage.ts`) is the one view of a report: its translated
measure, group, money-ness and summary lines, used by the builder, the save
dialog and the exports alike. Saved reports (`RPT-`,
`saved_reports`) are disposable config: idempotent CRUD with soft delete but no
History entries. PDF and CSV exports go through the native save dialog. Tests:
`service/tests/local/reports.test.ts`, the report case in
`currency-never-mixed.test.ts`, `src/features/reports/ReportsPage.test.tsx` and `desktop/e2e/reports.spec.ts`.
The builder and its parts (export, PDF, save dialog) are in `src/features/reports/`;
the Sales page is `src/features/sales/SalesPage.tsx`.

## Shared code (`src/shared`)

`src/shared` is the code the window and the local service both run: dates in
the business time zone, countries and phones, NACE sections, tax, currencies,
document wording, the enum definitions and status machines, the schedule
rules, register-closure warnings, public ids (`public-ids.ts`: alphabet,
prefixes, normalizers), rounding (`rounding.ts`: `roundTo`, the one
half-away-from-zero rounder, and `roundMoney` to a currency's decimals, which
`currencyDecimals` knows: ISO 4217's, never asked of `Intl`, whose answer
differs between Electron and Bun) and the shared limits (`MONEY_MAX` in `currency.ts`,
which `MoneyInput` applies by default and the service's `money`/`amount`
argument rules read; quantities and computed totals keep the wider `quantity`
rule, rates and discounts the `percent` one, all in `src/shared/rpc-schemas/common.ts`; the RPC argument schemas themselves in `src/shared/rpc-schemas`, which the window's forms pick from; `IMPORT_LIMITS`; `APPOINTMENT_MINUTES`;
`DEFAULT_UNIT` and the unit codes in `units.ts`; `NOTES_MAX`, `MILEAGE_MAX` and
`PAYMENT_ACCOUNT_MAX` in `field-limits.ts`; `SHIFT_BREAK_MINUTES` in
`schedule.ts`; `DOCUMENT_PREFIX_MAX` in `business-documents.ts`;
`AGENT_NAME_MAX` in `agent-access.ts`;
`LOW_MARGIN_PERCENT` and `profitMargin` in `margin.ts`, a percent of the
price). It is pure: it imports nothing from the window (`@/…`), React or the
service (ESLint enforces it), so the service imports it by relative path and
esbuild bundles it. A rule both sides need lives here once; never a service
copy plus a window copy kept in step by a parity test.

## Country / phone normalization

`src/shared/country.ts` and `src/shared/phone.ts` (i18n-iso-countries and
libphonenumber-js), the same code in the window and the local service. Country
names on screen come from the platform in the interface language
(`countryName` in `lib/formats.ts`).

In the service every stored phone (customers, suppliers and their contacts,
staff, leads, appointments, guests, imports) goes through `toOptionalPhone`
(`service/src/lib/normalize.ts`): blank or a bare dialling prefix is none, a
number that parses is stored as E.164 in its record's country, and anything
else is kept as typed. A local number on a record with no country is read in
the business country (`session.businessCountry`; in the window
`useBusiness().countryAlpha2`, which `PhoneInput` uses and the form schemas
take as their `businessCountry` field; storage functions send phones as typed
and leave normalizing to the service),
and kept as typed in a business with no country (Other): never read in a
guessed country. A phone never refuses its record.

## Country presets

`data/country-presets.json` is the one reviewed data file of country presets
(EU-27, UK, Other); `src/shared/country-presets.ts` validates it and checks tax
IDs. Adding a country means adding data with sources, never a country-specific
code path. See `data/README.md`. Code reads the presets only through
`COUNTRY_PRESETS` there (parsed by the preset schema), never by importing the
JSON; the settings a preset seeds have one schema, `countrySettingsSchema`,
from which `CountrySettings`, `DocumentValidity`, the key list
`COUNTRY_SETTINGS` and `settings.updateCountrySettings`'s arguments (its
`.partial()`) all come.

- Setup's first step lists every preset by its name in the interface language,
  Other last (`src/lib/business-countries.ts`), and asks for the business
  currency when the preset has none (Other). Creating the business file
  (`create(path, passphrase, { country, currency })`, `countrySettings` in
  `service/src/routes/settings.ts`) refuses a key with no preset
  (`UNKNOWN_BUSINESS_COUNTRY`) or a missing currency
  (`BUSINESS_CURRENCY_REQUIRED`) before writing anything, then copies the
  preset into the settings row once: the currency, `pricesIncludeTax`,
  `taxCodes`, `taxGroups`, `defaultTaxGroup`, `taxId` (label, prefix, format,
  checksum), `documentValidity` (the flag and the notice, with `on: true`),
  `documentTitles`, `touristTax` (the tourist tax's local name, `{ label }`
  by language) and `businessRegistry` (its `number` and `office` labels; GR's
  GEMI; null where the preset declares none), beside `country`. The business time zone is the computer's,
  not the preset's hint.
- Every business file is created with a setup (`create` requires one), so
  `settings.getSettings` always returns them (`taxId` is null where the preset
  has no tax-ID rule, as Other). `settings.updateCountrySettings` replaces any of them, each
  given field whole (every tax group must name existing codes, and the default
  group must exist); the business country stays as chosen, and nothing applies
  a preset again. Settings > Financial settings shows the business country.
- The window reads a party's country preset itself for the tax ID's label
  (`taxIdLabel`, `src/lib/tax-id-warning.ts`). The business profile shows the
  registry fields only where the business file's `businessRegistry` setting
  names a registry (`businessRegistryLabels`), and an issued document labels
  the registry number with it in the document language (`labels.registryNumber`).
  Each shows in the interface (or document) language where the wording has
  one, else in the preset's own.
- Behaviour follows these settings, never the country:
  ESLint (`bun run lint`) fails on code in `src/`, `service/src/` or
  `desktop/` that compares against a preset's code, its alpha-3 code or its
  tax-ID prefix (`tools/policy-lint.test.ts` checks the rule). Tests:
  `service/tests/local/business-country.test.ts`,
  `desktop/e2e/business-country.spec.ts`.

### Tax engine

`src/shared/tax-engine.ts` is the one tax module, imported by the local service
and the window alike (it imports nothing). Tax codes and tax groups are the
settings the country preset seeded (`taxCodes`, `taxGroups`,
`defaultTaxGroup`); `settings.saveTaxCode` and `settings.saveTaxGroup` add one
or replace the one with its id (`isDefault: true` makes a group the default),
and Settings > Tax codes / Tax groups (`TaxSettingsCard`) edits them through
`src/features/settings/settings-storage.ts`. A rename keeps the label's other languages.
Settings > Catalog prices (the same card) changes the business default
`pricesIncludeTax` through `settings.updateCountrySettings`
(`savePricesIncludeTax`); the price-list dialog has the per-list switch.
Settings > Costs changes whether costs do (`saveCostsIncludeTax`, see "Profit"
above): purchase order lines take that, never `pricesIncludeTax`.
Catalog items carry a default `taxGroupId`, customers an overriding one (an
exempt group marks a customer exempt), and a sale line may name its own; a
line's group is the first of line, customer, item, business default
(`lineTaxGroupId`), and a save naming a group the business file lacks is a 400.
`computeLineTaxes` applies the group's codes in order (applyOnTop codes on the
net plus the taxes before them; exempt and reverse-charge codes carry zero tax
and their note), backs tax out of a tax-included amount or adds it to a
tax-excluded one, rounds each code's tax to the currency's decimals per line
(half away from zero), and returns the snapshot a line stores. Document totals are sums of
rounded lines. The owner-facing description is `docs/taxes.md`. Tests: `service/tests/local/taxes.test.ts`,
`src/features/settings/TaxSettingsCard.test.tsx`.

New customers and suppliers start in the business country, and a phone typed
without its country code is read as one of its numbers (`useBusiness()`'s
`countryAlpha3` / `countryAlpha2`; none for Other).
The customer and supplier forms check a tax ID against the preset of the
record's country (`taxIdWarning`, `src/lib/tax-id-warning.ts`, on this
computer only). A mismatch shows a warning naming the preset's tax-ID label and
never blocks saving: the form sends the tax ID as typed and the local service
stores it unchanged. Countries without a preset, and "Other", take any tax ID.

## Typography

The interface is set in Inter (variable, with its optical-size axis) and
JetBrains Mono, from the npm packages `@fontsource-variable/inter` and
`@fontsource-variable/jetbrains-mono`, imported in `src/main.tsx` so the build
bundles their Latin, Greek and Cyrillic subsets (the browser picks one per
`unicode-range`) and `tools/third-party-notices.mjs` lists their OFL notices.
Don't load fonts from the network, and don't add a face that lacks Greek.
`public/fonts/` holds only Noto Sans, which every printed document uses
(`components/documents/pdf-fonts.ts` for PDFs, `documents.css` for the
sheet); `OFL.txt` must ship with it.

---

## Build and test

Bun is the standard runner. Nothing below needs an account or a key.

```sh
bun install
bun run dev:local      # local service on a dev business file, 127.0.0.1:8787
bun run dev            # vite dev server (proxies /api to dev:local)
bun run build          # vite build → dist/ (esbuild: does NOT typecheck)
bun run lint           # ESLint (src, service, desktop, tools) + knip (unused exports, files, deps) + the class audit
bun run test:frontend  # vitest over src/**, tools/** and desktop/**
bunx tsc -p tsconfig.app.json --noEmit   # frontend typecheck
bun run desktop        # the Electron app from source
bun run typecheck:desktop
bun run test:desktop   # Playwright drives the unpackaged Electron app

cd service && bun install && bun run typecheck   # src and tests
bun run test           # unit tests of the shared handler code
bun run test:local     # local service on encrypted business files (runs on Node)

cd ..
node tools/third-party-notices.mjs --check   # THIRD-PARTY-NOTICES.md is current
pipx run --spec "reuse[charset-normalizer]==6.3.0" reuse lint   # REUSE covers every file
sh tools/quickstart.sh                       # the CONTRIBUTING.md quickstart, in a fresh clone
```

`bun run build` will ship an undefined variable or a type error, so run the
`tsc` line before calling a frontend change done. `vitest.config.ts` takes
vite's `define` and alias, runs `src/` tests in jsdom (their polyfills, pointer
capture included, live once in `src/test/setup.ts`) and `tools/` and `desktop/`
tests in Node; `tools/vitest.sh` runs it on Bun, because Node 25+'s own
`localStorage` shadows jsdom's. After every test `setup.ts` clears
`localStorage`, the language preference and the marks on `<html>`. A window
test talks to the local service through `serveRpc(answers)`
(`src/test/service.ts`): answers keyed by RPC name and typed by its result
(any part of it, `Fixture<T>`), a function of the sent arguments or a
`Response` (`refusal(code, message, status)` for an error); an RPC with no
answer gets `[]`; `sent(name)` is what the window sent, typed by the RPC's
arguments, and `firstSent(name)` waits for the first such call. `RpcFixture<N>`
types an answer a test keeps in a variable. Never a hand-written `vi.fn(async (url) => …)` fetch stub that
matches URLs. It renders through `renderInApp(ui, { business })` or passes
`appWrapper(business)` as a `wrapper` (`src/test/render.tsx`): the shared
query client plus the business settings, with the cache cleared after every
test of a file that imports it; a page wraps `ui` in its own router or page
actions. Only the transport's own tests (`rpc-client`, `rpc-hooks`) stub
`fetch` by hand. Bun 1.4.5 or later is the
development and test runner (`engines` in both `package.json` files, and the
version CI installs). `test:local` loads the SQLite3 Multiple Ciphers addon, so
vitest runs it on Node 22.14 or later (its `node` shebang does this even under
`bun run`); CI runs it on macOS, Windows and Linux under the Node major the
shipped Electron bundles. Regenerate a lockfile with `npx -y bun@1.4.5 install`;
CI installs with `--frozen-lockfile`.

## Definition of done

- Implementation complete; focused tests pass; full `bun run test:frontend`
  passes; `bun run lint` + `bun run build` pass; the frontend typecheck (strict)
  has no errors; for service changes `cd service && bun run typecheck`, `bun run test`
  and `bun run test:local` pass too; for desktop changes `bun run
  typecheck:desktop` and `bun run test:desktop`.
  Run the full frontend suite with no dev server running.
- Add or update tests for every meaningful behaviour change (what the user
  sees after a save, optimistic rollback where used, server idempotency, no
  unintended side effects). The refresh rule has its own tests
  (`src/lib/query-client.test.ts`, `src/lib/rpc-hooks.test.tsx`); don't pin a
  domain function's RPC name or refresh list in a mock-only test.
- Every commit carries a DCO sign-off (`git commit -s`); CI rejects pull
  requests with an unsigned commit.
- Docs stay accurate; no overclaiming. Be honest about blockers and partial work.

## Agent skills

### Issue tracker

GitHub Issues in this repository. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` plus `docs/adr/`. See `docs/agents/domain.md`.

### Project skills

`.claude/skills/untangle-codebase/` maps hidden links, needless links, surplus and special cases across the codebase, then redesigns and fixes them. Load it before a structural clean-up. Skills are the only tracked files allowed under a per-tool folder.
