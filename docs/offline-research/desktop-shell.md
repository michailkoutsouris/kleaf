# Desktop shell: which runtime packages the offline ERP

> Fact-checked 2026-11-24: (1) Bun #49082 only rejects addon paths ending in `better_sqlite3.node` (locally compiled builds); the npm prebuilds pass, and `better-sqlite3-multiple-ciphers` 13.2.0 ships its prebuilds as `prebuilds/<platform>-<arch>.node` linking only system libraries, so "Bun is blocked on encryption" was overstated and is now "unproven, untested". (2) "Windows 7+ with WebView2" is Tauri's wording; Microsoft ended WebView2 Runtime support for Windows 7/8/8.1 at v109 (January 2023).

Research note, 2026-11-24. It answers one question from `docs/offline-desktop-plan.md:23`: which desktop shell should host the existing React/Vite SPA together with the TypeScript (Hono + Drizzle) handlers. Web facts link to primary sources (official docs, source repos, release pages) as read on 2026-11-24. Code facts cite `path:line`. Sizes of other projects' installers come from their GitHub release assets.

**Summary**
1. **Recommendation: Electron** (current major 45, Chromium M156, Node 24.22). Run the Hono handlers in an Electron `utilityProcess` with `better-sqlite3-multiple-ciphers`, a Node-API SQLite binding with built-in encryption. Actual Budget ships this same shape today.
2. **Tauri v2 with a Bun sidecar has no proven encryption path today.** `bun:sqlite` cannot load a custom SQLite on Windows or Linux, so encryption needs a Node-API addon. Bun 1.4.4 refuses any addon whose path ends in `better_sqlite3.node` (open issue); that hits locally compiled builds, not the npm prebuilds. Compiled executables extract `.node` addons alone to a temp path, which breaks addons with sibling libraries. The cipher prebuilds avoid both traps on paper, but nobody has tested them under Bun.
3. **Tauri's size advantage disappears in an offline Windows install.** Bundling the offline WebView2 installer adds about 127 MB. On Linux, the WebKitGTK workaround for NVIDIA blank windows disables `backdrop-filter`. Our DataTable glass depends on that property, and its CSS fallback does not trigger in that case.
4. **Electrobun 2.0.7** is the only shell that runs Bun in-process. Officially it supports only Windows 11+, macOS 14+ and Ubuntu 24.04+. Its pipeline does no Windows signing and builds no deb/rpm/AppImage. The single maintainer promises no issue or PR review.
5. **The cost of Electron:** installers of about 110–150 MB, and a Chromium release we must re-ship by hand at least every 8–24 weeks. A Rust rewrite (42k lines), Wails (Go) and Neutralino do not reuse the backend.

---

## 1. What the shell must host (repo facts)

| Need | Evidence |
|---|---|
| Reuse about 42,100 lines of handler TypeScript (non-test `.ts` under `worker/src`, `wc -l`). The handlers already load outside workerd and use Web-standard APIs with no `node:` imports. | `docs/offline-research/backend-runtime-and-db-dialect.md:6,24` |
| Run a local Bun **or Node** process; whichever is chosen still needs an async-capable transaction wrapper for SQLite | `docs/offline-research/backend-runtime-and-db-dialect.md:9-10` |
| PDFs are rendered in JS by `@react-pdf/renderer`, so PDF output does not depend on the shell | `src/components/invoicing/VercelLightInvoicePdf.tsx:667`, `src/components/reports/ReportPdf.tsx:136` |
| Files are saved through `blob:` anchor downloads at 6 sites. The app has no `window.print()` call (grep). | `src/lib/csv-export.ts:44-50`, `src/components/reports/ReportPdf.tsx:137-142`, `src/components/invoicing/VercelLightInvoicePdf.tsx:691-696`, `src/components/DataManagement.tsx:176`, `src/lib/storage.ts:1859`, `src/lib/calendar-export.ts:161` |
| Camera barcode scanning uses `getUserMedia`, so the shell must grant camera permission | `src/components/inventory/BarcodeScanButton.tsx:164-169` |
| The pinned DataTable column is translucent and relies on `backdrop-filter`. The opaque fallback fires only when the property is *unsupported*. | `src/index.css:1384-1385`, `src/index.css:1426-1433` |
| MCP is a stdio bridge to the app over a per-user socket or pipe | `docs/offline-research/local-mcp-and-localhost-ui.md:9` |

