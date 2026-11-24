# Module inventory and tenancy removal (offline single-business ERP)

Research input for `docs/offline-desktop-plan.md`, delivery step 1. Code facts as of commit `7339c505` (2026-11-24). This is a classification, not a decision record.

**Summary**
1. The 49 files in `worker/src/routes` split into **21 retain, 16 adapt and 12 retire**. Everything retired is hosted, online or multi-user: auth/org, billing, admin, AI, public links, email, myDATA/GEMI/Places, realtime.
2. The 85 `pgTable`s split into **44 retain, 8 adapt and 33 retire**. 77 have an `organizationId` column. 78 carry at least one app-user-id column: 65 through `syncState()` plus 13 with explicit user columns only.
3. User identity matters in four places: History attribution, row stamps (`createdBy/updatedBy/deletedBy`), per-user preferences/notifications/receipts and three approval/cancel stamps. Assignments already point to **personnel**, not users, so accepted decision 4 needs no data change.
4. The roles are enforced in two places: Better Auth AC (`lib/access.ts`) and handler guards (`requireWriteSession`, `MANAGE_ROLES`, owner-only checks), plus about 372 client references. The registry's read/mutation classifier is worth keeping as the MCP read-only boundary.
5. The retired areas total roughly **47k lines** (about 12.3k worker, 14.3k client, 12.5k site, plus console, email previews, e2e, tools and tests). Accepted decision 3 cannot reuse the existing export endpoint (see section 5).

## 1. Worker routes and frontend counterparts

The router is `src/App.tsx`. Public routes are at `src/App.tsx:187-205`, protected routes at `:211-263` and legacy redirects at `:270-370`. RPCs are mounted through `worker/src/routes/registry.ts:62-103`. Non-RPC routes are registered at `worker/src/index.ts:350-364`.

