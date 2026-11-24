# LM Korvin

LM Korvin is becoming an open-source, fully offline desktop ERP for small
businesses: shops, workshops, rentals and service businesses. It covers
customers, suppliers, catalog and stock, purchasing, sales documents,
appointments, staff, vehicles and repairs, and reports.

There is no account and no online service. Each business keeps its records in an
encrypted business file on its own computer, with backups that open only with the
passphrase or a printed recovery key.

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

You need [Bun](https://bun.sh). No accounts or API keys are needed.

```sh
bun install
bun run desktop         # build and start the desktop app from source
bun run test:frontend   # vitest
bun run test:desktop    # drive the desktop app with Playwright
bun run lint
bun run build
```

Coding agents and humans follow the same rules, in `AGENTS.md`.

## Contributing

Every commit needs a [Developer Certificate of Origin](https://developercertificate.org/)
sign-off: commit with `git commit -s`. CI rejects pull requests with an unsigned
commit.

## Licence

LM Korvin is free software: you can redistribute it and/or modify it under the
terms of the GNU Affero General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. See `LICENSE`.

The bundled fonts are under the SIL Open Font License 1.1 (`public/fonts/OFL.txt`).
The LM Korvin name and logo are not licensed for use by modified versions.
