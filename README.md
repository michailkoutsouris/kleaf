# kleaf

kleaf is an open-source desktop ERP for shops, workshops, rentals and
service businesses. It covers customers, inventory, purchasing, sales documents,
appointments, staff, vehicles, repairs and reporting. You can run it on macOS,
Windows and Linux without an account.

Business records stay in an encrypted file on your computer. An optional
update check connects to GitHub Releases. [How updates work](docs/updates.md)

## Downloads

kleaf 1.0 is a beta.

- **Windows:** [get it from the Microsoft Store](https://apps.microsoft.com/detail/9PHGLJLS0G7V).
  The Store signs it and keeps it up to date
  ([docs/microsoft-store.md](docs/microsoft-store.md)).
- **macOS and Linux:** [download it from GitHub](https://github.com/michailkoutsouris/kleaf/releases).
  The macOS app is unsigned. An unsigned Windows installer, which does not
  update itself, is there as well.
- Or [build from source](CONTRIBUTING.md).

See [security support](SECURITY.md#supported-versions) for the status of
beta builds.

## Project structure

The Electron desktop app serves a React interface from `src/`. The local
service in `service/src/` stores records in an encrypted SQLite business file.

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
- [docs/discreet-mode.md](docs/discreet-mode.md): hiding amounts on screen, what stays closed while it is on, and what it does not protect.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md): the Contributor Covenant 3.0.
- [GOVERNANCE.md](GOVERNANCE.md): who decides and how maintainers are added.
- [TRADEMARKS.md](TRADEMARKS.md): modified builds must use another name.
- [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md): the licences of everything bundled.
- [docs/redistribution-review.md](docs/redistribution-review.md): the source and licence of every bundled asset and dataset.

## Licence

kleaf is free software: you can redistribute it and/or modify it under the
terms of the GNU Affero General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. See `LICENSE`.

Bundled fonts, datasets and packages keep their own licences, listed in
`THIRD-PARTY-NOTICES.md`; `REUSE.toml` and `LICENSES/` record the licence of
every file. The kleaf name and logo are not licensed for use by modified
versions: see `TRADEMARKS.md`.