| Route file (LOC) | Frontend counterpart | Class | Reason | Online dependency |
| --- | --- | --- | --- | --- |
| accountant.ts (400) | `components/invoicing/AccountantExportDialog.tsx` | adapt | Keep `getExport`. Drop `emailExport` (`accountant.ts:303`). | Resend email |
| activity.ts (87) | `HistoryService` (`App.tsx:263`) | adapt | Keep History and reversal. Remove the `MANAGE_ROLES` gate (`activity.ts:13-17`). | none |
| admin.ts (802) | `console/` | retire | Cross-tenant platform admin (`admin.ts:772-786`). | Polar customer state |
| billing.ts (661) | `settings/Billing.tsx`, `Pricing.tsx`, `components/billing` | retire | Subscriptions and credits. | Polar checkout, portal and webhook |
| booking.ts (1003) | `BookingPage`, `ManageBookingPage` (`App.tsx:196-197`) | retire | Public self-booking (`booking.ts:615-894`). | **Public customer links** |
| bookings.ts (185) | `AccommodationService`, `components/bookings` | adapt | Keep guest bookings. `setMyDataStatus` (`bookings.ts:177`) becomes a manual note. | `platform*` fields are manual text only (`schema.ts:736-738`) |
| bro.ts (426) | `BroChat` (`App.tsx:219`), `components/bro`, `BroContext` | retire | Embedded AI. | Anthropic API, R2 |
| calendar.ts (535) | `CalendarService` | retain | Aggregates local records and custom calendars. Has no external feed (`calendar.ts:53-66`). | none |
| catalog.ts (578) | `ProductsServices` | retain | Core catalog. | none |
| clientRegistry.ts (741) | `components/vehicles/ClientRegistryTab.tsx` | adapt | Keep the entry/exit log. Drop `submitEntry` (`clientRegistry.ts:451`). | **AADE client-registry transmission** |
| crm.ts (647) | `CrmService` | retain | Leads are local records. | none |
| customerSales.ts (1018) | `ReportsService` (`/operations/sales`) | retain | Core sales and stock. | none |
| customers.ts (554) | `CustomerService`, `CustomerDetailPage` | adapt | Avatar moves from R2 to a local attachment. | R2 |
| deletes.ts (32) | `DeleteConfirmDialog` | retain | Dependency analysis. | none |
| enterprise.ts (48) | `site/` contact form, `Pricing` | retire | Sales leads. Public RPC at `index.ts:372`. | Turnstile |
| external.ts (270) | place autocomplete, org setup, supplier dialog | retire | GEMI, Places and avatar-source proxies (`external.ts:219-238`). | **GEMI, Google Places**, remote image fetch |
| feedback.ts (183) | `components/dashboard/FeedbackDialogs.tsx` | retire | Product feedback sent to the vendor. | vendor-side tables |
| inventory.ts (2376) | `InventoryService`, `SuppliersAndOrdersService`, `SupplierDetailPage` | adapt | Supplier avatar moves from R2 to local. | R2 |
| invoices.ts (1629) | `InvoicingService` | adapt | Keep numbering, credit notes and delivery notes. Drop `emailInvoice` (`invoices.ts:1370`). The PDF is already rendered client-side (`:1365-1366`). | Resend |
| locations.ts (351) | `LocationsService` | retain | Mandatory foreign key on 9 tables. | none |
| media.ts (15) | `lib/profile-image.ts` | adapt | HMAC upload token becomes a local attachment write (`index.ts:631-651`). | R2 |
| mydata.ts (693) | `MydataSettingsCard`, `InvoicingService` | retire | Submission, cancellation and stored credentials. | **myDATA (AADE)** |
| pageData.ts (442) | `Dashboard` and page loaders | retain | Read aggregates. Also reads legacy `bills`/`sales`. | none |
| personnel.ts (268) | `PersonnelService` | retain | Staff records (decision 4). | none |
| priceLists.ts (275) | catalog and customers | retain | | none |
| productCatalogLinks.ts (449) | `ProductsServices` | retain | | none |
| profiles.ts (261) | `AccountSettings`, `UserPreferencesSyncContext` | adapt | Becomes one local preferences row. Drop the user avatar. | R2 |
| purchaseOrders.ts (1633) | `SuppliersAndOrdersService` | adapt | Drop the role check on approval (`purchaseOrders.ts:687-691`). | none |
| quotes.ts (459) | `QuotesService` | retain | Its share button retires with share.ts. | none |
| realtime.ts (291) | `LiveSyncProvider`, `lib/realtime-sync.ts` | retire | SyncHub Durable Object fan-out (`realtime.ts:140,213`; `wrangler.jsonc:110-116`). Replace with in-process invalidation. | **realtime** (websocket) |
| receivables.ts (252) | `components/reports/ReceivablesSection` | adapt | Keep `getAging`. Drop `sendReminder` (`receivables.ts:120`). | Resend |
| recurringExpenses.ts (199) | `components/bills/RecurringExpensesPanel` | retain | Generated manually, no cron (`recurringExpenses.ts:1-2`). | none |
| registerClosures.ts (460) | `RegisterClosureService` | retain | | none |
| registry.ts (192) | — | adapt | Drop role gating. Keep the read/mutation classifier (`registry.ts:111-182`). | none |
| reminders.ts (172) | `NeedsAttentionCard` | retain | Computed locally. | none |
| rentalAgreements.ts (426) | `VehiclesService`, `VehicleDetailPage` | retain | | none |
| repairOrders.ts (734) | Vehicles pages, `RepairOrderDialog` | retain | | none |
| reports.ts (702) | `ReportBuilderService` | retain | Keep the `SOURCE_REGISTRY` boundary. Includes a legacy `bills` source (`reports.ts:110-111`). | none |
| schedules.ts (970) | `components/reports/SchedulesSection` | retire | Emailed reports and alerts on an hourly cron (`schedules.ts:1-15`; `index.ts:684-692`). | Resend, cron |
| serviceAppointments.ts (893) | `AppointmentsService`, `AppointmentDialog` | adapt | Drop the confirmation email (`serviceAppointments.ts:184-299`) and `publicManageToken` (`schema.ts:1954`). | Resend, **public manage link** |
| settings.ts (674) | `OrganizationSettings` and settings cards | adapt | Drop `MANAGE_ROLES` (`settings.ts:94,203,307,413`). Retire the booking page token and logo (`:410-437`, `:586-639`). | R2, **public booking token** |
| share.ts (464) | `SharePage` (`/share/:token`), quote and invoice share buttons | retire | Public customer links (`share.ts:146-167`). | **Public customer links** |
| shifts.ts (327) | `PersonnelService` | retain | Keyed by `personnelPublicId` (`schema.ts:436`). | none |
| tracking.ts (695) | `TrackingDialog` | retain | Serials and lots. | none |
| types.ts (37) | — | adapt | The `RpcCtx` session loses its user and role (`session.ts:18-24`). | none |
| userEvents.ts (31) | `LiveSyncProvider` toasts | retire | Session-revoked and role-change events (`userEvents.ts:5-7`). | none |
| userOrg.ts (660) | `AuthContext`, `OrganizationSettings`, `DataManagement`, `OrganizationSetup` | adapt | Retire `/api/user/*` and membership. Move issuer metadata (`userOrg.ts:364-419`) into the business profile. Reuse export/import/wipe (`:432-620`) as local backup. | GEMI (via external.ts) |
| vehicleSalesListings.ts (362) | Vehicles pages | retain | Local listing records. | none |
| vehicles.ts (302) | `VehiclesService`, `VehicleDetailPage` | retain | | none |

