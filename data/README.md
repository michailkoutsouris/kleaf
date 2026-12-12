# Data

`greek-starter-catalog.json` is the Greek starter catalog: one premade
product/service template per NACE Rev. 2.1 class (`categoryCode`, the Greek
class title as `categoryLabel`, `templateName`, `itemType` and `unitLabel`).
The unit is a unit code (`pcs`, `service`, `night`) that the app shows in the
interface language. The app ships it and lists it on the products and services
page (`service/src/routes/catalog.ts`); it is never copied into a business file.
A template's item type is only the starting choice for an item made from it:
the owner decides whether an item is a product or a service.

The class codes and Greek titles come from the statistical classification of
economic activities NACE Rev. 2.1 (Commission Delegated Regulation (EU)
2023/137, Greek version), © European Union, reused under the Commission's
reuse policy (Decision 2011/833/EU, CC BY 4.0). Modified: the item type and
unit columns are kleaf's own additions.

## Official job titles

`official-job-titles.json` holds the optional official job titles the staff
dialog offers: the ESCO occupations, each with its identifier and URI, its
ESCO code, its ISCO-08 code and group, and its English and Greek preferred
label. `source` records the release and the date it was downloaded.

© European Union, ESCO v1.2.1, https://esco.ec.europa.eu/en/use-esco/download,
reused under the Commission's reuse policy (Decision 2011/833/EU, CC BY 4.0).
Modified: reduced to identifiers, codes and the Greek and English preferred
labels, and exact duplicate rows dropped.

## Country presets

`country-presets.json` holds the starting settings for a business country:
the 27 EU member states and the United Kingdom, keyed by ISO 3166-1 alpha-2
code (Greece is `GR`; its VAT prefix `EL` sits in the tax-ID definition), plus
`OTHER`. Each preset gives the currency, tax codes and tax groups, the
prices-include-tax default, the tax-ID label, format and checksum, the
document-validity flag with its notice, the titles of the five business
document kinds, locale hints and the wording of the generalised modules
(tourist tax, vehicle check-in log). A preset whose country has a business
registry the business profile should ask for declares it as `businessRegistry`
(the number's and the office's labels; Greece's GEMI); the fields show only
there. Setup copies a preset into the business
file, where everything stays editable. No code branches on a country.

Sources and dates live in the file: `sourceDate` per preset, and `taxSources`,
`taxId.sources` and `documentValidity.sources`, each entry with the date it was
read. The main sources are the Commission's Your Europe VAT rates table, the
VIES VAT-number structures and the eInvoicing country factsheets, plus the
national tax authority pages cited per country. Facts are the authors' own
compilation from those public sources, not legal advice.

`documentValidity.requiresCertifiedChannel` is `true` when, under rules in
force or already enacted with a start date, invoices from a VAT-registered
business are only valid when issued, cleared or reported per document through
certified software, a certified device or an online channel. Documents then
carry the non-fiscal notice (local language plus English), which cannot be
turned off. Rules that only cover cash registers or retail receipts are
described in `note` and do not set the flag. `OTHER` has `null` (no known
rule) and a neutral notice the person can turn off; it has no tax codes, no
tax-ID format and no currency, so setup asks for them.

Review status: Greek wording and the Greek non-fiscal titles follow
`docs/offline-research/greek-fiscal-offline.md`. Wording in the other
languages is a draft awaiting native-speaker review. Presets other than Greece
that set the flag use plain document titles and rely on the notice; a local
review should decide non-fiscal titles for them as was done for Greece. Only
the Greek tax ID has a checksum; other countries check the VIES format only.

To add or change a country, edit the JSON and run `bun run test:frontend`.
`src/shared/country-presets.test.ts` fails when a preset lacks a source or
source date, has a rate outside 0-100% or with more than 4 decimals, names an
unknown ISO 4217 currency, has a tax group naming a missing code, has a tax-ID
format that does not compile, or lacks document titles.
