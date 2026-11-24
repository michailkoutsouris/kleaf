# Open-source readiness for offline LM Korvin

Research date: 2026-11-24. Scope: licence, third-party assets, project hygiene, name policy and funding for the local-only desktop ERP described in `docs/offline-desktop-plan.md`. Facts carry a source. Recommendations are marked **Rec**.

## Summary

1. The repo is private, carries MIT (`LICENSE:1`), and every human commit comes from the owner's two identities (`git log --format=%ae`). The owner can still pick any licence for the first public release.
2. **Rec: AGPL-3.0-or-later.** It is the only common OSI licence that also forces source when someone re-hosts the (planned) localhost web view as a service. GPL-3.0 covers rebranded binary resale but not re-hosting. MIT allows closed forks.
3. **Blocker: the 31 Lordicon JSON files cannot ship in a public repo.** Lordicon's free terms forbid distributing the icons, even for free, and forbid bundling them as standalone files. They also require an attribution that is currently missing everywhere.
4. Fonts (Geist, Inter, JetBrains Mono, Noto Sans) are OFL-1.1 with no Reserved Font Names, and Phosphor is MIT. Ship their licence texts in a third-party notices file inside every installer.
5. Before the first public tag, add SECURITY.md with private reporting, a DCO, a code of conduct, a trademark policy, signed and attested releases with an SBOM, and an offline sample business file.

## 1. Licence

### What each candidate does against "rebrand and resell" and "re-host"

