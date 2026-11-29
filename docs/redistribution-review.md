# Redistribution review: bundled assets and datasets

Every asset and dataset that ships with LM Korvin needs a known source and a
licence that allows redistribution in an AGPL-3.0-or-later app. This review
records both for each one. It was made on 2026-11-24, before the repository
was seeded from the code of the retired hosted version, and it is kept
current: an asset or dataset added since gets a row here in the same pull
request. `tools/project-policies.test.ts` fails when a file under `public/`
or `data/`, or one of the in-source datasets below, has no row.

Fonts' copyright lines were read from each font file's name table. The
licence pages behind each decision are cited in
`docs/offline-research/open-source-readiness.md` §2 and
`docs/offline-research/client-network-oss-hygiene-mcp-seed.md` unless a source
is given here. The licence of every file is also recorded in `REUSE.toml`,
and the notices that must travel with the app are in `THIRD-PARTY-NOTICES.md`.

## Bundled assets and datasets

| Asset (path) | Source | Licence | Decision |
|---|---|---|---|
| `public/fonts/NotoSans-Regular.ttf`, `public/fonts/NotoSans-Bold.ttf` (PDF output) | Noto Sans 2.008, "Copyright 2015-2021 Google LLC. All Rights Reserved." | OFL-1.1 (licence field in the font) | Kept, same notice |
| `public/fonts/OFL.txt` | The PDF fonts' copyright line and the SIL Open Font License 1.1 text | OFL-1.1 | Kept: the OFL requires it to travel with the fonts |
| `public/backgrounds/valley.jpg`, `public/backgrounds/lake.jpg`, `public/backgrounds/coast.jpg` (the photographs behind setup, unlock and restore; added 2026-11-27) | Generated for this project with an AI image model on 2026-11-27. No third-party source: no photograph, stock image or other work was used as input | AGPL-3.0-or-later, with the rest of the project | Kept |
| `public/page-images/accommodation.jpg`, `public/page-images/appointments.jpg`, `public/page-images/calendar.jpg`, `public/page-images/crm.jpg`, `public/page-images/customers.jpg`, `public/page-images/dashboard.jpg`, `public/page-images/history.jpg`, `public/page-images/inventory.jpg`, `public/page-images/invoicing.jpg`, `public/page-images/locations.jpg`, `public/page-images/personnel.jpg`, `public/page-images/products-services.jpg`, `public/page-images/quotes.jpg`, `public/page-images/register-closure.jpg`, `public/page-images/reports.jpg`, `public/page-images/sales.jpg`, `public/page-images/settings.jpg`, `public/page-images/suppliers-orders.jpg`, `public/page-images/vehicles.jpg` (the landscape at the top of each page; added 2026-11-29) | Generated for this project with an AI image model (Figma image generation) on 2026-11-29. No third-party source: no photograph, stock image or other work was used as input | AGPL-3.0-or-later, with the rest of the project | Kept |
| `public/logo-light.svg`, `public/logo-dark.svg`, `public/favicon.svg` | The project's own artwork | AGPL-3.0-or-later with the code. The name and logo are not licensed as trademarks: see `TRADEMARKS.md` | Kept |
| `public/boot.js` | The project's own code and configuration | AGPL-3.0-or-later | Kept |
| `src/lib/official-job-titles.ts` (3,043 occupations, the optional job titles) | European Commission ESCO v1.2.1 occupations, https://esco.ec.europa.eu/en/use-esco/download | The ESCO page states no licence of its own. The Commission's legal notice (https://commission.europa.eu/legal-notice_en, read 2026-11-24) licenses EU-owned content under CC BY 4.0 per Decision 2011/833/EU, "provided appropriate credit is given and changes are indicated" | Kept. The file header credits "© European Union, ESCO v1.2.1" and states the change (reduced to identifiers, codes and the Greek and English labels) |
| `data/greek-starter-catalog.json` (Greek starter catalog, 651 templates; was `nace_templates_preview.csv`) | Codes and Greek class titles of NACE Rev. 2.1 (Commission Delegated Regulation (EU) 2023/137, Greek version); the item type and unit-code columns are the project's own | EU legal text and Eurostat classification, reusable with acknowledgement (Decision 2011/833/EU, CC BY 4.0; Eurostat copyright notice: "reuse … authorised provided the source is acknowledged") | Kept. `data/README.md` records the source, licence and changes. The titles were not compared line by line with the regulation's Greek text |
| `src/lib/naceSectors.ts`, `worker/src/lib/naceSectors.ts` (21 NACE section titles in Greek) | NACE Rev. 2.1 sections, Greek version | As above | Kept |
| `worker/src/lib/geo-data.ts` (country codes, aliases, names and calling codes) | Generated from the npm packages `i18n-iso-countries` and `libphonenumber-js` | MIT | Kept. Both MIT notices are in `THIRD-PARTY-NOTICES.md` |
| `data/country-presets.json` (added 2026-11-24, ticket #5) | The project's own compilation of facts (currencies, tax rates, tax-ID formats, document rules) from public sources: the Commission's Your Europe VAT rates table, the VIES VAT-number structures, the eInvoicing country factsheets and national tax authority pages, each cited with its date inside the file | AGPL-3.0-or-later. Facts are not copied text; no source's wording is reproduced beyond titles and short labels | Kept. `data/README.md` explains the sources |
| `data/README.md` | The project's own documentation | AGPL-3.0-or-later | Kept |
| `src/lib/translations/` (`el`, `en`, `de`, `fr`, `es`, `it`) | The project's own interface text. German, French, Spanish and Italian were drafted with an AI model (ticket #50) and await native-speaker review | AGPL-3.0-or-later | Kept |

## Left out of the repository or replaced

| Asset | Source | Licence | Decision |
|---|---|---|---|
| Airbnb and Booking.com logos (`airbnb_icon.png`, `booking_icon.png`) | The companies' logos | Third-party trademarks. EU guidance: logos "may not usually be used without a trademark license" | Left out. The accommodation page shows Phosphor `House` and `Buildings` glyphs instead |
| A world map (`world-10m.json`, 3.6 MB TopoJSON) | Unknown origin | Unknown | Left out; nothing used it |
| Two Greek NACE Rev. 2.1 spreadsheets (`NACE_rev2_1.xlsx`, `NACE_ANATH_2.1_GR.xlsx`) | Byte-identical copies of one spreadsheet whose metadata names a third-party author; the publisher is unconfirmed | Not established | Left out; no code read them (the seeder reads the CSV) |
| Lordicon animated icons | Lordicon "system regular" set | Lordicon's free licence forbids redistribution | Removed before seeding and replaced with Phosphor icons (MIT) plus CSS motion (ticket #2) |
| Vendored third-party agent skills | Several authors | No licence files | Left out; `AGENTS.md` is the one agent-instructions file |

## npm packages that ship in the app

Packages are not files in the repository, but their code ships inside the
app. `tools/third-party-notices.mjs` lists every one of them with its licence
in `THIRD-PARTY-NOTICES.md`, and CI fails when that file is out of date or
when a package's licence is not on the allowed list in that script.

FullCalendar Premium (`@fullcalendar/resource`, `@fullcalendar/resource-timeline`
and the `premium-common`, `scrollgrid` and `timeline` packages they pulled in)
is no longer a dependency: its non-commercial licence key ruled it out, so the
staff timeline that used it was dropped (#30). The calendar keeps the MIT
FullCalendar views. `tools/repo-hygiene.test.ts` keeps the packages and the key out.

`react-leaflet` (Hippocratic-2.1, not an open-source licence), used only by
the online map, is no longer a dependency.

The interface fonts are npm packages since 2026-11-27: Inter
(`@fontsource-variable/inter`, "Copyright 2016 The Inter Project Authors") and
JetBrains Mono (`@fontsource-variable/jetbrains-mono`, "Copyright 2020 The
JetBrains Mono Project Authors"), both OFL-1.1 with no Reserved Font Name. The
build copies their Latin, Greek and Cyrillic subsets into the app, and their
licence files are in `THIRD-PARTY-NOTICES.md`. They replace the Geist files and
the Greek subsets of Inter and JetBrains Mono that used to sit in
`public/fonts/`.

## Reviewing a new asset or dataset

1. Find where it comes from and under which licence, and check that the licence
   allows redistribution inside an AGPL-3.0-or-later app, including commercial
   use. Third-party logos and trademarks are not accepted.
2. Add a row above, with the source, the licence and the decision.
3. Add the file's licence and copyright to `REUSE.toml` (or as an SPDX header),
   and its licence text to `LICENSES/` if it is new. CI runs `reuse lint`.
4. If the licence asks for a notice to travel with the app, make sure
   `THIRD-PARTY-NOTICES.md` carries it (`node tools/third-party-notices.mjs`).
5. If something cannot be redistributed, remove or replace it.
