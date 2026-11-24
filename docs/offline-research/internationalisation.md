# Greek and EUR assumptions to remove for an international v1

Research note, 2026-11-24. This is a read-only sweep of `worker/src`, `src/` and `data/` at `7339c505` plus the working tree. Citations are `path:line`. Modules the offline plan already retires (myDATA, the GEMI lookup, B.R.O., the booking page, schedules, share, billing) appear only where their Greek parts reach retained code. Sizes: S is under a day, M is a few days, L is a week or more.

## Summary

1. Tax identity is mostly neutral already. The columns are `taxId` and `taxOffice`, the server accepts any short string, and no ΑΦΜ checksum exists. The Greek parts are the labels (ΑΦΜ, ΔΟΥ, ΓΕΜΗ), the issuer's GEMI and profession fields, and an issuer `country: "GR"` that is hard-coded into every document.
2. Tax maths uses one numeric VAT rate per line. Greek rate lists sit in two dialogs and 24% is the default in eight places. Sales treat a catalog price as tax-inclusive, while quotes and repair orders treat the same price as tax-exclusive.
3. Documents are the biggest Greek block. They have eight Greek kinds with myDATA series and type codes, labels and amount-in-words in Greek and English only, a customer-type rule that picks invoice or receipt, and AADE and IRIS wording on the PDF.
4. Currency is already a business setting and a per-document column. What remains is 18 hard-coded `€`, about 20 literal `"EUR"` fallbacks, and accountant totals that add up different currencies. There is no exchange-rate support.
5. Locale is a choice between Greek and English. The UI defaults to Greek, 59 lines hard-code `el-GR`/`en-US`/`en-GB`, `Europe/Athens` is fixed in three retained places, and phones and addresses default to Greece. A credible v1 needs a business country with a data-only preset, a business time zone and formats taken from the OS locale.

## 1. Tax identity and issuer details (M)

- Customers and suppliers store neutral `taxId` and `taxOffice` columns (`worker/src/db/schema.ts:329-330`, `:1153-1154`). The server checks only their length (`worker/src/validation/customers.ts:21-22`, `worker/src/validation/inventory.ts:44-45`).
- The client lists 20 country regexes but falls back to accepting any 6–30 alphanumerics (`src/lib/validation.ts:14-21`, `:82-95`), so a well-formed string is never rejected. No ΑΦΜ mod-11 checksum exists anywhere. Only the retiring GEMI proxy checks `^\d{9}$` (`worker/src/routes/external.ts:50`).
- The labels stay Greek in English: `"Tax ID (ΑΦΜ)"` and `"Tax Office (Δ.Ο.Υ.)"` translate to themselves (`src/lib/i18n.ts:1150-1151`; used at `src/components/customers/CustomerDialog.tsx:312,324` and `src/components/suppliers/SupplierDialog.tsx:481,493`). There is no ΔΟΥ list; the tax office is a free-text field.
- Issuer details live in organization metadata, with Greek fields `gemiNumber`, `gemiOffice`, `taxOffice`, `businessProfession` and `registrySource: "gemi"` (`worker/src/lib/orgContext.ts:15-33,54-75`; `worker/src/routes/userOrg.ts:379-401`; `src/lib/validation.ts:1442-1494`; `src/pages/settings/OrganizationSettings.tsx:568-577,719-743`). The issuer has no country field.
- Every document snapshot hard-codes `country: "GR"` and copies the ΔΟΥ, ΓΕΜΗ and profession fields (`worker/src/routes/invoices.ts:118-132`). The PDF prints them (`src/components/invoicing/VercelLightInvoicePdf.tsx:322-324`).
- **International shape:** the optional business profile gains `country` (ISO alpha-2). The issuer keeps `taxId`. GEMI, ΔΟΥ and profession become a list of `{label, value}` registration lines; the Greek preset pre-labels them ΓΕΜΗ, ΔΟΥ and Επάγγελμα, and other presets use lines such as Company No., HRB or SIRET. Customers and suppliers keep `taxId`, and `taxOffice` shows only when the preset asks for it. Field labels come from the preset (VAT ID, ΑΦΜ, EIN). Snapshot the issuer's real country.

