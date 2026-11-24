# Greek sales documents in an offline, never-connected ERP

> Fact-checked 2026-11-24: re-read Α.1128/2025, Α.1044/2026, Α.1197/2026, Α.1138/2020 (codified to 2024), Α.1122/2024, Α.1094/2026, Α.1198/2026, Α.1057/2025, ν.4308/2014 (original text) and the EC ViDA page; all dates and channel rules checked held. Corrected in the Summary only: item 1 overstated Α.1138 as a validity rule (it is a transmission duty); item 2's "large businesses" is now the actual >€1M 2023 revenue test; item 4 now notes the special-form/ΦΗΜ-exempt exceptions that §7 already lists; item 5 now carries art. 8 §2's "if the recipient accepts it" condition for invoices.

Research note, 2026-11-24. This is not legal advice. Every rule below was read from the primary source cited next to it, unless the text says otherwise. A Greek accountant or tax lawyer should review the labelling and export paths before release.

## Summary

1. In Greece every sales document must be transmitted to myDATA through an AADE channel that needs a connection: myDATA ERP API, a certified provider (ΠΠΗΤ/ΥΠΑΗΕΣ), AADE's free `timologio`, a fiscal device (ΦΗΜ), or the special web form ([Α.1138/2020 art. 4 §6](https://aade.gr/sites/default/files/2024-07/a.1138_2020_kwdikopoiimenime_a.1048_a1049_2024.pdf)). Α.1138 sets a transmission duty and deadlines; it does not itself say an untransmitted document is void.
2. B2B, B2G and non-EU B2B invoices must now be e-invoices issued through a provider or `timologio` only. Businesses with gross revenue above €1M in tax year 2023 have been in scope since 2.3.2026. Everyone else has been in scope since 2.11.2026, with parallel use of the old channels allowed until 31.1.2027 ([Α.1128/2025](https://www.aade.gr/sites/default/files/2025-09/a1128_2025.pdf), [Α.1044/2026](https://www.aade.gr/sites/default/files/2026-02/a1044_2026.pdf), [Α.1197/2026](https://www.aade.gr/sites/default/files/2026-10/a1197_2026.pdf)).
3. Retail receipts need a ΦΗΜ or a provider unless the business is exempt. Card payments must be paired with the POS terminal. Delivery notes and the vehicle-sector digital client registry must be transmitted in real time, before the goods move or the service starts.
4. So the offline app cannot by itself issue valid Greek invoices, retail receipts (ΑΛΠ/ΑΠΥ), credit notes or delivery notes. The narrow exceptions (mechanographic issuance plus special-form transmission by eligible businesses, ΦΗΜ-exempt retail) still need the user online by the next day (§7, §9). It can produce non-fiscal documents, record fiscal documents issued elsewhere (number and MARK), and export data for the accountant.
5. Greek law treats any document handed to a customer that carries the data of a retail receipt as a retail receipt, and any document with all the invoice data as an invoice if the recipient accepts it. Non-fiscal output therefore has to be visibly non-fiscal, not merely named differently ([ν.4308/2014 art. 8 §2, art. 12 §5](https://www.aade.gr/sites/default/files/2022-02/n4308_2014.pdf)).

## 1. What the hosted app does today (code)

- It sends documents to AADE over the myDATA **ERP channel**: `SendInvoices`/`CancelInvoice` against `mydatapi.aade.gr`. A mock mode exists for tests only (`worker/src/lib/mydata.ts:1-14`, `:285-365`). The XML uses the `invoice/v1.0` namespace (`worker/src/lib/mydata.ts:202`), while AADE's current ERP API spec is v2.0.2, dated 2026-09 ([AADE PDF](https://www.aade.gr/sites/default/files/2026-09/myDATA%20API%20Documentation%20v2.0.2_official_erp_1.pdf), listed but not read).
- Transmission is a separate, explicit user action per document. It runs only when `MYDATA_ENABLED` is set and the business has entered credentials (`worker/src/routes/mydata.ts:2-4`). Production sets `MYDATA_ENABLED: "true"` (`worker/wrangler.jsonc:57`). A document that has a MARK can only be cancelled at AADE, never deleted (`worker/src/routes/mydata.ts:7-8`).
- Document kinds, their series and their myDATA type codes: sales invoice `TIM` 1.1, service invoice `TPY` 2.1, retail receipt `ALP` 11.1, ΑΠΥ `APY` 11.2, credit note `PT` 5.1/11.4, delivery note `DA` 9.3 (`worker/src/routes/invoices.ts:64-100`). The invoice row stores `mydataDocType/Status/Mark/Uid/QrUrl` and delivery transport data (`worker/src/db/schema.ts:1584-1597`).
- A digital client registry (DCL) sender exists, but its endpoint is marked "VERIFY" and no route calls it (`worker/src/lib/mydata.ts:371-376`, `docs/external-effects-registry.md:38`).
- The accountant export is a generic CSV package: sales, expenses, VAT summary and hours. Today it can also be emailed (`worker/src/routes/accountant.ts:1`, `:243-302`).
- Side finding for the hosted product. ERP-channel documents must be transmitted in real time and must carry the QR code returned by `SendInvoices` (Α.1138 art. 5 §1α, §2, §6). Issuing a document first and submitting it later does not meet that rule. After 31.1.2027 no business may issue B2B invoices over the ERP channel ([Α.1197/2026](https://www.aade.gr/sites/default/files/2026-10/a1197_2026.pdf)).

## 2. myDATA obligations

Sources: [Α.1138/2020 (ΦΕΚ Β' 2470/22.6.2020), AADE codification up to Α.1048–1049/2024](https://aade.gr/sites/default/files/2024-07/a.1138_2020_kwdikopoiimenime_a.1048_a1049_2024.pdf). Later amendments to Α.1138 were not checked against a newer codification.

- **Who must transmit.** Every entity under ν.4308/2014 transmits data for the invoices, retail documents and delivery documents it issues. It also transmits restaurant and e-shop order slips and POS receipts (art. 2 §1, §3α–δ).
- **Who presses send.** The entity itself or an **authorised accountant**, the recipient (self-billing or omissions), the provider, or a third party under delegated invoicing (art. 4 §7). Some businesses must route expense classifications through a licensed accountant (art. 6 §3).
- **Channels** (art. 4 §6):
  - (α) a certified provider. A business that uses one may not send invoice data for those documents through any other channel.
  - (β) its own ERP connected through the API.
  - (γ) the **special web form**, only for single-entry books under the revenue limit, or for businesses with at most 50 sales invoices in the previous year.
  - (δ) a ΦΗΜ, for retail.
  - (ε) `timologio`, for wholesale, and for retail only where the business has no ΦΗΜ obligation.
- **Deadlines** (art. 5):
  - Provider, `timologio` and ERP channels: real time. ERP has been real time since 1.1.2024, for both wholesale and non-ΦΗΜ retail (§1α, §2).
  - Special form: by the next day after issue (§1γ).
  - ΦΗΜ: sent automatically to AADE, between 1 minute and 24 hours (§2).
  - A document counts as transmitted when AADE assigns its ΜΑΡΚ (§5).
- **QR code.** Documents issued by an ERP or `timologio` must carry a QR code linking to the myDATA view. AADE returns that link from `SendInvoices` (art. 5 §6). The text does **not** extend the QR requirement to documents issued mechanographically and sent through the special form. That is an inference from the text, not something the source states.
- **Late or manual entry.**
  - Manual later entry is allowed only through the special form, by the next day, and only for eligible businesses. The AADE page restates the limits as ≤50 sales invoices, or single-entry books with prior-year revenue ≤€50,000. It confirms the form only *transmits*; it does not issue ([AADE special form](https://www.aade.gr/mydata/eidiki-forma-katahorisis-diabibasi-parastatikon)).
  - "Απώλεια Διασύνδεσης" (loss of connection) covers only a provable outage. The data goes the moment the link is restored and at the latest one day after the normal deadline (art. 5 §6). It is not a basis for a product designed to have no connection.
  - If the issuer does not transmit, the recipient reports the omission (art. 4 §4στ, art. 5 §3).
- **`timologio`.** AADE's free web app for issuing documents digitally, with transmission to myDATA at the same moment. It is at v2.0.1 ([aade.gr/timologio](https://aade.gr/timologio)). The mobile `myDATAapp` comes under the same `timologio` registration ([AADE hub](https://aade.gr/node/15728)). Businesses using it for e-invoicing file a "Δήλωση Έναρξης Ηλεκτρονικής Έκδοσης Στοιχείων" (declaration of start of electronic issuance) within 10 days of starting, and may meet the e-invoicing obligation through `timologio` alone ([Α.1129/2025 (ΦΕΚ Β' 4938) art. 3 §2, art. 4 §1](https://www.aade.gr/sites/default/files/2025-09/a1129ada.pdf)). Like every channel above, it needs a connection.

## 3. Retail receipts (ΑΛΠ/ΑΠΥ), ΦΗΜ and POS interconnection

- **Base rule.** Retail documents are issued with a ΦΗΜ (§8). A certified provider may replace the ΦΗΜ (§10). Exempt categories may issue "χειρόγραφα ή με άλλο τεχνικό μέσο" (by hand or other technical means) (§11). The original text also allows occasional retail sales without a ΦΗΜ (§12) and handwritten receipts during a power cut or ΦΗΜ fault (§13). Source: [ν.4308/2014 art. 12, ΦΕΚ Α' 251/2014 original text](https://www.aade.gr/sites/default/files/2022-02/n4308_2014.pdf). §10 and §11 were later amended by ν.5135/2024 art. 44 and ν.5222/2025 art. 238; the **consolidated text was not verified**, because the readable copy sits behind a paywall ([taxheaven index](https://www.taxheaven.gr/law/4308/2014/arthro/12)).
- **Exemptions.** Exempt categories are listed in ΠΟΛ.1002/31.12.2014 (ΦΕΚ Β' 3/2015). That decision is still being amended ([Α.1202/2025, ΦΕΚ Β' 7207](https://www.aade.gr/sites/default/files/2026-01/a1202_2025.pdf); [Α.1134/2026, ΦΕΚ Β' 4067/2.7.2026](https://www.aade.gr/sites/default/files/2026-07/a1134ada.pdf)). The full list was not read here.
- **Equivalence rule.** Any other document that carries the data of a retail receipt, a copy of which is given to the customer, is treated as a retail receipt ([ν.4308/2014 art. 12 §5](https://www.aade.gr/sites/default/files/2022-02/n4308_2014.pdf)). The same holds for invoices: a document with all the invoice data counts as an invoice if the buyer accepts it (art. 8 §2).
- **POS interconnection.** Businesses that take cards must link the POS to their "Ταμειακό Σύστημα" (cash system). By definition that system is a provider or a ΦΗΜ linked to an ERP. Payment signatures go to myDATA ([Α.1155/2023, ΦΕΚ Β' 5992/13.10.2023, art. 1–2](https://aade.gr/sites/default/files/2023-10/A1155_2023_FEK.pdf)). The deadlines were 31.3.2024 for a ΦΗΜ without an ERP (Α.1098/2022) and 30.9.2024 for ERP-linked systems ([AADE POS page](https://www.aade.gr/diasyndesi-pos-tameiakon-systimaton/pote-prepei-na-eho-diasyndethei)). Businesses exempt from the ΦΗΜ fall under Α.1155 only if they use a ΦΗΜ or a provider (art. 2 §4). That reading suggests exempt businesses issuing mechanographic receipts are outside its scope; **needs confirmation**.
- **Can outside software issue valid receipts?**
  - Not for a business that is obliged to use a ΦΗΜ: the receipt must come from the ΦΗΜ or a provider.
  - A ΦΗΜ-exempt business may issue receipts mechanographically. It must still transmit each one, either in real time through its own API connection or by the next day through the special form if it is eligible. `timologio` is a third option (Α.1138 art. 4 §2β, §6γ/ε; art. 5 §2).

## 4. Mandatory B2B e-invoicing: 2026 phases

- **Scope.** Domestic B2B, non-EU B2B (excluding retail) and B2G invoices are issued exclusively as e-invoices, **only via a provider or `timologio`** ([Α.1128/2025, ΦΕΚ Β' 4937, art. 1 §1–2](https://www.aade.gr/sites/default/files/2025-09/a1128_2025.pdf), §1 as replaced by [Α.1044/2026](https://www.aade.gr/sites/default/files/2026-02/a1044_2026.pdf)). Retail (B2C) is not in scope.
- **First period:** gross revenue above €1M in tax year 2023 (Α.1128 art. 1 §3α).
  - Mandatory from **2.3.2026**.
  - ERP channel and special form allowed in parallel until 3.5.2026, if the provider or `timologio` declaration was filed by 2.3.2026.
  - Recipients must accept e-invoices from 2.3.2026.
  - Source: [Α.1044/2026, ΦΕΚ Β' 880/17.2.2026](https://www.aade.gr/sites/default/files/2026-02/a1044_2026.pdf).
- **Second period:** all other businesses.
  - Mandatory from **2.11.2026**.
  - Parallel ERP, manual or mechanographic issuance plus special form allowed until **31.1.2027**, only if the declaration had a start date no later than 2.11.2026.
  - Source: [Α.1197/2026, ΦΕΚ Β' 5905/30.9.2026](https://www.aade.gr/sites/default/files/2026-10/a1197_2026.pdf).
- **Answer.** Self-issued B2B invoices sent without a provider or `timologio` stop being a lawful method for all businesses on **1.2.2027**. Today, 24.11.2026, they are lawful only for second-period businesses that filed the declaration on time.

## 5. Digital delivery documents (ψηφιακή διακίνηση)

- **What and when.** Delivery documents are issued digitally and transmitted to myDATA **in real time and before the goods start moving**. The recipient confirms receipt by scanning the QR code ([Α.1122/2024, ΦΕΚ Β' 4570/6.8.2024, art. 1, 3](https://www.aade.gr/sites/default/files/2024-08/a_1122_2024_ada.pdf)). AADE's readiness page asks for an "embedded QR Code" ([AADE hub](https://aade.gr/node/15728)).
- **Timeline** ([Α.1198/2026, ΦΕΚ Β' 5905/30.9.2026](https://www.aade.gr/sites/default/files/2026-10/a1198_2026ada.pdf), replacing art. 4 §5 as last set by [Α.1094/2026](https://www.aade.gr/sites/default/files/2026-05/a1094ada.pdf)):
  - Phase 1, mandatory for every obliged entity from **1.12.2025**.
  - Phase B1, loading, transhipment and receipt data plus quantity checks, from **1.1.2027**.
  - Phase B2, Combined Nomenclature item codes, from **1.1.2028**.
- **Exemptions.** Exemptions are listed in Α.1122 art. 2, extended by [Α.1083/2026](https://www.aade.gr/sites/default/files/2026-04/A.1083_ADA.pdf). Examples: technicians carrying their own tools, open-air markets, empty packaging.
- **Consequence.** An offline app cannot produce a valid Δελτίο Αποστολής (type 9.3).
- **Related: vehicle-sector digital client registry.** This app serves repair shops, car rentals, washes and parking. Those businesses must log each job or rental in the registry in real time, before the service starts. This has been mandatory since 1.7.2025 ([Α.1057/2025, ΦΕΚ Β' 1828/14.4.2025, art. 1–2, 7](https://www.aade.gr/sites/default/files/2025-04/A.1057_2025fek.pdf)). An offline app cannot do this either.

## 6. EU ViDA horizon

- **Package.** Directive (EU) 2025/516, Regulation 2025/517 and Implementing Regulation 2025/518. Adopted 11.3.2025, published in the OJ 25.3.2025, in force 14.4.2025.
- **Effects.**
  - Member states may require domestic e-invoicing "under specific conditions" from the date the package entered into force.
  - Digital reporting applies to cross-border B2B transactions from **1.7.2030**.
  - National real-time systems must align with the EU model by January 2035.
  - Source: [European Commission ViDA page](https://taxation-customs.ec.europa.eu/taxation/vat/vat-digital-age-vida_en).
- **Not verified.** EUR-Lex refused automated fetches, so the directive's new "electronic invoice" definition (structured format) was not read.
- **Direction.** Greece and the EU are both moving toward more real-time, structured reporting.

## 7. What the offline app may issue

| Document | Offline app may issue as valid? | Treatment |
| --- | --- | --- |
| Τιμολόγιο Πώλησης / Παροχής (1.1, 2.1), B2B or B2G | **No**. Provider or `timologio` only from 1.2.2027, and already now for first-period businesses (§4) | Record one issued elsewhere |
| ΑΛΠ/ΑΠΥ (11.1/11.2), business obliged to use a ΦΗΜ | **No**. ΦΗΜ or provider only (§3) | Record one issued elsewhere |
| ΑΛΠ/ΑΠΥ, ΦΗΜ-exempt business | Legally possible, *if* each document is then sent through the special form by the next day (eligible businesses only) or through `timologio` or the API | Not in v1. Revisit only after an accountant reviews it (§9) |
| Credit notes (5.1/11.4) | **No**. They follow the channel of the original document | Record one issued elsewhere |
| Δελτίο Αποστολής (9.3) | **No**. Real time, before transport (§5) | A non-fiscal "packing list" only |
| Quote (Προσφορά), order confirmation, pro-forma (Προτιμολόγιο), job sheet, internal sale record, statement of account | Yes. These are **non-fiscal** documents (but see the order-slip caveat below) | Label as non-fiscal (§8) |
| Payment record | Yes, as an internal record. A POS payment receipt is itself reportable (Α.1138 art. 2 §3δ) | "Καταγραφή είσπραξης (εσωτερική)" (internal payment record) |

**Order-slip caveat.** Restaurant and e-shop order slips are reportable myDATA documents (Α.1138 art. 2 §3δ, art. 3 §4). An "order confirmation" for online orders or restaurant table service would itself have to be transmitted. Do not offer that template to those sectors.

## 8. Presenting documents without misleading users

The plan already asks to keep three things apart: a locally issued document, a recorded payment, and confirmation from an authority (`docs/offline-desktop-plan.md:7`). In Greek terms:

1. **Non-fiscal documents** are the only kind the app issues.
   - **Banner and title.** Put a fixed bilingual banner at the top and bottom of every page: "ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ / NOT A TAX DOCUMENT". The title must say what the document is (Προσφορά, Προτιμολόγιο…).
   - **What never to print.** No "Τιμολόγιο", "Απόδειξη", "ΑΛΠ/ΑΠΥ", "Δελτίο Αποστολής", ΜΑΡΚ, myDATA QR code, or a type code such as 1.1.
   - **Series.** Give these documents their own prefixes, for example `ΠΡΟΣΦ-` or `PRF-`. Never use the fiscal series `TIM/TPY/ALP/APY/PT/DA`. myDATA identifies a document by tax number, date, installation, series, number and type (Α.1138 art. 5 §6), so reusing a fiscal series number collides with the real document.
   - **Why the banner and not just the name.** Because of the equivalence rule (§3), the banner is the main safeguard. Whether a pro-forma showing full VAT can still be held to be an invoice is a legal question for the reviewing accountant.
2. **Fiscal documents issued elsewhere, recorded.** The user enters the channel (provider name, `timologio`, ΦΗΜ), the fiscal series and number, the date, and the ΜΑΡΚ. The UI states plainly: "Issued outside this app. ΜΑΡΚ as entered by you, not verified." The app never shows "Registered with AADE" from its own knowledge. A recorded document stays read-only. A correction means a new credit note issued elsewhere, which is then recorded.
3. **Imported historical documents** from the hosted product. Keep the stored MARK, UID, QR URL, status and cancellation as **frozen facts** from the hosted system (`worker/src/db/schema.ts:1578-1592`). Offer no "submit" or "cancel at AADE" action. Explain that cancelling a document with a MARK requires an online channel.
4. **Onboarding copy.** Avoid "receipts" in Greek onboarding. Issuer details are for quotes, pro-formas and job sheets, plus the records the user keeps alongside the documents their provider issues.

## 9. Manual and export paths that keep the user compliant

- **Issue through another channel, then record it (recommended v1 path).** The app prepares a non-fiscal draft. The user issues the real document in `timologio`, `myDATAapp`, a provider or a ΦΗΜ, then types the number and ΜΑΡΚ back into the app (§8.2). Bulk import of a provider's export for reconciliation is vendor-specific and was not researched.
- **Accountant export.** Keep the CSV package (`worker/src/routes/accountant.ts:243-302`) as a **file export only**; drop the email. Add the external fiscal reference and ΜΑΡΚ to each sales row. Accountants already transmit and classify on the client's behalf (Α.1138 art. 4 §7α, art. 6 §3). The export does not satisfy the real-time issuance duty; it only supports bookkeeping.
- **"Files for myDATA."** No official file-upload channel turned up in the sources read: myDATA takes data through the API, a provider, `timologio`, a ΦΗΜ, or the special form typed in by hand. The app could generate `InvoicesDoc` XML. It would still need someone else's credentials and would still miss the real-time and QR rules, so do **not** present it as a way to comply. If it is offered at all, label it "data file for your accountant or provider; transmits nothing".
- **ΦΗΜ-exempt retail niche (later, optional).** The app issues a mechanographic receipt. The user re-keys it in the special form by the next day (eligible businesses only), or uses `timologio` instead. This can be valid, but it still needs the user online the next day. The QR, mechanographic-issuance and POS points in §2–3 need professional sign-off before any template is labelled fiscal.

## 10. Uncertainty and limits of this research

- The consolidated text of ν.4308/2014 art. 12 after ν.5135/2024 and ν.5222/2025 was not read, and neither was the full ΠΟΛ.1002/2014 exemption list.
- Α.1138 was read as codified to April 2024. AADE's special-form page matches its limits, but any 2025–2026 amendments to channels or deadlines may be missing.
- Not found in any source read: whether documents issued mechanographically by an *unconnected* program and sent through the special form need a QR code; and whether `timologio` or providers accept bulk file import.
- Penalty articles in the Tax Procedure Code (ΚΦΔ, ν.5104/2024) for late or missing transmission were not traced. Α.1057/2025 cites art. 53 §1α for the client registry.
- The 2.11.2026 → 31.1.2027 transition for the second period could be amended again; check the [AADE hub](https://aade.gr/node/15728) before release.