| Licence | Rebranded binary resale | Re-hosting as a web service | Source |
|---|---|---|---|
| MIT (current) | Allowed, closed source OK | Allowed, closed source OK | "Licensed works, modifications, and larger works may be distributed under different terms and without source code" ([choosealicense](https://choosealicense.com/licenses/)) |
| MPL-2.0 | Modified MPL files must stay open. New files can be closed | No obligation | "a larger work using the licensed work may be distributed under different terms" ([choosealicense](https://choosealicense.com/licenses/)) |
| GPL-3.0 | Must ship complete source under GPL | No obligation (no network clause) | [choosealicense](https://choosealicense.com/licenses/) |
| AGPL-3.0 | Must ship complete source under AGPL | A modified version must "prominently offer all users interacting with it remotely through a computer network … the Corresponding Source" | AGPL §13 ([SPDX text](https://raw.githubusercontent.com/spdx/license-list-data/main/text/AGPL-3.0-or-later.txt); [OSI](https://opensource.org/license/agpl-v3)) |

Copyleft does not stop anyone from charging money. choosealicense lists "Commercial use" as a permission for AGPL ([choosealicense AGPL](https://choosealicense.com/licenses/agpl-3.0/)). What stops a rebrander from passing a fork off as LM Korvin is a trademark policy (section 4), not the licence.

### How comparable projects chose (LICENSE files read 2026-11-24)

| Project | Licence | OSI open source? | Source |
|---|---|---|---|
| Actual Budget (local-first finance; hosted service retired) | MIT | yes | [LICENSE.txt](https://github.com/actualbudget/actual/blob/master/LICENSE.txt) |
| Frappe framework / ERPNext | MIT / GPL-3.0 | yes | [Frappe LICENSE](https://github.com/frappe/frappe/blob/develop/LICENSE), [ERPNext license.txt](https://github.com/frappe/erpnext/blob/develop/license.txt) |
| Dolibarr ERP | GPL-3.0 | yes | [COPYING](https://github.com/Dolibarr/dolibarr/blob/develop/COPYING) |
| Odoo Community | LGPL-3.0, plus a CLA | yes | [LICENSE](https://github.com/odoo/odoo/blob/master/LICENSE), [ICLA](https://github.com/odoo/odoo/blob/master/doc/cla/icla-1.0.md) |
| GnuCash | GPL-2.0 or GPL-3.0 (mostly "or later") | yes | [LICENSE](https://github.com/Gnucash/gnucash/blob/stable/LICENSE) |
| Akaunting | BSL 1.1; becomes GPLv3 after 4 years; no rebranding or white-labelling | no | [LICENSE.txt](https://github.com/akaunting/akaunting/blob/master/LICENSE.txt) |
| Invoice Ninja v5 | Elastic License 2.0 (no hosted service, no licence-key bypass) | no | [LICENSE](https://github.com/invoiceninja/invoiceninja/blob/v5-stable/LICENSE) |
| Manager.io | FSL-1.1-Apache-2.0, "source-available, not open source"; Electron shell around a local server | no | [README](https://raw.githubusercontent.com/Manager-io/Manager/main/README.md) |

BSL, ELv2 and FSL fail the Open Source Definition's criterion 6: "The license must not restrict anyone from making use of the program in a specific field of endeavor" ([OSD 1.9](https://opensource.org/osd)). They also make the project ineligible for SignPath's free code signing, which requires "an OSI-approved Open Source license without commercial dual-licensing for all components" ([SignPath terms, draft](https://signpath.org/terms)).

**Rec: AGPL-3.0-or-later.** Reasons:
- The owner's stated risks are rebrand-and-resell and re-hosting. Decision 5 adds a localhost browser view, so the code will be one reverse proxy away from a SaaS. Only §13 covers that case.
- Local use loses nothing. §13 applies only to a *modified* version used by *remote* users.
- A user-run MCP agent is a separate program. AGPL §5 says that inclusion in an "aggregate" of "separate and independent works" "does not cause this License to apply to the other parts" ([SPDX text](https://raw.githubusercontent.com/spdx/license-list-data/main/text/AGPL-3.0-or-later.txt)). The FSF's GPL FAQ on plugins and IPC was unreachable (gnu.org returned HTTP 429), so this point is the licence text only, not FSF guidance.
- Cost: some companies avoid AGPL code, so expect fewer corporate contributors.
- Fallbacks: choose GPL-3.0-or-later if the localhost view is dropped. Keep MIT only if closed commercial forks are acceptable, as Actual Budget accepted.

### DCO vs CLA

- DCO 1.1 (Linux Foundation) is a per-commit `Signed-off-by` certifying the right to submit under the project licence ([developercertificate.org](https://developercertificate.org/)).
- Without either, GitHub's terms already apply inbound=outbound: "Whenever you add Content to a repository containing notice of a license, you license that Content under the same terms" ([GitHub ToS D.6](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service)).
- A CLA like Odoo's grants the project leads a sublicensable licence to contributions ([ICLA §2](https://github.com/odoo/odoo/blob/master/doc/cla/icla-1.0.md)). That is what makes proprietary dual-licensing possible. Dual-licensing in turn disqualifies SignPath ([terms](https://signpath.org/terms)).
- OpenSSF Silver lists `dco` as a SHOULD and accepts a CLA as an alternative ([criteria/1](https://www.bestpractices.dev/en/criteria/1)).
- **Rec: DCO**, enforced by a CI check. A CLA only pays off if a paid proprietary edition is planned, and the plan has none.

## 2. Asset licensing and notices

| Asset (repo path) | Licence (version) | Obligation | Rec |
|---|---|---|---|
| 31 Lordicon animations, `public/lordicons/**` (all "system regular", `tools/download-lordicons.mjs:28`) | Lordicon free licence: "based on the Attribution-NoDerivatives 4.0" plus mandatory credit ([licenses](https://lordicon.com/licenses)) | See below. **Not redistributable** | Remove from the public tree |
| `@lordicon/element` 2.2.0 player (`package.json:39`) | MIT (`node_modules/@lordicon/element/LICENSE.md`) | Notice | Fine, but useless without the icons |
| Geist / Geist Mono (`public/fonts/Geist*.woff2`) | OFL-1.1, no Reserved Font Name ([LICENSE.txt](https://github.com/vercel/geist-font/blob/main/LICENSE.txt)) | Ship copyright + OFL | Notice |
| Inter Greek subsets (`public/fonts/InterGreek*.woff2`) | OFL-1.1, no RFN ([LICENSE.txt](https://github.com/rsms/inter/blob/master/LICENSE.txt)) | Subsets are Modified Versions. No rename needed because no RFN is declared | Notice |
| JetBrains Mono Greek subset | OFL-1.1, no RFN ([OFL.txt](https://github.com/JetBrains/JetBrainsMono/blob/master/OFL.txt)) | Same | Notice |
| Noto Sans TTF used in PDFs (`src/components/reports/ReportPdf.tsx:20`, `src/components/invoicing/VercelLightInvoicePdf.tsx:27`) | OFL-1.1, no RFN ([OFL.txt](https://github.com/notofonts/latin-greek-cyrillic/blob/main/OFL.txt)) | Same | Notice |
| Phosphor 2.1.10, lottie-web 5.13.0, three 0.180.0 (`package.json:40,90,109`) | MIT ([Phosphor LICENSE](https://github.com/phosphor-icons/react/blob/master/LICENSE); `node_modules/*/package.json`) | Keep copyright + licence | Notice |
| SheetJS `xlsx` 0.18.5 (`worker/package.json:30`) | Apache-2.0 (`worker/node_modules/xlsx/package.json`) | Notice | Likely dropped with B.R.O. |
| NACE tables `data/NACE_rev2_1.xlsx`, `data/NACE_ANATH_2.1_GR.xlsx` | Eurostat: reuse "for commercial or non-commercial purposes is authorised provided the source is acknowledged" ([Eurostat](https://ec.europa.eu/eurostat/help/copyright-notice)) | Credit Eurostat and state modifications | Confirm who publishes the Greek ΑΝΑΘ file |
| `public/maps/world-10m.json` | Unknown | No reference in `src/`, `site/`, `console/` or `worker/src` (grep) | Delete |
| `public/airbnb_icon.png`, `public/booking_icon.png` (`src/pages/services/AccommodationService.tsx:837,979`) | Third-party logos | Under EU law, logos "may not usually be used without a trademark license" ([ifrOSS Q&A, 2022-03-25](https://NLnet.nl/NGI0/bestpractices/Forking_and_Trademarks.pdf) p.4) | Replace with text labels |

**Lordicon details** (pages read 2026-11-24; no "last updated" date is shown):
- The free licence lists as prohibited to "share icon collections with others" and to "re-sell, rent, lend, assign, gift, or otherwise transfer or distribute the icons" ([free](https://lordicon.com/docs/license/free)).
- The themes page forbids including "icons as standalone files in your product" and letting users "change colors, stroke sizes, or padding" ([themes](https://lordicon.com/docs/license/themes)).
- PRO §2.4(i) also forbids standalone-file distribution ([licenses](https://lordicon.com/licenses)), so paying does not fix the problem.
- Desktop credit must say "Animated icons by Lordicon.com" on the About page ([attribution](https://lordicon.com/docs/license/attribution)). A grep for that string finds nothing in `src/` or `site/`, so the live site and app are already out of compliance.
- The free licence is granted "When setting up the Account" ([licenses](https://lordicon.com/licenses)). The downloader instead decodes the public `.li` CDN with "No auth / API key" (`tools/download-lordicons.mjs:7-8`).
- CC BY-ND is not an OSI licence, so the icons would also count against SignPath's "no proprietary, non open-source component" rule ([terms](https://signpath.org/terms)).
- `CLAUDE.md:108` makes LordIcon the house pattern for module icons, so replacing it changes a project convention.
- **Rec:** replace the module icons with the already-installed Phosphor icons, or with any MIT/OFL animated set. Delete the downloader and keep the icon files out of the published history. Add the Lordicon credit to the live product now.

**Notices mechanism.**
- The OFL requires that "each copy contains the above copyright notice and this license" and that the font is never "sold by itself" ([OFL 1.1](https://openfontlicense.org/open-font-license-official-text/)).
- MIT requires keeping the notice ([choosealicense](https://choosealicense.com/licenses/)).
- **Rec:** adopt REUSE 3.3 (2024-11-14): a `LICENSES/` folder named by SPDX id, SPDX headers, and `REUSE.toml` for fonts and JSON that cannot carry headers ([spec](https://reuse.software/spec-3.3/)).
- Also generate a `THIRD-PARTY-NOTICES` file from the lockfiles at build time. Ship it in every installer and show it on the About screen. Manager.io ships a THIRD-PARTY-NOTICES.md the same way ([README](https://raw.githubusercontent.com/Manager-io/Manager/main/README.md)).

## 3. What well-run local-first / desktop OSS projects ship

Reference: the Actual Budget repo root has `CONTRIBUTING.md`, `SECURITY.md`, `CODEOWNERS`, `upcoming-release-notes/`, `.github/ISSUE_TEMPLATE/{bug-report,feature-request,documentation,tech-support}.yml`, `PULL_REQUEST_TEMPLATE.md` and `FUNDING.yml` (`gh api repos/actualbudget/actual/contents`, 2026-11-24). LM Korvin has none of CONTRIBUTING, SECURITY or CODE_OF_CONDUCT at the root (`ls`).

| Item | Evidence | Rec for LM Korvin |
|---|---|---|
| SECURITY.md with private disclosure | GitHub private vulnerability reporting is available to "Owners and administrators of public repositories" ([docs](https://docs.github.com/en/code-security/security-advisories/working-with-repository-security-advisories/configuring-private-vulnerability-reporting-for-a-repository)). Actual's SECURITY.md points to "Report a vulnerability", lists supported versions ("Only the latest release") and gives a threat model. OpenSSF Passing: `vulnerability_report_private` and a first response within 14 days ([criteria/0](https://www.bestpractices.dev/en/criteria/0)) | Enable PVR. Write a threat model: theft of the business file at rest, other local OS users, MCP clients, the localhost port. State "no telemetry, no network calls" as a checkable claim |
| Community health files | GitHub supports CODE_OF_CONDUCT, CONTRIBUTING, FUNDING.yml, SECURITY, SUPPORT, VULNERABILITY_REPORT.yml, issue/PR templates and discussion forms ([docs](https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/creating-a-default-community-health-file)) | Add all of them. Use YAML issue forms that ask for OS, app version and whether the business file is encrypted. Never ask users to attach business files |
| Code of conduct | Contributor Covenant latest = 3.0 ([site](https://www.contributor-covenant.org/); release date not shown). OpenSSF Silver `code_of_conduct` MUST ([criteria/1](https://www.bestpractices.dev/en/criteria/1)) | Adopt 3.0 with a private contact address |
| Governance | Silver `governance` and `roles_responsibilities` are MUST. Gold needs `bus_factor` ≥ 2 and `two_person_review` ([criteria/2](https://www.bestpractices.dev/en/criteria/2)) | GOVERNANCE.md: say plainly that there is one maintainer who decides, and how a co-maintainer is added |
| Contributor quickstart | Plan item 6 asks for one "that needs no service keys" (`docs/offline-desktop-plan.md:38`) | CONTRIBUTING: `bun install` → desktop dev build → tests, all offline. Include the DCO sign-off |
| Release notes | Passing `release_notes` MUST ([criteria/0](https://www.bestpractices.dev/en/criteria/0)). Actual writes one note file per PR (`upcoming-release-notes/`) | Copy that pattern. The existing `CHANGELOG.md` becomes the public changelog |
| Signed releases | Silver `signed_releases` MUST, with a documented way to get the public key ([criteria/1](https://www.bestpractices.dev/en/criteria/1)). macOS: a Developer ID certificate lets Gatekeeper verify the developer and requires Apple Developer Program membership ([Apple](https://developer.apple.com/developer-id/)), which costs "99 USD per membership year", with waivers only for nonprofits, schools and government ([Apple](https://developer.apple.com/programs/whats-included/)). Apple's notarization page renders only with JavaScript and could not be read. Windows: SignPath Foundation is free for OSS ([signpath.org](https://signpath.org/)) if every component is OSI-licensed, builds come from CI, maintainers use MFA, roles are defined and each signing is approved manually ([terms](https://signpath.org/terms)) | Budget for the Apple fee. Apply to SignPath after Lordicon is removed. Publish SHA-256 checksums and sign that file |
| Provenance + SBOM | GitHub artifact attestations (`actions/attest@v4`, verified with `gh attestation verify`, with an offline verification guide). Signed SBOM attestations support SPDX or CycloneDX ([docs](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations/using-artifact-attestations-to-establish-provenance-for-builds)) | Attest every installer and attach an SPDX SBOM. This fits "verify offline" |
| Reproducible builds | Definition: "any party can recreate bit-by-bit identical copies of all specified artifacts" ([reproducible-builds.org](https://reproducible-builds.org/docs/definition/)). OpenSSF puts it at Gold ([criteria/2](https://www.bestpractices.dev/en/criteria/2)) | Pin toolchains and lockfiles now. Treat bit-for-bit reproducibility as a later goal |
| Dependency monitoring | Silver `dependency_monitoring` MUST ([criteria/1](https://www.bestpractices.dev/en/criteria/1)) | Dependabot or Renovate on both lockfiles |
| Translations | Strings live as TS object literals in one 10,418-line file (`src/lib/i18n.ts:7` English, `:3740` Greek). Hosted Weblate's Libre plan is gratis "for public projects" ([weblate.org](https://weblate.org/en/hosting/)). Actual uses hosted Weblate and has paused community translations ([project page](https://hosted.weblate.org/projects/actualbudget/)) | Extract strings to per-locale JSON first. Open Weblate only when a reviewer per language exists |
| Extension point | Decision 6: opt-in local MCP | Document the MCP tool schemas as a versioned public API. That is the supported way to extend LM Korvin without forking |
| Sample data | `tools/seed-demo-org.ts:1-15` seeds through Better Auth and the hosted HTTP stack, so it will not survive the migration | Ship a synthetic "Demo business" file built by the offline service. Reuse the rule that demo tax numbers are fabricated and checksum-valid (CLAUDE.md, site section) |
| Docs | Plan item 6 asks for an offline build/release guide (`docs/offline-desktop-plan.md:38`) | Static docs site plus the same docs bundled in the app. A user with networking off still gets help |
| Pre-publication secret audit | GitHub secret scanning is free for public repos and "scans your entire Git history", but only *after* publication ([docs](https://docs.github.com/en/code-security/secret-scanning/introduction/about-secret-scanning)). Untracked locally: `.env`, `.env.local`, `.env.sentry-build.local`, `worker/.dev.vars` (`git ls-files`) | Scan history locally before flipping visibility. Prefer a fresh squashed history over the hosted-era history (plan item 6) |

## 4. Trademark and name policy for forks

- Code licences do not license marks. AGPL §7(e) explicitly permits "Declining to grant rights under trademark law" ([SPDX text](https://raw.githubusercontent.com/spdx/license-list-data/main/text/AGPL-3.0-or-later.txt)).
- Frappe's policy (last updated 28 June 2026) says "The software license applies only to the source code". Written permission is required to use a Frappe mark in a "company, product, or service name" or a domain. Truthful descriptive use is allowed without permission ([Frappe](https://docs.frappe.io/legal/others/license-and-trademark)).
- Mozilla tells forks to "Choose branding … that denotes your own unique identity". Forks may say they are based on Mozilla code only with a non-affiliation statement ([Mozilla](https://www.mozilla.org/en-US/foundation/trademarks/policy/)).
- ifrOSS for NLnet/NGI (2022-03-25, German/EU law): someone who forks a trademarked program "may not use the name … and must rename it". The same may apply to an unregistered name, so "a fork should be renamed as a default". "Based on" references stay permitted under Art. 14 of Regulation (EU) 2017/1001 ([PDF](https://NLnet.nl/NGI0/bestpractices/Forking_and_Trademarks.pdf) pp.2–4).
- **Rec:** add TRADEMARKS.md:
  - Unmodified official builds may be redistributed under the name.
  - Modified builds must change the name and logo and may say "based on LM Korvin" with a non-affiliation line.
  - Descriptive use such as "LM Korvin support" is allowed if it implies no endorsement.
- Registering an EU trade mark makes the policy enforceable. EUIPO's fee page returned HTTP 403, so the cost is not verified here.

## 5. Funding compatible with "no online services in the product" (informational)

All of these live outside the binary. The app never needs a licence check, a payment call or a link-out to work.
- **GitHub Sponsors:** "does not charge any fees for sponsorships from personal accounts". Organisation sponsorships pay up to 6%. The recipient must live in a supported region ([docs](https://docs.github.com/en/sponsors/getting-started-with-github-sponsors/about-github-sponsors)).
- **Open Collective:** Actual spends Open Collective money on operating costs, including code-signing certificates, after unanimous maintainer approval ([policy](https://actualbudget.org/docs/contributing/leadership/funding)). That is a ready template for paying the Apple fee.
- **NLnet NGI Zero Commons Fund:** €5k–€50k, results must be FOSS. Its "thirteenth and final call … closed on June 1st 2026". The site shows a next NLnet deadline of 3 January 2027 for other programmes ([NLnet](https://nlnet.nl/commonsfund/)).
- **Sovereign Tech Fund:** "currently not looking for user-facing applications" ([STA](https://www.sovereign.tech/programs/fund)). Not a fit.
- **Paid support or paid convenience builds:** allowed under any of the licences above (commercial use is permitted).
- **EU Cyber Resilience Act:** free OSS that is not monetised is out of scope. Open-source stewards get "a light-touch and tailor-made regulatory regime" and are not fined ([EC](https://digital-strategy.ec.europa.eu/en/policies/cra-open-source)). Reporting obligations apply from 11 Sept 2026 and the main obligations from 11 Dec 2027 ([EC](https://digital-strategy.ec.europa.eu/en/policies/cyber-resilience-act)). Selling builds or support could make the owner a manufacturer. EUR-Lex returned an empty page, so the recitals on donations were not verified.

## 6. Prioritised checklist

**P0: before the repo goes public**
1. Decide the licence (Rec: AGPL-3.0-or-later). Replace `LICENSE`, add SPDX headers and adopt REUSE 3.3.
2. Remove `public/lordicons/**` and `tools/download-lordicons.mjs`, and move the module icons to Phosphor. Delete the unused `public/maps/world-10m.json`. Replace the Airbnb/Booking logos. Confirm the source of the Greek NACE file.
3. Run a local secret and customer-data scan over the full history. Decide whether to publish a squashed history. Drop hosted-era internal docs that carry production details.
4. Generate `THIRD-PARTY-NOTICES` (OFL texts, MIT/Apache notices, Eurostat credit). Wire it into the installer and the About screen.
5. Add SECURITY.md (enable PVR, threat model, supported versions), CONTRIBUTING.md (offline quickstart, DCO with a CI check), CODE_OF_CONDUCT.md (Contributor Covenant 3.0), TRADEMARKS.md and GOVERNANCE.md.

**P1: desktop v1 release**

6. Apple Developer ID signing ($99/yr) and SignPath for Windows. Publish signed SHA-256 checksums, GitHub attestations and an SPDX SBOM per installer.
7. Issue forms and a PR template. Per-PR release notes. Dependabot or Renovate.
8. A synthetic demo business file, plus offline docs bundled in the app.
9. Document the MCP tool schemas as the versioned extension API.

**P2: after v1**

10. Extract i18n to JSON and open Weblate (Libre plan).
11. OpenSSF Best Practices Passing, then Silver.
12. FUNDING.yml and Open Collective. Decide on an EUTM filing. Revisit the CRA if anything gets sold.

Interim, independent of the offline move: the live app and lmkorvin.com use Lordicon free icons without the required "Animated icons by Lordicon.com" credit.