## 2. VAT rates, pricing basis and rounding (L)

- Rate presets are Greek. One dialog offers the mainland and island list `[0,4,6,9,13,17,24]` (`src/components/purchase-orders/PurchaseOrderDialog.tsx:74-76`). Another offers `GREEK_VAT_RATES`, which adds 3% (`src/components/catalog/CatalogItemDialog.tsx:105-107`).
- 24% is the default in eight places: `PurchaseOrderDialog.tsx:257,403,857`, `src/components/vehicles/RepairOrderDialog.tsx:118`, `worker/src/routes/catalog.ts:196` and `worker/src/routes/purchaseOrders.ts:128,259,1565`.
- Each line carries one bare numeric `vatRate`. It has no tax name, category, exemption reason or second tax (`worker/src/routes/invoices.ts:102-106`). The accountant summary keys VAT by the bare rate (`worker/src/routes/accountant.ts:153-165`). The only exemption mapping is myDATA's (`worker/src/lib/mydata.ts:61-73`), which retires.
- The pricing basis is inconsistent:
  - A customer sale stores `qty × unitPrice − discount` as the gross line total (`worker/src/routes/customerSales.ts:131-135`), and its invoice backs the VAT out of that total (`invoices.ts:199-209,826`).
  - Quotes and repair orders add VAT on top of the same catalog price (`worker/src/routes/quotes.ts:156-160`; `worker/src/routes/repairOrders.ts:50-53`; `invoices.ts:231-241,305`).
  - So an item listed at 10.00 costs 10.00 on a sale and 12.40 on a quote.
- Vehicle-sale and rental invoices force `vatRate: 0` (`invoices.ts:960,1031`).
- Rounding: invoices round each line to 2 places, then sum the lines (`invoices.ts:108,183-197`). Quotes round each line's VAT but leave the net unrounded (`quotes.ts:159-163`).
- **International shape:**
  - Add a `tax_rates` table per business file. Each row holds a code, a label, a rate, a kind (standard, reduced, zero, exempt or reverse-charge) and an optional printed note. The country preset seeds the table and the user can edit it.
  - Each line snapshots `{code, label, rate}`.
  - One business-level "prices include tax" flag is applied the same way in sales, quotes, repair orders and invoices.
  - Keep per-line rounding and document it.
  - Compound taxes (US state plus county, Canada GST plus PST, India CGST plus SGST) are out of scope for v1.

## 3. AADE/NACE category classifier and template data (M)

- Server and client both mark an item as a service when the first two digits of its category code fall in a NACE service division (`worker/src/lib/naceSectors.ts:31-34,60-65`; `src/shared/aade-category.ts:17-51`). The server then overrides the user's choice (`worker/src/routes/catalog.ts:45-51`). Manual templates must carry a category code (`worker/src/validation/catalog.ts:16-21`), and the template column is `notNull` (`worker/src/db/schema.ts:257`).
- The two copies disagree for an empty or non-numeric code. The server returns `"product"` and so overrides even an explicit "service" (`naceSectors.ts:60-62` with `catalog.ts:49-50`). The client returns `null` and lets the user's choice win (`src/shared/aade-category.ts:40-46`).
- Sector labels exist only in Greek, with Greek section letters (`worker/src/lib/naceSectors.ts:3-25`; `src/lib/naceSectors.ts:6-106`). They serve as filter options at `src/pages/ProductsServices.tsx:162`.
- Data files:
  - `data/nace_templates_preview.csv` holds 650 Greek-named templates with the unit `τεμ.`; `worker/scripts/seed-templates.ts:13,33` loads it.
  - `data/NACE_ANATH_2.1_GR.xlsx` and `data/NACE_rev2_1.xlsx` are byte-identical (both MD5 `e198e9b8…`), and no code reads either.
- **International shape:**
  - The item type is the user's choice.
  - The category code becomes an optional free-text "classification" field. NACE is EU-wide, so it can stay as an optional hint for EU presets.
  - The Greek template set becomes the Greek preset's starter catalog. Other languages get templates only once translated ones exist.
  - Delete the duplicate xlsx.