**Non-route worker code**

| Code | Treatment |
| --- | --- |
| `auth.ts` and `auth.config.ts` | Retire. Better Auth plugins: 2FA, passkey, organization, admin, email OTP (`auth.ts:235-290`). |
| `session.ts` | Adapt into a local unlock session. |
| `index.ts` | Adapt. Keep the RPC dispatch (`:367`). Drop the hourly cron (`:682-718`) and Sentry (`:726-738`). |
| `bro/` | Retire. |
| `durable/SyncHub.ts` | Retire. |
| `db/` | Adapt: Postgres to a local engine. |
| `validation/` | Retain: zod at the trust boundary. |
| `lib/` retire | `access`, `email`, `resend-effect`, `turnstile`, `polar`, `credits`, `entitlements`, `billing-hooks`, `neon-usage-monitor`, `database-capacity`, `runtime-observability`, `external-effect`, `external-intents`, `r2-cleanup`, `uploadToken`, `mydata`, `address`, `sync-cursor`. |
| `lib/` adapt | `activity`, `activityReverse`, `orgContext`, `sync`, `mutation-*`. |
| `lib/` retain | `deleteGuard`, `customerSaleStock`, `publicIds`, `geo`, `naceSectors`, `zonedDateTime`, `normalize`. |

**Client pages without a worker route**

| Page | Treatment |
| --- | --- |
| `Login`, `Signup` (`App.tsx:187-188`) | Retire. Replace with a local unlock screen. |
| `Pricing` (`:191`), `PrivacyPolicy` (`:370`) | Retire. |
| `OrganizationSetup` (`:201-205`) | Adapt into an optional business profile. |
| `Dashboard`, `Operations` | Retain. |

**Client-side online calls missing from the registry**

These must also be removed:
- Nominatim geocoding (`src/hooks/use-geocode.ts:29`)
- CARTO map tiles (`src/components/ui/map.tsx:281-284`)
- Browser Sentry (`src/lib/sentry.ts`)
- Turnstile (`src/lib/turnstile.ts`)

**The registry is out of date in two places**
- `docs/external-effects-registry.md` says the AADE client-registry transmission has no route caller. In fact `clientRegistry.submitEntry` calls `sendClientRegistryEntry` (`clientRegistry.ts:15-18,451`).
- The registry does not list the appointment confirmation email (`serviceAppointments.ts:27,294`).

**Also out of date in CLAUDE.md:** it says "Realtime: none", but SyncHub is wired (`index.ts:51,353`).

**Other surfaces**

| Surface (LOC) | Class | Reason |
| --- | --- | --- |
| `console/` (1,439) | retire | Platform admin SPA. Users, orgs, Polar, leads, audit (`console/pages/*`). |
| `site/` (12,506) | retire from product | Hosted marketing site. Posts leads to `enterprise.submitLead` (CLAUDE.md). An open-source project site would be a separate decision. |
| `email-previews/` (1,136) | retire | OTP and invitation email templates. 18 files, half of them `* 2.html` duplicates. |
| `e2e/` (591) | retire | All 3 specs test the hosted login, signup or realtime flows (`e2e/tests/*`). Keep the Playwright setup for desktop tests. |
| `tools/audit-classnames.mjs`, `vitest.sh` | retain | Dev tooling. |
| `tools/download-lordicons.mjs` | retain (dev-time) | Network access at build time only (`:62`). Icons ship in `public/`. |
| `tools/capture-site-shots.ts`, `generate-sitemap.ts` | retire | Site only. |
| `tools/seed-demo-org.ts` (1,014) | adapt | Seeds through hosted auth. Rework into synthetic offline fixtures (draft plan step 6). |