## 2. Options at a glance

| | **Electron** | **Tauri v2 + Bun/Node sidecar** | **Tauri v2, backend in Rust** | **Electrobun 2.x** |
|---|---|---|---|---|
| Latest (date) | 45.0.0 stable 2026-10-20, Chromium M156, Node v24.22.0 ([schedule](https://releases.electronjs.org/schedule)) | tauri 2.12.7, 2026-11-18 ([releases](https://github.com/tauri-apps/tauri/releases)); Bun 1.4.5, 2026-11-19 ([releases](https://github.com/oven-sh/bun/releases)) | same Tauri | v2.0.7, 2026-11-20 ([releases](https://github.com/blackboardsh/electrobun/releases)) |
| Where the TS backend runs | Node `utilityProcess`, talking over MessagePorts ([docs](https://www.electronjs.org/docs/latest/api/utility-process)) | Separate executable (`externalBin`) spawned by the shell plugin; transport is stdio, localhost or a socket ([sidecar](https://v2.tauri.app/develop/sidecar/), [Node guide](https://v2.tauri.app/learn/sidecar-nodejs/)) | Rewritten (42k lines) | In-process: Bun is the main process, with typed RPC to the webview ([compat](https://github.com/blackboardsh/electrobun/blob/main/docs/src/content/docs/electrobun/guides/compatability.mdx#L27-L34)) |
| Renderer | Bundled Chromium | WebView2 / WKWebView / WebKitGTK | same | Same system webviews; CEF optional ([compat](https://github.com/blackboardsh/electrobun/blob/main/docs/src/content/docs/electrobun/guides/compatability.mdx#L47-L59)) |
| OS floor | macOS 13+, Windows 10+, current Linux distros ([README](https://github.com/electron/electron/blob/main/README.md#platform-support)) | Tauri says Windows 7+ ([webview versions](https://v2.tauri.app/reference/webview-versions/)), but WebView2 Runtime 109 (January 2023) was the last for Windows 7/8/8.1 ([Microsoft](https://blogs.windows.com/msedgedev/2022/12/09/microsoft-edge-and-webview2-ending-support-for-windows-7-and-windows-8-8-1/)), so Windows 10+ in practice; Linux needs webkit2gtk-4.1 ([prereqs](https://v2.tauri.app/start/prerequisites/)) | same | Official: macOS 14+, **Windows 11+**, Ubuntu 24.04+; other distros "Community" ([README](https://github.com/blackboardsh/electrobun#platform-support)) |
| SQLCipher-class encryption | `better-sqlite3-multiple-ciphers` 13.2.0 (2026-11-16): Node-API (`NAPI_VERSION=10`), prebuilds shipped in the npm package, SQLite3MultipleCiphers 2.7.1 ([README](https://github.com/m4heshd/better-sqlite3-multiple-ciphers#current-versions), [binding.gyp](https://github.com/m4heshd/better-sqlite3-multiple-ciphers/blob/master/binding.gyp#L21), [package.json](https://github.com/m4heshd/better-sqlite3-multiple-ciphers/blob/master/package.json#L34)) | **Unproven in Bun** (see §3.2). Node SEA can load addons only by writing them to a temp file first ([SEA docs](https://nodejs.org/api/single-executable-applications.html)). | `rusqlite` 0.43 `bundled-sqlcipher` feature ([Cargo.toml](https://github.com/rusqlite/rusqlite/blob/master/Cargo.toml#L57)) | Same Bun limits as the sidecar column |
| Typical installer | 117–145 MB (Actual, Bruno; §5) | 44 MB Windows / 66 MB dmg / 81 MB deb (Yaak). Add the sidecar: about 58 MB (trivial `bun build --compile`, Bun 1.3.10 darwin-arm64, measured locally). Add 127 MB for offline WebView2. | Same, without the sidecar | Self-extracting zstd bundles; no measured figure published |
| Maturity | 124k stars; 3 supported majors, new major every 8 weeks ([timelines](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)) | 113k stars; v2 is stable, v3 is in alpha | same | 13.1k stars, repo created 2024-02-28; "no expectation that I will review, respond to, or merge" ([README](https://github.com/blackboardsh/electrobun)) |

**Not shortlisted.** Wails v3.0.0 (2026-10-26) uses a Go backend ([releases](https://github.com/wailsapp/wails/releases)). The TS handlers would need a rewrite or a sidecar, which brings back Tauri's problems without Tauri's capability system. Neutralino v6.10.0 (2026-10-06) runs backend "extensions" as separate processes that connect to `ws://localhost:{port}` with tokens passed on stdin ([extensions](https://neutralino.js.org/docs/how-to/extensions-overview/)). That is a sidecar plus a loopback socket and token handling we would have to secure ourselves.

## 3. Per-shell findings

### 3.1 Electron
- **Backend placement.** `utilityProcess.fork` launches a Node child through Chromium's Services API. The parent passes `MessagePortMain` objects to it, and stdin is unsupported ([docs](https://www.electronjs.org/docs/latest/api/utility-process)). Actual Budget runs its server this way: [`utilityProcess.fork`](https://github.com/actualbudget/actual/blob/master/packages/desktop-electron/index.ts#L334), [`registerSchemesAsPrivileged`](https://github.com/actualbudget/actual/blob/master/packages/desktop-electron/index.ts#L62), [`protocol.handle('app')`](https://github.com/actualbudget/actual/blob/master/packages/desktop-electron/index.ts#L642).
- **Security defaults.** `nodeIntegration` has been off since 5.0, `contextIsolation` on since 12.0 and the sandbox on since 20.0. The checklist recommends a CSP with `script-src 'self'` and serving pages from a custom protocol instead of `file://` ([security](https://www.electronjs.org/docs/latest/tutorial/security)). Fuses can disable `runAsNode`, `nodeOptions`, `nodeCliInspect` and `grantFileProtocolExtraPrivileges`. ASAR integrity validation works on macOS and Windows only ([fuses](https://www.electronjs.org/docs/latest/tutorial/fuses)). There is no capability ACL like Tauri's; the `contextBridge` surface is the boundary we have to keep narrow.
- **Native modules.** Modules must be rebuilt for Electron's ABI with `@electron/rebuild` ([docs](https://www.electronjs.org/docs/latest/tutorial/using-native-node-modules)). better-sqlite3 moved to Node-API in 13.0.0 (2026-07-21), "so prebuilt binaries should theoretically work across different versions of Node.js and Electron" ([release](https://github.com/WiseLibs/better-sqlite3/releases/tag/v13.0.0)).
- **Packaging.** electron-builder targets AppImage, deb, rpm, snap, single-file Flatpak bundles and pacman (beta) ([linux](https://www.electron.build/docs/linux/), [targets](https://www.electron.build/docs/targets/)). Bruno ships NSIS `.exe` and `.msi` side by side ([v4.3.0](https://github.com/usebruno/bruno/releases/tag/v4.3.0)). macOS signing and notarization use `@electron/osx-sign` and `@electron/notarize`. On Windows, Electron points to Azure Artifact Signing ("cheapest… gets rid of SmartScreen warnings", available only in some countries) or to EV certificates on FIPS hardware ([code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing)).
- **Windows offline.** Chromium ships inside the app, so the install has no runtime prerequisite.
- **Updates.** `autoUpdater` can read release metadata from static storage, and its `url` "supports the file:// protocol" for local updates ([updates](https://www.electronjs.org/docs/latest/tutorial/updates)). A plain manual reinstall also works. Squirrel.Mac requires a signed app ([code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing)).
- **Printing, PDF, downloads.** `webContents.print({silent, deviceName})`, `printToPDF()` and `getPrintersAsync()` are available ([webContents](https://www.electronjs.org/docs/latest/api/web-contents)). When `setSavePath` is not called, a `blob:` download gets the default save dialog ([DownloadItem](https://www.electronjs.org/docs/latest/api/download-item)), so our 6 anchor-download sites work unchanged.
- **Accessibility.** The Chromium accessibility tree switches on automatically when assistive technology is present, and `app.setAccessibilitySupportEnabled` can force it ([a11y](https://www.electronjs.org/docs/latest/tutorial/accessibility)).
- **Device unlock (accepted decision 2).** `safeStorage` uses Keychain on macOS and DPAPI on Windows. DPAPI protects against other users but "not from other apps running in the same userspace". On Linux it uses kwallet or libsecret, and **falls back to a hardcoded password** (`basic_text`) when neither is present ([safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)).
- **Offline hygiene.** On Windows and Linux, the spellchecker downloads hunspell dictionaries "from a Google CDN by default" ([spellchecker](https://www.electronjs.org/docs/latest/tutorial/spellchecker)). This must be disabled or re-pointed, and the plan's blocked-network qualification (`docs/offline-desktop-plan.md:37`) should catch it.
- **Cadence cost.** Only the latest three majors are supported, and a new one ships every 8 weeks ([timelines](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)). Electron 45's tentative EOL is 2027-04-27 ([schedule](https://releases.electronjs.org/schedule)). Because updates are manual, each user's Chromium is only as fresh as their last install. Frappe Books is the open-source accounting precedent, and it still pins Electron 22.3.27 ([package.json](https://github.com/frappe/books/blob/master/package.json#L61)).

### 3.2 Tauri v2 + TypeScript sidecar
- **Mechanics.** `bundle.externalBin` requires one binary per target triple, and it must be allowed with `shell:allow-execute` or `shell:allow-spawn` (optionally with argument validators) ([sidecar](https://v2.tauri.app/develop/sidecar/)). The official Node guide uses `@yao-pkg/pkg`, not SEA or Bun, and warns that for long-lived processes "consider using alternative inter-process communication systems" ([guide](https://v2.tauri.app/learn/sidecar-nodejs/)).
- **Bun as the sidecar.** Supported targets are linux x64/arm64 (glibc and musl), windows x64/arm64 and darwin x64/arm64. Windows icon and metadata flags cannot be set when cross-compiling. macOS signing needs entitlements including `com.apple.security.cs.allow-jit`. "Embedded files are read-only." ([executables](https://bun.com/docs/compiler/executables))
- **Encryption in Bun (unproven).** `Database.setCustomSQLite` "does nothing and returns false" outside macOS, because SQLite is statically linked there ([bun:sqlite](https://bun.com/docs/runtime/sqlite)), so encryption needs a Node-API addon. `process.dlopen` rejects any path ending in `better_sqlite3.node`, a check left over from the old V8 build: [oven-sh/bun#49082](https://github.com/oven-sh/bun/issues/49082), open since 2026-11-16, with the fix [PR #47648](https://github.com/oven-sh/bun/pull/47648) open. The reporter hit it with a *locally rebuilt* binary; the same bytes under another file name, and the npm tarball's Linux prebuild, load fine. `better-sqlite3-multiple-ciphers` 13.2.0 loads `build/Release/better_sqlite3.node` only if one was compiled, else `prebuilds/<platform>-<arch>.node` (`lib/binding.js` in the npm tarball), so the default install avoids the check. An embedded addon in a compiled executable is extracted alone to a temp path, so *sibling shared libraries* are not found ([oven-sh/bun#44063](https://github.com/oven-sh/bun/issues/44063), open). The cipher prebuilds link only system libraries (libc/libstdc++/libSystem, checked with `otool -L` and `strings`), so that bug should not bite either. Nobody has run them under Bun yet.
- **Node SEA instead.** Stability 1.1 ("Active development"), with `--build-sea` added in v25.5.0. Native addons must be written to `os.tmpdir()` and loaded with `process.dlopen`. CI tests macOS on arm64 only ([SEA](https://nodejs.org/api/single-executable-applications.html)).
- **Windows offline.** WebView2 install modes: `downloadBootstrapper` (0 MB, internet required), `embedBootstrapper` (~1.8 MB, internet required), `offlineInstaller` (~127 MB, offline), `fixedVersion` (~180 MB, offline). MSI builds only on Windows; NSIS can be cross-built ([windows installer](https://v2.tauri.app/distribute/windows-installer/)). Microsoft: "The vast majority of Windows 10 devices have the WebView2 Runtime installed already… A small number of Windows 10 devices don't". Fixed Version is "over 250 MB", and from v120 on Windows 10 it needs `icacls` grants on the user's machine ([distribution](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)). WebView2 on Windows 10 22H2 keeps receiving updates "until at least October 2028" ([Edge lifecycle](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-support-lifecycle)).
- **Linux.**
  - AppImage grows "to 70+ MB". Build on the oldest supported distro (Ubuntu 22.04 / Debian 12) to avoid glibc errors ([AppImage](https://v2.tauri.app/distribute/appimage/)). Yaak's Tauri AppImage is 147 MB, about the size of Electron's.
  - The Flatpak build repackages the `.deb` on GNOME runtime 51 and suggests `WEBKIT_DISABLE_COMPOSITING_MODE=1` for black webviews on Wayland ([Flatpak](https://v2.tauri.app/distribute/flatpak/)).
  - NVIDIA: "WebKitGTK and the graphics driver disagree", producing blank or white windows. The fix, `WEBKIT_DISABLE_DMABUF_RENDERER`, costs "the faster rendering path" ([linux graphics](https://v2.tauri.app/develop/debug/linux-graphics/)).
  - With that workaround, `backdrop-filter: blur()` stops rendering. A WebKitGTK developer on the bug: blur "is not expected to work with dmabuf renderer disabled" ([WebKit #303811](https://bugs.webkit.org/show_bug.cgi?id=303811), WebKitGTK 2.50.3). Our `@supports` fallback would not fire (`src/index.css:1429-1431`), so the pinned column would show the cells underneath sharp.
  - A wry maintainer calls WebKitGTK performance "probably the main drawback of Tauri" ([wry discussion #1014](https://github.com/tauri-apps/wry/discussions/1014)). Yaak, a Tauri app, ships a separate `yaak-cef` Linux package ([release](https://github.com/mountain-loop/yaak/releases/tag/v2026.10.0-beta.2)).
- **Printing and downloads.**
  - On macOS, Tauri replaces `window.print` with an IPC call ([plugin.rs](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri/src/webview/plugin.rs#L198-L201), [print.js](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri/src/webview/scripts/print.js#L5-L7)). The call needs `core:webview:allow-print`, which the default webview permission set does not include ([reference](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri/permissions/webview/autogenerated/reference.md)).
  - `blob:` anchor downloads do nothing on macOS ([tauri#6171](https://github.com/tauri-apps/tauri/issues/6171), [tauri#8452](https://github.com/tauri-apps/tauri/issues/8452)). All 6 download sites would need a native save path.
- **Security model.** The best of the options: capabilities, permissions and scopes gate every IPC command, and an isolation pattern is available ([security](https://v2.tauri.app/security/)). The sidecar's own HTTP or socket surface sits outside that ACL, though.
- **Tauri 3 + CEF** would fix the Linux engine, but it is alpha: tauri 3.0.0-alpha.6 and runtime-cef alpha.7, both 2026-11-06 ([releases](https://github.com/tauri-apps/tauri/releases)). It adds "hundreds of megabytes", and **Windows renderers run unsandboxed** ([CEF docs](https://v3.tauri.app/develop/cef/)).

### 3.3 Tauri v2 with the backend rewritten in Rust
This option has the strongest local stack: `rusqlite` `bundled-sqlcipher` ([Cargo.toml](https://github.com/rusqlite/rusqlite/blob/master/Cargo.toml#L57)) and the capability ACL with no sidecar. It throws away the reuse premise. We would re-implement about 42k lines of handlers, the idempotency executor and the 71 handler test scripts (`docs/offline-research/backend-runtime-and-db-dialect.md:6`), and every WebKitGTK and WebView2 issue in §3.2 still applies.

### 3.4 Electrobun 2.x
- **Strengths.** Bun is the main process, with typed RPC to isolated views ([what-is](https://github.com/blackboardsh/electrobun/blob/main/docs/src/content/docs/electrobun/guides/what-is-electrobun.mdx#L55-L61)). Patch-based updates come from static storage.
- **Gaps for us.**
  - "Windows release signing is not currently part of Hutch's packaging pipeline" ([code-signing](https://github.com/blackboardsh/electrobun/blob/main/docs/src/content/docs/electrobun/guides/code-signing.mdx#L11)).
  - Artifacts are a dmg, a Windows `Setup.zip` and a Linux `Setup.tar.gz`, with no MSI, deb, rpm or AppImage ([bundling](https://github.com/blackboardsh/electrobun/blob/main/docs/src/content/docs/electrobun/guides/bundling-and-distribution.mdx#L100-L135)).
  - The release host for updates "must use HTTPS" ([bundling](https://github.com/blackboardsh/electrobun/blob/main/docs/src/content/docs/electrobun/guides/bundling-and-distribution.mdx#L177)).
  - Windows 10 is not officially supported.
  - It inherits the `bun:sqlite` limit and the untested Bun addon path from §3.2, and Linux still needs WebKitGTK 4.1 even with CEF bundled.

## 4. Cross-cutting comparison

| Criterion | Electron | Tauri v2 + sidecar | Electrobun |
|---|---|---|---|
| Same engine on all 3 OSes (our CSS: backdrop-filter, sticky glass) | Yes | No (3 engines, WebKitGTK weakest) | No unless CEF |
| Fully offline Windows 10 install | Yes, nothing extra | Yes with +127 MB `offlineInstaller` | Not officially supported |
| SQLCipher-class binding that works today | Yes (Node-API, prebuilt) | Unproven in Bun (prebuilds avoid #49082/#44063, untested); via temp-file `dlopen` in Node SEA | Unproven in Bun |
| Unchanged `blob:` downloads | Yes | No (macOS) | Untested |
| Native installers (MSI/NSIS, dmg+notarize, deb/rpm/AppImage) | All | All | dmg only, plus zip/tar.gz |
| Accessibility | Chromium on every OS | WebKitGTK/Orca unverified; third-party reports of Orca crashes and silent live regions on 2.54.1 ([example](https://github.com/Runic-Artifex/runic-sdk/issues/318)), not checked against WebKit's tracker | as Tauri |
| IPC permission model | contextIsolation + sandbox + our narrow preload API | Capability ACL (best), but the sidecar sits outside it | Typed RPC |
| Manual/offline updates | Reinstall, or `file://` feed | Reinstall (updater needs TLS endpoints and mandatory signatures ([updater](https://v2.tauri.app/plugin/updater/))) | Reinstall |
| Security patch burden | We re-ship Chromium | OS patches the webview (except fixedVersion) | OS webview |

## 5. Precedents (stack verified in source, 2026-11-24)

| Project | Shell / DB | Installer sizes (latest release) |
|---|---|---|
| Actual Budget v26.11.0 (2026-11-02): local-first budgeting | Electron 43.8.1 + electron-builder 26.18.0, better-sqlite3 ^13.0.3, server in a utility process ([package.json](https://github.com/actualbudget/actual/blob/master/packages/desktop-electron/package.json#L22-L34)) | exe 122 MB, dmg 139 MB (arm64), AppImage 145 MB ([release](https://github.com/actualbudget/actual/releases/tag/v26.11.0)) |
| Frappe Books v0.36.0 (2025-11-06): open-source desktop accounting | Electron 22.3.27, better-sqlite3 ^9.2.2, knex ([package.json](https://github.com/frappe/books/blob/master/package.json#L26-L61)) | n/a |
| Joplin 3.7.24 (2026-11-19) | Electron 42.11.18, sqlite3 5.1.6 ([package.json](https://github.com/laurent22/joplin/blob/dev/packages/app-desktop/package.json#L193-L249)) | exe 351 MB, dmg 199 MB |
| Logseq | Electron 42.11.16 ([resources/package.json](https://github.com/logseq/logseq/blob/master/resources/package.json#L55)), better-sqlite3 ^12.9.0 ([package.json](https://github.com/logseq/logseq/blob/master/package.json#L28)) | n/a |
| Bruno v4.3.0 (2026-10-22) | Electron ~43.8.4 ([package.json](https://github.com/usebruno/bruno/blob/main/packages/bruno-electron/package.json#L94)) | exe 117 MB, msi 128 MB, deb 100 MB, dmg 166 MB |
| Yaak 2026.10.0-beta.2: Bruno-class tool on Tauri | Tauri (`crates-tauri/`), plus a separate CEF Linux build | setup.exe 44 MB, dmg 66 MB, deb 81 MB, AppImage 147 MB, `yaak-cef` deb 204 MB ([release](https://github.com/mountain-loop/yaak/releases/tag/v2026.10.0-beta.2)) |
| AppFlowy | Flutter + Rust (`frontend/appflowy_flutter`, `frontend/rust-lib`) ([repo](https://github.com/AppFlowy-IO/AppFlowy/tree/main/frontend)) | n/a |

Local-first apps with a JS backend and SQLite (Actual, Logseq, Joplin, Frappe Books) all chose Electron. The Tauri precedents (Yaak, GitButler `crates/gitbutler-tauri`) have Rust backends.

## 6. Recommendation

**Electron, on the latest supported major, packaged with electron-builder.**
1. **Processes.**
   - The renderer is sandboxed, with context isolation and a CSP of `script-src 'self'`.
   - The SPA is served from `app://` through `protocol.handle`. Requests to `/api/rpc/*` are forwarded to the utility process, so `src/lib/rpc-client.ts` and every `useRpcQuery` stay unchanged and no TCP port is opened in v1.
   - The utility process owns Hono, Drizzle, `better-sqlite3-multiple-ciphers` and the data key. It is the plan's "one local service" (`docs/offline-desktop-plan.md:23`). It also serves the MCP socket or pipe and, after v1, the loopback browser view.
2. **Hardening.**
   - Flip fuses: `runAsNode`, `nodeOptions` and `nodeCliInspect` off; `onlyLoadAppFromAsar` and `embeddedAsarIntegrityValidation` on.
   - Deny every permission except camera.
   - Disable or re-point the spellchecker download.
   - Block every non-`app:` request in `session.webRequest`.
3. **Runtime.** Production runs Node 24 in the utility process. Bun stays the dev and test runner. Add a CI job that runs the handler scripts under Node, since the handlers are Web-standard (`docs/offline-research/backend-runtime-and-db-dialect.md:6`).
4. **Releases.** Ship signed NSIS + MSI, a notarized dmg, and AppImage + deb + rpm. Updates are manual reinstalls, with one release per Electron major at least, so users never fall more than one support window behind.
5. **Re-evaluate later.** Look again at Tauri only if installer size becomes a hard requirement *and* Tauri 3's CEF runtime is stable and sandboxed on Windows. Even then the size gap mostly closes, because CEF adds "hundreds of megabytes".

**What would change this.** A spike showing the `better-sqlite3-multiple-ciphers` prebuilds load under Bun (including from a `--compile` binary) would make Electrobun or a Tauri + Bun sidecar *possible*, but neither fixes WebKitGTK, Windows 10 support or Electrobun's packaging gaps.

## 7. Open items for the spike
- Confirm that the `better-sqlite3-multiple-ciphers` prebuilds load in Electron 45 on win-arm64 and linux-arm64. The v13.2.0 GitHub release has no assets, so the prebuilds live only in the npm tarball. That tarball (published 2026-11-16) holds 8: darwin/linux/linuxmusl/win32 × x64/arm64.
- Spike: load those prebuilds under Bun 1.4.5, both from `node_modules` and from a `bun build --compile` binary, before treating the Bun routes as viable or dead.
- Decide the MCP bridge binary: a Bun-compiled stdio↔socket pipe needs no addons but weighs about 58 MB; a Node SEA or a tiny native binary are the alternatives. With `runAsNode` disabled, the Electron binary itself cannot be the bridge.
- Check that `safeStorage` reports a backend other than `basic_text` before offering device unlock on Linux.
- Choose a Windows signing route for an open-source project (Azure Artifact Signing country limits, or an EV/OV HSM). Unsigned builds hit SmartScreen and Smart App Control ([Tauri signing notes](https://v2.tauri.app/distribute/sign/windows/)).
- Test Chromium print preview, the PDF viewer and camera permission with the network blocked on all three OSes. This is part of the plan's first-milestone acceptance run.