## 4. Document kinds, numbering, templates and accountant export (L)

- Kinds:
  - The eight kinds are `sales_invoice`, `retail_receipt`, `service_invoice`, `vehicle_sales_invoice`, `rental_invoice`, `apy`, `credit_note` and `delivery_note` (`invoices.ts:52-56`).
  - Each maps to a Greek series (`TIM`, `TPY`, `ALP`, `APY`, `PT` or `DA`) and a myDATA type code (`invoices.ts:64-84`).
  - Delivery purposes map to myDATA codes (`invoices.ts:86-92`), and credit notes to 5.1 or 11.4 (`invoices.ts:94-100`).
- The customer record decides between invoice and receipt. A customer with a company name gets an invoice; anyone else gets a retail receipt or an ΑΠΥ (`invoices.ts:649-668`).
- Numbering is `SERIES-00042`, counted per org and series, with no yearly reset or user-defined prefix (`invoices.ts:560-577`).
- Document labels and titles exist in Greek and English only, written twice: once on the server (`invoices.ts:153-166`) and once on the client (`src/pages/services/InvoicingService.tsx:146-200`). Each document stores a snapshot of its labels, which already suits localisation. Documents default to Greek (`invoices.ts:583`; `src/components/invoicing/InvoiceDraftDialog.tsx:70`).
- The amount in words is a hand-written Greek and English speller up to 999,999. It names only EUR and USD in words (`src/lib/invoice-format.ts:55-215`).
- PDF:
  - Greek-specific content: the myDATA QR and MARK block, the ΑΚΥΡΩΜΕΝΟ stamp, IRIS wording and Greek transport labels (`src/components/invoicing/VercelLightInvoicePdf.tsx:398-418,553-583,640-654`; `src/components/invoicing/InvoicePreview.tsx:140,296-315`).
  - No legal notice text exists yet. The "not a tax document" notice is a decided addition.
- Accountant export:
  - The CSV has `myDATA type`, `MARK` and `VAT ID (ΑΦΜ)` columns (`worker/src/routes/accountant.ts:246,265`; `src/components/invoicing/AccountantExportDialog.tsx:35,51`).
  - The CSV uses commas, dot decimals and a UTF-8 BOM (`src/lib/csv-export.ts:12-33`). Excel set to a comma-decimal locale (Greek, German, French) puts each whole row in one column unless the file is imported.
- Server-built email bodies are inline Greek and English strings (`worker/src/routes/serviceAppointments.ts:259-286`; `worker/src/routes/receivables.ts:158-168`). In the desktop plan they become drafts.
- **International shape:**
  - Five generic kinds: invoice, receipt, credit note, delivery note and quote/pro-forma. Vehicle, rental and service become source metadata instead of kinds.
  - Each kind gets a user-editable series prefix and an optional yearly reset. The Greek preset only renames the titles.
  - The user picks invoice or receipt; customer type sets the default.
  - Drop the myDATA and MARK blocks and columns.
  - Amount in words appears only when the preset asks for it.
  - The CSV keeps one column set with ISO dates, plus an optional export with semicolons and comma decimals.

## 5. Currency (M)