## 2. Tables (85 `pgTable`s in `worker/src/db/schema.ts`)

**Retain (44)**, unchanged apart from tenancy columns:
- Catalog and items: `product_service_templates`, `products_services`, `price_lists`, `price_list_items`, `product_inventory_components`, `product_service_suppliers`, `product_service_bundle_components`
- Contacts and staff: `customers`, `leads`, `lead_activities`, `personnel`, `work_shifts`
- Sales: `register_closures`, `customer_sales`, `customer_sale_items`, `customer_sale_item_stock_impacts`
- Accommodation and quotes: `booking_documents`, `quotes`, `quote_items`
- Inventory: `inventory_suppliers`, `inventory_supplier_contacts`, `inventory_categories`, `locations`, `inventory_items`, `inventory_item_suppliers`, `inventory_stock_movements`, `inventory_serials`, `inventory_lots`, `inventory_stock_counts`, `inventory_stock_count_items`
- Invoicing and purchasing: `invoice_sequences`, `recurring_expenses`, `purchase_orders`, `purchase_order_items`, `purchase_order_receipts`, `purchase_order_receipt_items`
- Vehicles and scheduling: `vehicles`, `repair_orders`, `repair_order_items`, `vehicle_sales_listings`, `rental_agreements`, `calendar_events`, `calendar_sources`
- Reports: `saved_reports`

**Adapt (8):**

| Table | Change |
| --- | --- |
| `settings` | Absorbs the issuer details from Better Auth `organization.metadata`. |
| `bookings` | `mydata*` status becomes a manual or historical field. |
| `invoices` | `mydata*` (`schema.ts:1584-1592`) and `lastEmailed*` (`:1599-1600`) become historical. Keep `issuerSnapshot` (`:1610`). |
| `service_appointments` | Drop `publicManageToken` (`:1954`). |
| `profiles` | Becomes a single local preferences row. |
| `activity_log` | Actor attribution changes (see options below). |
| `mutation_receipts` | Keep for idempotency. Absorbs `user_mutation_receipts`. |
| `client_registry_entries` | Keep the log, drop transmission. |

**Retire (33):**
- Auth and users: `reset_attempts`, `user_events`, `user_mutation_receipts` (merge into `mutation_receipts`)
- Realtime and outbox: `sync_changes`, `external_intents`
- myDATA: `mydata_credentials`, `mydata_transmissions`
- Platform sync (Airbnb/email, removed): `platform_credentials`, `platform_sync_logs`, `platform_webhooks`, `webhook_events`, `processed_emails`
- Dead tables, referenced only in the purge list (`orgContext.ts:182-233`): `accommodation_config`, `tax_submissions`, `mydata_submissions`, `domain_events`
- Legacy read-only tables, never written: `sales` (`calendar.ts:245`), `bills` (`reports.ts:111`), `suppliers`
- Vendor and email: `feature_requests`, `bug_reports`, `report_schedules`, `share_links`
- AI: `agent_conversations`, `agent_messages`, `agent_usage`, `agent_jobs`
- Billing and admin: `org_subscriptions`, `credit_balances`, `credit_ledger`, `polar_events`, `enterprise_leads`, `admin_audit`

**Better Auth tables** (`user`, `session`, `account`, `organization`, `member`, `invitation`, 2FA, passkey) live outside `schema.ts` and are created by `better-auth migrate` (`worker/package.json:18`). They all retire, but `organization.metadata` holds the issuer details (`userOrg.ts:384-419`, `orgContext.ts:15-33`) and has to move into the business profile.

**Counts**
- **77/85** tables have `organizationId`, either directly or through `orgTimestamps()` (`schema.ts:56-59`).
  - It is nullable on `product_service_templates`, where null means a global seed (`:253-255`), and on `user_events`.
  - `sync_changes` and `external_intents` are scoped by `scopeType`/`scopeId` instead (`:133-134`, `:161-162`).
