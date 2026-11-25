# LM Korvin

LM Korvin is becoming an open-source, fully offline desktop ERP for small
businesses: shops, workshops, rentals and service businesses. It covers
customers, suppliers, catalog and stock, purchasing, sales documents,
appointments, staff, vehicles and repairs, and reports.

There is no account and no online service. Each business keeps its records in an
encrypted business file on its own computer, with backups that open only with the
passphrase or a printed recovery key. The one network request is the update
check against the project's GitHub Releases, which sends no business data and
can be turned off ([docs/updates.md](docs/updates.md)).

## Status

Work in progress. This repository was seeded from the code of a hosted web
version, which has been retired. The v1 spec (issue #1) turns it into an
Electron desktop app for macOS, Windows and Linux over an encrypted SQLite
business file, porting one module at a time. Until a module is ported, its
web-era code (a React SPA in `src/` and Hono API handlers in `worker/src`) is
the working reference. There is no release yet.

- `GLOSSARY.md`: the domain language.
- `docs/adr/`: the decisions so far (desktop shell, encrypted SQLite, licence).
- `docs/offline-desktop-plan.md` and `docs/offline-research/`: the plan and its evidence.
- `docs/open-with-sqlcipher.md`: reading your own business file with standard SQLCipher tools.

## Develop

You need Git, [Bun](https://bun.sh) and Node.js. No accounts, service or API
keys are needed. The [contributor guide](CONTRIBUTING.md) has the quickstart
(clone, install, run the app, run the tests), the other commands and how to
sign off commits for the
[Developer Certificate of Origin](https://developercertificate.org/): CI
rejects pull requests with an unsigned commit.
[docs/offline-build.md](docs/offline-build.md) builds everything with no
network access. Coding agents and humans follow the same rules, in `AGENTS.md`.

## Project policies

- [CONTRIBUTING.md](CONTRIBUTING.md): how to contribute, the quickstart and DCO sign-off.
- [SECURITY.md](SECURITY.md): report a vulnerability privately; supported versions.
- [docs/encryption-threat-model.md](docs/encryption-threat-model.md): what encryption of the business file does and does not protect against.
- [docs/updates.md](docs/updates.md): the automatic update check, what it reveals and how to turn it off.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md): the Contributor Covenant 3.0.
- [GOVERNANCE.md](GOVERNANCE.md): who decides and how maintainers are added.
- [TRADEMARKS.md](TRADEMARKS.md): modified builds must use another name.
- [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md): the licences of everything bundled.
- [docs/redistribution-review.md](docs/redistribution-review.md): the source and licence of every bundled asset and dataset.

## Licence

LM Korvin is free software: you can redistribute it and/or modify it under the
terms of the GNU Affero General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. See `LICENSE`.

Bundled fonts, datasets and packages keep their own licences, listed in
`THIRD-PARTY-NOTICES.md`; `REUSE.toml` and `LICENSES/` record the licence of
every file. The LM Korvin name and logo are not licensed for use by modified
versions: see `TRADEMARKS.md`.
