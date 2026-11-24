# External effects registry

This registry distinguishes provider writes from read-only integrations. It is
the rollout ledger for `external_intents`; it does not claim that an effect is
safe merely because its surrounding business mutation is idempotent.

## Adopted

| Effect | Entry point | Identity and outcome handling |
| --- | --- | --- |
| Accountant export email | `worker/src/routes/accountant.ts` (`accountant.emailExport`) | Organization-scoped intent. `clientMutationId` is also sent to Resend as `Idempotency-Key`; HTTP rejection is `failed`, while timeout/network failure is `unknown_reconcile`. Confirmed delivery replays without sending. |
| myDATA invoice submission | `worker/src/routes/mydata.ts` (`mydata.submitInvoice`) | One semantic provider key per organization/invoice submission. MARK/UID are persisted as provider result/request IDs. Provider rejection is retryable only as a new logical mutation; transport ambiguity is recorded in both the intent and transmission audit and is never resent. |
| myDATA invoice cancellation | `worker/src/routes/mydata.ts` (`mydata.cancelInvoice`) | One semantic provider key per organization/invoice/MARK cancellation. Confirmed cancellation repairs local state after a post-provider crash; ambiguous outcomes require reconciliation. |
| Polar checkout, portal, top-up, cancellation | `worker/src/routes/billing.ts` | Organization-scoped intents protect every outbound SDK call. Checkout/portal URLs are replayed from confirmed intents. Cancellation uses the subscription/mode as its semantic provider key. SDK transport outcomes are treated as ambiguous, not blindly retried. |
| Superseded customer avatar deletion | `worker/src/routes/customers.ts` (`customers.updateCustomerAvatar`) | The replacement row is written first. `worker/src/lib/r2-cleanup.ts` persists an R2 deletion intent before deleting; failed/ambiguous deletion remains observable as pending reconciliation instead of being silently swallowed. |
| Superseded booking logo deletion | `worker/src/routes/settings.ts` (`settings.updateBookingSettings`) | The prior delete-before-write race is removed. Settings, receipt, and activity state are written before the old logo is handed to the durable R2 cleanup boundary. |
| Superseded profile avatar deletion | `worker/src/routes/profiles.ts` (`profiles.updateOwnAvatar`) | User-scoped cleanup begins only after both the profile projection and Better Auth user image update complete. An R2 failure cannot leave the prior object silently orphaned. |
| Polar webhook delivery | `worker/src/routes/billing.ts` (`POST /api/billing/webhook`) | The signed `webhook-id` is mandatory. An organization-scoped intent and semantic advisory lock atomically claim one handler; concurrent delivery returns non-success so Polar retries. Confirmed deliveries replay without domain effects, while definite local failures release the claim for safe retry. |
| Receivables reminder email | `worker/src/routes/receivables.ts` (`receivables.sendReminder`) | Each logical mutation is claimed before Resend, uses a provider idempotency key, and distinguishes provider rejection from unknown transport outcome. |
| Scheduled report/alert email | `worker/src/routes/schedules.ts` (`executeSchedule`, `schedules.runNow`) | Each schedule run and recipient gets a stable SHA-256 delivery identity with no recipient PII in the key. Manual runs use transactional prepare/finalize executors around provider delivery. Partial runs replay confirmed recipients without sending them again; unknown delivery remains blocked for reconciliation rather than being blindly retried. |
| Better Auth transactional email | `worker/src/auth.ts` reset, invitation, and OTP callbacks | Reset/OTP deliveries are user-scoped and invitations are organization-scoped. Low-entropy OTPs and reset URLs are represented only by `BETTER_AUTH_SECRET`-keyed HMAC fingerprints before request hashing; OTPs, URLs, recipient addresses, and message bodies are not persisted in the intent. |
| R2 cleanup queue/reconciliation | `worker/src/lib/r2-cleanup.ts`, scheduled from `worker/src/index.ts` | `queueR2CleanupIntent(tx, ...)` lets new callers enqueue in the same business transaction, eliminating the commit-to-enqueue gap. The hourly cron safely processes requested, expired-pending, and `unknown_reconcile` R2 deletes because deletion is idempotent; email, billing, and myDATA unknowns are deliberately excluded. |
| Invoice PDF email | `worker/src/routes/invoices.ts` (`invoices.emailInvoice`) | Validation/OCC and intent enqueue commit transactionally before Resend. Delivery uses a stable provider idempotency key; rejection becomes `failed` and ambiguous transport becomes `unknown_reconcile`. Confirmed delivery records `lastEmailed*` and increments invoice version in a second executor transaction without resending. |
| Superseded supplier avatar deletion | `worker/src/routes/inventory.ts` (`inventory.updateInventorySupplierAvatar`) | Supplier update, receipt, activity/feed state, and the R2 deletion intent commit together. The old object is processed only after the owning row references the replacement. |

The shared delivery boundary is `worker/src/lib/external-effect.ts`. It takes a
Postgres advisory transaction lock on the semantic provider identity before it
creates/claims an intent, closing the race between distinct client mutation IDs
for the same provider operation. `pending`, `confirmed`, and
`unknown_reconcile` intents dominate fresh retries. Provider payloads, tokens,
credentials, email bodies, and files are never stored in `external_intents`.

## Pending adoption

| Priority | Effect | Concrete path | Required conversion |
| --- | --- | --- | --- |
| P1 | R2 orphan collection | `worker/src/index.ts` (`POST /api/files`) and `worker/src/routes/bro.ts` upload path | Upload creates an unattached object before the owning row exists. Add attachment state/expiry and a scheduled orphan collector. Do not infer attachment from upload success. |
| P1 | Delivery-client registration (DCL) | `worker/src/lib/mydata.ts` (`sendDeliveryClientRegistrationsToAade`) | The provider function exists but has no active route caller. Any future caller must adopt the myDATA intent boundary before activation. |
| P2 | Platform webhook dispatch | `platform_webhooks` / `webhook_events` schema | No active outbound dispatcher exists in current Worker source. A future dispatcher must atomically claim deliveries and use the event ID as the provider key. |

## No outbox required

- `worker/src/routes/external.ts` performs authenticated GEMI, Google Places,
  and avatar-source reads. These spend quota but do not mutate provider state;
  bounded reads, caching, and rate limits are the relevant controls.
- `worker/src/routes/media.ts` only signs a short-lived upload URL. The actual R2
  upload and its orphan lifecycle are tracked separately above.
- Turnstile verification and Polar customer-state reconciliation are read-only
  provider checks. They must not be represented as successful external writes.

## Remaining operational work

- Add provider-specific reconciliation for myDATA and Polar. A generic retry of
  an unknown intent is forbidden.
- Add metrics/alerts for intent age, pending leases, unknown outcomes, failed
  deliveries, and reconciliation latency.
- Add an orphan attachment table or equivalent durable ownership record before
  implementing the R2 collector.