- The default is `DEFAULT_CURRENCY_CODE = "EUR"` (`src/shared/currency.ts:3`; `worker/src/lib/normalize.ts:25`). The business currency is already a real setting (`worker/src/db/schema.ts:202`; `worker/src/routes/settings.ts:73,82,210`; `src/hooks/use-organization-currency.ts:29-56`), and documents copy it (`invoices.ts:493-498`).
- 18 retained sites hard-code `€`, for example `src/components/dashboard/NeedsAttentionCard.tsx:38`, `src/components/register-closure/RegisterClosuresTable.tsx:71`, `src/components/reports/CustomerSalesReport.tsx:390-631`, `src/pages/services/ReportsService.tsx:89,420,443`, `worker/src/routes/reminders.ts:95,114,150` and `worker/src/routes/receivables.ts:160`.
- Literal `"EUR"` goes to formatters at `src/pages/Dashboard.tsx:537,548`, `src/pages/services/InvoicingService.tsx:993`, `src/components/inventory/InventoryItemsTable.tsx:112`, `src/components/vehicles/vehicle-ui.ts:109`, `src/components/appointments/PotentialSalesManager.tsx:26-28`, `worker/src/routes/recurringExpenses.ts:174` and `worker/src/routes/purchaseOrders.ts:1411`. Dialogs start with `"EUR"` at `PurchaseOrderDialog.tsx:137`, `SupplierDialog.tsx:132` and `src/components/bookings/BookingDialog.tsx:76`.
- Suppliers, purchase orders and bookings carry their own `currency`, but the accountant totals and the VAT summary add every row together regardless of currency (`accountant.ts:153-172,199-201`). No exchange-rate column exists.
- `formatMoney` follows each currency's ISO minor units (`src/shared/currency.ts:130-156`). Round 3 decision 6 stores money to 2 places, so 3-decimal currencies (KWD, BHD, OMR, TND) cannot be held exactly.
- The EPC payment QR correctly requires EUR (`src/lib/payment-qr.ts:61-72,106`).
- **International shape:** one currency per business file, set at setup from the country preset. Every display goes through `formatMoney` with the business currency. A per-document currency stays only where it already exists, and reports group by currency instead of adding currencies together.

## 6. UI language, formats and time zone (L)

- Languages: `type Language = "el" | "en"` (`src/lib/i18n.ts:4`) in one 10,418-line module that uses English keys as source text (`:7`, `:3740`, `:10340-10350`). With no stored choice the UI starts in Greek (`:10363-10379`, `:10414`). A second, Greek-only message map sits in `src/lib/validation.ts:1097-1173`.
- Greek text in code outside i18n is mostly document labels, units, sector labels and emails. Lines with Greek characters per file: `InvoicingService.tsx` 60, `invoices.ts` 46, `invoice-format.ts` 43, each `naceSectors.ts` 21, `unit-options.ts` 15, `VercelLightInvoicePdf.tsx` 15.
- Formats:
  - 59 lines hard-code `el-GR`, `en-US` or `en-GB`, mostly mapping the UI language to a formatting locale. Examples: `src/lib/invoice-format.ts:3-5` (English documents print US month-first dates), `src/shared/currency.ts:126-128`, `src/components/ui/date-picker-field.tsx:121` and `src/components/ui/date-range-picker.tsx:52`.
  - Some sites always format in Greek: `src/components/inventory/TrackingDialog.tsx:34`, `src/components/vehicles/ClientRegistryTab.tsx:89` and `src/components/bookings/BookingsTable.tsx:329`.
  - Country names load in English and Greek only (`src/shared/country.ts:1-8`; `worker/src/lib/geo.ts:21`).
  - Weeks always start on Monday (`src/pages/services/CalendarService.tsx:2653`; `src/components/appointments/AppointmentSchedule.tsx:146`).
- Time zone:
  - `Europe/Athens` is fixed for dashboard periods (`worker/src/routes/pageData.ts:33,80-88`) and personnel metrics (`src/lib/storage.ts:2271-2273`), and is the appointment fallback (`worker/src/routes/serviceAppointments.ts:150-166`).
  - The only configurable zone is a booking-page setting with four choices (`src/components/settings/BookingSettingsCard.tsx:895-905`).
  - `worker/src/lib/zonedDateTime.ts` already works with any zone.
  - 19 server lines take "today" as a UTC date (e.g. `invoices.ts:110`, `repairOrders.ts:41`, `worker/src/routes/vehicles.ts:29`), so a document issued between 00:00 and 03:00 Athens time gets the previous day's date.
  - Report buckets use the database session's zone (`worker/src/routes/reports.ts:230-238`).
  - No holiday calendar exists.
- **International shape:**
  - The v1 UI ships in Greek and English, with one file per language so more can be added as data.
  - The formatting locale is independent of the UI language: the OS locale by default (Electron `app.getLocale()`), with an override in settings. One helper replaces the 59 hard-coded sites.
  - Country names come from `Intl.DisplayNames`.
  - One business time zone, defaulting to the OS zone, drives every "today", period and schedule.
  - The week start follows the locale.

