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
| Receivables reminder email | `worker/src/routes/receivables.ts` (`receivables.sendReminder`) | Each logical mutation is claimed before Resend, uses a provider idempotency key, and distinguishes provider rejection from unknown transport outcome. |
| Scheduled report/alert email | `worker/src/routes/schedules.ts` (`executeSchedule`, `schedules.runNow`) | Each schedule run and recipient gets a stable SHA-256 delivery identity with no recipient PII in the key. Manual runs use transactional prepare/finalize executors around provider delivery. Partial runs replay confirmed recipients without sending them again; unknown delivery remains blocked for reconciliation rather than being blindly retried. |
| Invoice PDF email | `worker/src/routes/invoices.ts` (`invoices.emailInvoice`) | Validation/OCC and intent enqueue commit transactionally before Resend. Delivery uses a stable provider idempotency key; rejection becomes `failed` and ambiguous transport becomes `unknown_reconcile`. Confirmed delivery records `lastEmailed*` and increments invoice version in a second executor transaction without resending. |

The shared delivery boundary is `worker/src/lib/external-effect.ts`. It takes a
Postgres advisory transaction lock on the semantic provider identity before it
creates/claims an intent, closing the race between distinct client mutation IDs
for the same provider operation. `pending`, `confirmed`, and
`unknown_reconcile` intents dominate fresh retries. Provider payloads, tokens,
credentials, email bodies, and files are never stored in `external_intents`.

## Pending adoption

| Priority | Effect | Concrete path | Required conversion |
| --- | --- | --- | --- |
| P1 | Delivery-client registration (DCL) | `worker/src/lib/mydata.ts` (`sendDeliveryClientRegistrationsToAade`) | The provider function exists but has no active route caller. Any future caller must adopt the myDATA intent boundary before activation. |
| P2 | Platform webhook dispatch | `platform_webhooks` / `webhook_events` schema | No active outbound dispatcher exists in current Worker source. A future dispatcher must atomically claim deliveries and use the event ID as the provider key. |

## No outbox required

- Attachments (customer and supplier avatars) are rows in the business file
  (`worker/src/local/files.ts`). A replaced or removed file's row is deleted in
  the same write transaction, so there is no object store, cleanup queue or
  orphan collector. The R2 bucket, upload tokens and the hosted booking logo
  are removed.
- Turnstile verification is a read-only provider check. It must not be
  represented as a successful external write.

## Remaining operational work

- Add provider-specific reconciliation for myDATA. A generic retry of an
  unknown intent is forbidden.
- Add metrics/alerts for intent age, pending leases, unknown outcomes, failed
  deliveries, and reconciliation latency.