- **65** tables use `syncState()`, which adds `updatedByUserId` and `deletedByUserId` (`:61-67`).
- **38** tables have explicit user columns: `createdByUserId`, `userId`, `actorUserId`, `assignedToUserId`, `performedByUserId`, `approvedByUserId`, `cancelledByUserId`, `technicianUserId`, `assignedTechnicianUserId`.
  - One exception: `mydata_credentials.aadeUserId` is an AADE login, not an app user.
- **Union: 78 tables** carry at least one app-user-id column.
- Worker code has 1,959 `organizationId`/`orgId` references across 65 files (grep).

**Where user identity has meaning**

| Use | Code | Offline meaning |
| --- | --- | --- |
| History attribution | `recordActivity` writes `actorUserId`/`actorName` (`lib/activity.ts:387-397`). `logEntityActivity` takes them from the session (`:444-448`). Reversal stamps `reversed_by_user_id` (`activityReverse.ts:843`). The UI shows `actorName` (`HistoryService.tsx:427`, `PurchaseOrderDetailDialog.tsx:135`, `BillDetailDialog.tsx:146`). | No user exists. See the options below. |
| Agent attribution | B.R.O. appends "(B.R.O.)" to the user name (`bro/agent.ts:122-128`, `bro/ingest.ts:92`). | Precedent for labelling writes by source, e.g. MCP later. |
| Row stamps | `sync.ts:62-88` (updated/deleted by). 29 `createdByUserId:` writes in routes. | Write null. Keep the columns for imported history. |
| Approval and cancellation | PO `approvedByUserId` (`purchaseOrders.ts:720`), stock `performedByUserId` (`repairOrders.ts:300`), invoice `cancelledByUserId` (`schema.ts:1579`). | Timestamp only. |
| Assignments | RO technician stored as `technicianName` text, chosen from personnel (`RepairOrderDialog.tsx:155-296`). `technicianUserId` (`schema.ts:1877`) and `assignedTechnicianUserId` (`:1963`) are never written (grep). Appointments and shifts use `personnelPublicId` (`:1949`, `:436`). | Already personnel-based. Decision 4 holds. |
| Notifications | `user_events` toasts (`userEvents.ts:5-7`). `NotificationCenter` uses `authClient` for invitations (`NotificationCenter.tsx:15`). | Retire. `reminders` already covers business alerts. |
| Profiles, avatars, preferences | `profiles` table: theme, language, radius, pins, avatar (`schema.ts:71-85`). Avatar cleanup (`external-effects-registry.md`). | One local preferences row. No avatar. |
| User receipts | `user_mutation_receipts` (`schema.ts:2259`, `sync.ts:154-371`). | Merge into `mutation_receipts`. |

**Options for "who did this" in History (not a decision)**

| Option | Effect | Cost |
| --- | --- | --- |
| A. No actor | New rows store null and show "—". Imported rows keep their historical `actorName`. | Smallest change. Loses the difference between desktop and agent writes. |
| B. Source label | `actorName` = "Desktop", "MCP: <client name>" or "Browser view". Same mechanism as the B.R.O. suffix. | Small change in `logEntityActivity`. Makes future MCP writes auditable. |
| C. Operator picker | An optional "current operator" chosen from personnel, used only as a label with no access control. | UI work. Could suggest an accountability the app cannot enforce. |
| D. Per-file display name | A free-text "recorded by" name set in preferences. | Trivial. Adds little in single-user use. |

## 3. Roles

| Regime | Where | What deletion touches |
| --- | --- | --- |
| Better Auth AC | Statements and the 4 roles in `lib/access.ts:17-56`, registered at `auth.ts:243-248`. Mirrored client-side in `src/lib/auth-client.ts:7-45`. | Goes with Better Auth. |
| Generic write gate | `requireWriteSession` checks `EDITOR_ROLES` (`session.ts:162-169`). Applied to every `MUTATION_NAMES` entry (`index.ts:513-514`). Fail-closed classifier at `registry.ts:111-182`. | Replace with "file unlocked". **Keep the classifier**: it splits reads from writes, which is exactly the boundary for a read-only MCP grant (decision 6). |
| Manager gates | `MANAGE_ROLES`: `activity.ts:14`, `settings.ts:94,203,307,413`, `mydata.ts:195,510`, `purchaseOrders.ts:690`, `billing.ts:316`. | Delete the checks. The PO approval step needs a product decision. |
| Owner-only | `userOrg.ts:371,439,493,514,556,579`: metadata, export, import, wipe, delete. | Delete. Local lock and unlock is the boundary. |
| Agent | `bro/agent.ts:40,465`, `bro/tools.ts:305`. | Retired with B.R.O. |
| Client | `useOrgRole` (`src/hooks/useOrgRole.ts`) in 23 non-test files. About 372 `canEdit`/`canManage`/`isOwner`/`isViewer` references in `src`. | Hard-code to true, then delete gradually. |
| Tests | `worker/scripts/roles-e2e-test.ts`, `admin-gating-test.ts`. | Retire. |