## 7. Address and phone (S)

- Greece is the default country for phones (`src/shared/phone.ts:12`, `worker/src/lib/geo.ts:23`) and addresses (`src/shared/address.ts:8`). The same default appears in:
  - dialogs: `src/components/customers/CustomerDialog.tsx:73,134,388`, `src/components/suppliers/SupplierDialog.tsx:123,180,205`, `src/components/bills/CoreSupplierDialog.tsx:211` and `src/components/personnel/PersonnelDialog.tsx:337,549`;
  - client mappers: `src/lib/storage.ts:21,854,898,2565-2692`;
  - the server: `worker/src/routes/pageData.ts:95,124` and `worker/src/routes/crm.ts:481`.
- Postcodes are free text of up to 20 characters (`src/lib/validation.ts:513-517`). Addresses print in "street number" order (`invoices.ts:119`).
- **International shape:** every default reads the business country, falling back to the OS region. Postcodes stay free text. The street-number order can stay; a per-preset address format can come later.

## 8. Sector modules (S)

- **Digital client registry (ψηφιακό πελατολόγιο):**
  - Today: an entry is created automatically when a repair order or rental is created (`worker/src/routes/clientRegistry.ts:1-8,123`; `repairOrders.ts:418`; `worker/src/routes/rentalAgreements.ts:168`), and AADE submission retires. Plates are free text up to 15 or 20 characters (`src/lib/validation.ts:1766-1771`; `worker/src/validation/clientRegistry.ts:18`); VINs follow ISO 3779 (`validation.ts:1753`).
  - International shape: a generic vehicle check-in log. Automatic entries are on by default only in the Greek preset.
- **Accommodation:**
  - Today: bookings carry `environmentTax` (the Greek climate-resilience fee), `guestTaxId` and `mydata*` flags (`schema.ts:744,753,762-763`; `BookingDialog.tsx:77,421`). The `accommodation_config` table, with `vatNumber` and `doy`, is dead code (`schema.ts:804-819`).
  - International shape: a generic per-stay "tourist / city tax" amount. Drop the dead table.
- **Register closures** are already generic: cash and card takings plus opening and closing cash, per location per day (`schema.ts:607-640`). Only the Greek UI text calls it "Ταμειακή Μηχανή" (`i18n.ts:7743`). Nothing depends on a Greek fiscal cash register (ΦΗΜ).
- **Personnel hours** are "ΕΡΓΑΝΗ-ready" only in comments (`schema.ts:425`; `worker/src/routes/shifts.ts:1`).

## 9. Other

- **Staff job titles (S).** The ESCO v1.2.1 list has 3,043 occupations with English and Greek labels only, and adds 1.1 MB to the bundle (`src/lib/official-job-titles.ts:1-23`). Personnel records require a title and store both labels as NOT NULL (`schema.ts:518-523`). International shape: make the title optional, key it on the ESCO URI and ISCO code, and add languages from the ESCO download if wanted.
- **Units (S).** Inventory and catalog default to the Greek `τεμ.` (`catalog.ts:107,140,197,294,385`; `worker/src/routes/inventory.ts:1030,1334`; `customerSales.ts:152`), while invoices default to `pcs` (`invoices.ts:205,237`). Unit aliases exist in Greek and English (`src/lib/unit-options.ts:9-27`). International shape: store unit codes (`pcs`, `kg`, `h`) and translate them for display.
- **Bank details (S).** Validation accepts IBANs only (`worker/src/routes/settings.ts:57-58`), and the card says "IRIS/SEPA" (`src/components/settings/PaymentSettingsCard.tsx:24,60,79`). International shape: accept an IBAN or free-form account details. Print the EPC QR only for EUR with an IBAN, and label it "SEPA".
- **Name validation (S).** Supplier names must match `[α-ωΑ-Ωa-zA-Z0-9…]` (`src/lib/validation.ts:195,1032`), which rejects accented Greek (ά, έ) and every accented Latin letter (é, ü, ñ). International shape: use `\p{L}` or drop the rule.
- **Document fonts (S; L with right-to-left).** PDFs embed Noto Sans, which covers Latin, Greek and Cyrillic (`VercelLightInvoicePdf.tsx:26-28`). Nothing handles right-to-left text, so Chinese, Japanese, Arabic or Hebrew names print as empty boxes. International shape: state which scripts v1 supports, and add Noto fonts for each language added later.

