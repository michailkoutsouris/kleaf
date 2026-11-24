# AGPL-3.0-or-later instead of MIT

The open-source desktop edition is licensed AGPL-3.0-or-later, with DCO sign-off and no CLA. The repository was MIT, but it was private and had a single human author, so the licence could still change before the first public release. We chose AGPL because it requires published source both when someone rebrands and sells the app and when someone hosts the planned localhost web view as a service. GPL-3.0 covers only the first case, and MIT covers neither. AI agents that connect over MCP remain separate programs and are not covered by the licence. Copyleft does not stop rebranding, so TRADEMARKS.md requires modified builds to rename.

## Considered options

- **MIT:** maximum reuse, but closed forks and closed re-hosting are allowed.
- **GPL-3.0:** the fallback if the browser view is ever dropped.
- **Source-available licences (BSL, FSL, ELv2):** these are not OSI open source and would rule out free Windows signing through SignPath Foundation.

Evidence: [open-source readiness](../offline-research/open-source-readiness.md).
