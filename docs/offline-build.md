# Build LM Korvin offline

LM Korvin builds with no network access once its dependencies are fetched. No
account, API key or online service is involved at any step. This guide lists
what you need, how to fetch the dependencies once, and how to build every
package the repository produces from then on, offline. CI checks it: the
`Offline build` job fetches the dependencies as below, cuts the network off,
then installs from the cache with `--offline` and runs `bun run build` and
`bun run desktop:build`.

## What the repository builds today

| Package | Command | Output |
| --- | --- | --- |
| The app's interface (a single-page app) | `bun run build` | `dist/` |
| The desktop app from source: the interface, the Electron shell and the local service | `bun run desktop:build` | `dist/`, `desktop/build/` and `worker/build/desktop/` |

`bun run desktop` builds the desktop app the same way and starts it with
Electron. `bun run desktop:package` builds the unsigned dmg, NSIS, MSI,
AppImage, deb and rpm installers for the current operating system into
`desktop/build/release/` (ticket #12). This guide and the `Offline build` job
do not cover it yet: electron-builder fetches its packaging tools on first
use, and its offline steps still have to be added here. Signed checksums, the
SBOM and build attestations arrive with ticket #66, which adds its own offline
steps to this guide when it lands.

## Prerequisites

- macOS 13 or later, Windows 10 or 11, or Linux, on x64 or arm64.
- [Git](https://git-scm.com/).
- [Bun](https://bun.sh) 1.4.5 or later (CI uses 1.4.5).
- [Node.js](https://nodejs.org/) 22.14 or later. The build scripts run on it,
  and so do the local service tests, because the encrypted SQLite module needs
  Node-API 10.
- About 3 GB of disk space for the repository, its dependencies and the
  Electron download.

- On macOS and Linux, a C compiler as `cc` (the Xcode Command Line Tools on
  macOS, gcc or clang on Linux). It builds the local connector's two small
  native parts from `worker/native/` (ADR-0005): the MCP bridge `lmk-mcp` and
  the addon that checks a connecting peer's OS user. They need only the C
  library and the Node-API headers (`node-api-headers`, a worker dependency).

Nothing else: no Python or other native toolchain. The encrypted SQLite
module (`better-sqlite3-multiple-ciphers`) ships prebuilt for every supported
operating system and architecture inside its npm package.

## Fetch the dependencies once

With network access:

```sh
git clone https://github.com/michailkoutsouris/lm-korvin.git
cd lm-korvin
bun install --frozen-lockfile
bun install --cwd worker --frozen-lockfile
node node_modules/electron/install.js
```

The last line downloads the Electron binary for this computer into
`node_modules/electron/dist/` and into Electron's download cache. From here on
the repository folder holds everything the build needs.

### Moving to a computer with no network

Either copy the whole repository folder, `node_modules/` included, or fetch on
a computer with the **same operating system and CPU architecture** and copy two
caches:

- Bun's package cache: the folder `bun pm cache` prints
  (`~/.bun/install/cache` by default).
- Electron's download cache: `~/Library/Caches/electron` on macOS,
  `~/.cache/electron` on Linux, `%LOCALAPPDATA%\electron\Cache` on Windows (or
  the folder in `electron_config_cache` if you set it).

Some packages, such as esbuild and the SQLite module's prebuilds, differ per
operating system and architecture, which is why the caches only fit a computer
like the one that filled them. Then, on the offline computer:

```sh
bun install --frozen-lockfile --offline
bun install --cwd worker --frozen-lockfile --offline
node node_modules/electron/install.js
```

`--offline` makes Bun install only from its cache and fail instead of reaching
the network. The Electron installer finds its download in the cache.

## Build without network access

```sh
bun run build            # the interface, into dist/
bun run desktop:build    # the desktop app from source
bun run desktop          # build it and start it
```

The tests need no network either:

```sh
bun run test:frontend
bun run --cwd worker test:local
bun run test:desktop
```

If a step tries to reach the network, that is a bug: please open an issue
with the step and its output.