## Bugs found during the sweep

- One catalog price is treated as gross in sales but net in quotes and repair orders (§2).
- Vehicle-sale and rental invoices always print 0% VAT (`invoices.ts:960,1031`).
- The server's item-type rule turns a "service" with a non-numeric category code into a "product", while the client keeps "service" (§3).
- Accountant totals add different currencies together (`accountant.ts:170-172,199-201`).
- English documents print dates month-first (`src/lib/invoice-format.ts:3-5`).
- Issue dates use the UTC date (`invoices.ts:110`).
- Supplier names with accents are rejected (`src/lib/validation.ts:195`).
- The English UI shows "Tax ID (ΑΦΜ)" (`src/lib/i18n.ts:1150`).
- `data/` holds two identical NACE spreadsheets that no code reads.

## Decisions for the owner

1. **Currency.**
   - Options: (a) one currency per business file, set at setup; (b) a base currency plus a per-document currency, with a manual exchange rate stored on the document and reports in the base currency; (c) full multi-currency ledgers.
   - Recommendation: (a) for v1, with reports grouping any existing per-document currency instead of adding currencies together. Consider (b) after v1 if importers ask for it.
2. **Tax model.**
   - Options: (a) keep a numeric rate per line with an editable rate list; (b) named tax codes per file (label, rate, kind, printed note), one per line; (c) compound taxes per line.
   - Recommendation: (b). It covers EU VAT, UK VAT, single-rate GST and wording for exempt and reverse-charge sales. State plainly that US sales tax, Canada PST and India GST are not supported.
3. **Tax-inclusive prices.**
   - Options: (a) one business-level flag set by the preset; (b) a flag per price list; (c) a flag per document.
   - Recommendation: (a). Make sales, quotes and repair orders obey it, since today they disagree. Keep per-line rounding and document it.
4. **Country presets in v1.**
   - Options: (a) Greece plus "Other", where the user types the rates; (b) Greece, the EU-27 and the UK, shipped as data (currency, VAT rates, tax ID label and format, locale hint); (c) a broad global list.
   - Recommendation: (b), as one reviewed JSON file that gives a source date for each country, with no per-country code paths and "Other" for everyone else. Rates change, and users edit their own copy after setup.
5. **Languages, formats and time zone.**
   - Options: (a) Greek and English, with formats tied to the UI language (today); (b) Greek and English UI, with formats and time zone taken from the OS and overridable in settings; (c) more UI languages in v1.
   - Recommendation: (b). Split translations into one file per language so contributors can add languages after v1. A document can use any UI language that ships.
6. **Tax ID validation.**
   - Options: (a) free text (the server today); (b) a per-country format and checksum check that only warns; (c) a check that blocks invalid IDs.
   - Recommendation: (b) for preset countries (ΑΦΜ mod-11, EU VAT formats) and (a) everywhere else. Never block: an offline app cannot confirm a number against VIES (the EU's online VAT-number check).
7. **Document kinds and numbering.**
   - Options: (a) keep the eight Greek kinds under new names; (b) five generic kinds with user-set series prefixes and an optional yearly reset, where the Greek preset only renames the titles.
   - Recommendation: (b). Vehicle, rental and service become line or source metadata. Customer type sets the default between invoice and receipt, and the user can change it.
8. **Greek-only modules.**
   - Options: (a) hide them behind the Greek preset; (b) generalise them; (c) remove them.
   - Recommendation: (b) for the client registry (a vehicle check-in log), the environment fee (a tourist tax), ESCO titles (optional) and NACE codes (an optional classification). Greek wording comes only from the preset, so nothing Greek-only stays hard-wired.