## 4. Size of retired code (`wc -l`)

| Area | LOC |
| --- | --- |
| Worker AI (`bro/` + `routes/bro.ts`) | 2,266 |
| Worker billing (`billing`, `polar`, `credits`, `entitlements`, `billing-hooks`, validation) | 1,405 |
| Worker admin + enterprise | 987 |
| Worker auth/org/user (`auth*`, `userOrg`, `profiles`, `userEvents`, `access`, `turnstile`)¹ | 1,446 |
| Worker external + myDATA (`external`, `mydata` route and lib, `address`) | 1,555 |
| Worker email + schedules | 1,155 |
| Worker public links (`share`, `booking`) | 1,482 |
| Worker realtime (`realtime`, `SyncHub`, `sync-cursor`) | 539 |
| Worker hosted ops (`neon-usage-monitor`, `database-capacity`, `runtime-observability`, outbox, `r2-cleanup`, `feedback`) | 1,422 |
| **Worker subtotal (of 42,128 in `worker/src`)** | **≈12,257 (29%)** |
| Client AI (`components/bro`, `BroChat`, `BroContext`, `bro-client`) | 2,210 |
| Client billing (`components/billing`, `Billing`, `Pricing`, `billing-*`, `plans`) | 1,364 |
| Client auth/org/user (`Login`, `Signup`, MFA/passkey/session cards, org switcher/create, `NotificationCenter`, `auth-client`, `AuthContext`, `useOrgRole`)² | 9,103 |
| Client public links (`SharePage`, `BookingPage`, `ManageBookingPage`, `share-storage`) | 928 |
| Client realtime (`LiveSyncProvider`, `realtime-sync`) | 705 |
| **Client subtotal** | **≈14,310** |
| `console/` / `site/` / `email-previews/` / `e2e/` / site and seed tools | 1,439 / 12,506 / 1,136 / 591 / 1,540 |
| Retired worker tests (`bro-*`, `billing-*`, `admin`/`roles`, `booking`, `share`, `mydata`, `external`, `invoice-email`, `schedules`, deploy scripts) | 3,593 |
| **Total** | **≈47,400** |

¹ Includes `userOrg`'s data-management endpoints, which are adapted rather than deleted.
² `AuthContext.tsx` (1,122 lines) gets replaced by a much smaller lock context, so the net removal is a little lower.

## 5. Findings that affect accepted decisions

- **Decision 3 (hosted export and offline importer)** needs a new exporter. `GET /api/organization/export-data` exports only `BACKUP_TABLES` (`userOrg.ts:495-502`). That list is derived from a hard-coded 50-table `ORG_SCOPED_TABLES` (`orgContext.ts:182-233`), which leaves out 17 business tables that will be retained:
  - `locations`, which is a mandatory foreign key, so imported rows would point to missing locations
  - `invoice_sequences`, so document numbering would restart
  - `quotes`, `quote_items`, `price_lists`, `price_list_items`, `work_shifts`, `leads`, `lead_activities`, `inventory_serials`, `inventory_lots`, `recurring_expenses`, `client_registry_entries`, `saved_reports`, `mydata_transmissions`, and others

  The export also skips:
  - `activity_log` (`orgContext.ts:263-272`)
  - issuer details: it returns only `organizationName`, not `organization.metadata`
  - all R2 attachments

  Invoices do snapshot the issuer (`schema.ts:1610`, `invoices.ts:118-125`), so the historical issuer details survive for each issued document.
- **Decision 4** fits the current model: assignments already reference personnel (section 2).
- **Decision 6** can reuse `registry.ts` read classification (`READ_NAME` at `:169`, `READ_EXCEPTIONS` at `:119`) to build the read-only grant.
