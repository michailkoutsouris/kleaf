# External effects registry

An external effect is anything that reaches outside the computer: a provider
write (email, tax-authority transmission, object storage), a public endpoint
other people's browsers call, or a background call home. The offline app has
one: the update check against the project's GitHub Releases (ADR-0004,
`docs/updates.md`), which sends no business data and can be turned off. Every
other outbound request is refused (spec stories 46 and 47, enforced by the
desktop shell's network policy and the blocked-egress release gate, which
allows the update host alone).

This registry lists every external effect the hosted web app had, where it
lived in the code, and what the offline app does instead, naming the ticket
that removed it or gave it an offline replacement. The hosted backend itself
was deleted with #38, so none of that code remains.

The rule: nothing in the local service or the window reaches outside the
computer. The desktop shell's network policy refuses every other request and
the blocked-egress release gate checks it; a change that needs an outside
effect is a decision recorded here first, with its ticket.

## External effects

| Effect | Entry points | Hosted behaviour | Offline |
| --- | --- | --- | --- |
| `Accountant export email` | `accountant.emailExport` | Resend, through an organization-scoped `external_intents` claim (`clientMutationId` sent as `Idempotency-Key`; rejection is `failed`, transport ambiguity `unknown_reconcile`) | Removed (#48): the export is saved through a native save dialog |
| `Scheduled report and alert email` | `schedules.saveSchedule`, `schedules.runNow`, the hourly cron (`runDueSchedules` in `service/src/index.ts`) | Resend, one SHA-256 delivery identity per run and recipient | Removed (#36), with the schedule settings, their table and the cron entry point; the dashboard's Needs attention card lists what the digests mailed, and the desktop shell shows one local notification at start |
| `myDATA invoice submission` | `mydata.submitInvoice` (deleted) | AADE `SendInvoices`, one provider key per organization and invoice; MARK/UID stored | Removed (#35): recorded fiscal documents (`fiscalDocuments.*`), entered by the owner and labelled "entered by you, not verified"; the invoice's transmission fields are dropped |
| `myDATA invoice cancellation` | `mydata.cancelInvoice` (deleted) | AADE `CancelInvoice` per invoice and MARK | Removed (#35) |
| `myDATA credentials and transmission records` | `mydata.saveCredentials`, `mydata.getSettings`, `mydata.listTransmissions` (deleted) | Stores the AADE credentials the two effects above use | Removed (#35), with the credentials settings card; the business file has no credentials or transmissions table |
| `Client-registry transmission` | `clientRegistry.submitEntry` | AADE digital client registry, through `sendClientRegistryEntry` (`service/src/lib/mydata.ts`) with the organization's AADE credentials; one provider key per organization and entry (`clientRegistryProviderIdempotencyKey`), ambiguity recorded on the intent | Removed (#32): the registry became the vehicle check-in log (`checkInLog.*`), which never transmits; the submit action, `sendClientRegistryEntry` and its use of the AADE credentials are deleted |
| `Delivery-client registration (DCL)` | `sendDeliveryClientRegistrationsToAade` (`service/src/lib/mydata.ts`, deleted), no route called it | AADE DCL endpoint | Removed (#35) with the transmission code |
| `Superseded customer avatar deletion` | `customers.updateCustomerAvatar` | R2 delete through a durable cleanup intent | Replaced (#10): replacing an avatar deletes the superseded file's row in the business file |
| `Superseded supplier avatar deletion` | `suppliers.updateSupplierAvatar` | R2 delete through a cleanup intent | Replaced (#10), as above |
| `Superseded booking logo deletion` | `settings.updateBookingSettings` | R2 delete through a cleanup intent | Removed (#10) with the booking page's logo |
| `R2 cleanup queue and reconciliation` | the hourly cron | Retries requested, expired and unknown R2 deletes | Replaced (#10): files are rows in the business file, deleted in the same transaction |
| `File upload and serving` | `media.generateAvatarUploadUrl`, the Worker's `POST /api/files` and `GET /api/files/:key` | Signed upload token, unattached R2 object, served to its organization | Replaced (#10): uploads go through dispatch, reads through the app protocol |
| `Platform webhook dispatch` | `platform_webhooks` and `webhook_events` tables, no dispatcher | Nothing sends today | Removed (#34): the tables are not carried into SQLite; the Postgres schema went with #38 |
| `Email delivery and the intent outbox` | `service/src/lib/email.ts`, `service/src/lib/resend-effect.ts`, `service/src/lib/external-effect.ts`, the `external_intents` table | The shared Resend client and the provider-write boundary every effect above used | Removed (#38) after its last caller: nothing in the app or the local service can send email |
| `Error reporting` | Sentry in the UI, the Worker and the build-time source-map upload | Errors, traces, logs and source maps | Removed (#13) |
| `Neon usage monitor` | the hourly cron's `monitorNeonComputeUsage` | Polled Neon's control-plane API and alerted through Sentry | Removed (#13) |
| `Bot challenge` | Turnstile script and server-side siteverify | Challenge script fetch and a verification call | Removed (#13); its sign-in and lead forms went with #8 and #15 |
| `Update check` | the `/version.json` poll | Polled the deployed version every 5 minutes and on focus | Removed (#13); replaced (#72) by the desktop app's check of GitHub Releases at launch and daily, from the main process on a session that reaches the update host alone, with a setting that turns it off |
| `Realtime hub and change poll` | `GET /api/sync/connect` (WebSocket to the `SyncHub` Durable Object), `GET /api/sync/changes` | Server-shaped invalidation hints for open tabs | Replaced (#13): the local service's in-process change events refresh every open window |
| `Bug and feature forms` | `feedback.*` RPCs | Rows for the maintainers to read on the hosted database | Replaced (#13): "Report an issue" opens the public tracker in the system browser with the version filled in; the app sends nothing |

Removed before this audit, so no route below carries them: accounts, OAuth
sign-in and account linking (#8); the AI assistant and its provider (#14);
billing, credits, the admin routes and the enterprise lead form (#15); the
business-registry lookup, address autocomplete, geocoding and map tiles (#16);
the public booking page, its endpoints and token, and the appointment
confirmation email, which became a confirmation the owner saves as a PDF,
sends as an email draft or prints (#31); the payment reminder email, which
became a reminder the local service prepares and the owner opens as an email
draft in their own mail app or prints as a letter (#25); the public quote and
invoice pages a share link opened, their endpoints, links table and RPCs, and
the customer's online answer, which the owner now records with the quote's
status actions while the quote itself goes out as a PDF, an email draft or a
print (#26); the invoice PDF email, which became a PDF the owner saves through
a native save dialog, prints, or sends from their own mail app: the window
saves the PDF, opens a `mailto:` draft to the customer and reveals the file to
attach (#27).
