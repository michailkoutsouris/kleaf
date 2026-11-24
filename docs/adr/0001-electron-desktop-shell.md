# Electron is the desktop shell, with the TypeScript handlers in its Node utility process

The offline desktop app reuses the existing 215 TypeScript RPC handlers unchanged. It runs them in Electron's Node utility process and serves the UI over `app://`, with `/api` forwarded to that process. That keeps the RPC client as it is and opens no TCP port. We chose Electron over Tauri because, as of 2026-11, a Tauri app with a Bun sidecar cannot load an encrypted SQLite on Windows or Linux. Bun links SQLite statically there and rejects the `better-sqlite3` v13 addon. On top of that, Tauri's WebKitGTK renderer on Linux loses the backdrop blur our tables rely on under the NVIDIA workaround. Rewriting about 39k lines of handlers in Rust was not worth it. The cost we accept is 110–150 MB installers and a Chromium release we must ship roughly every 8 weeks.

## Considered options

- **Tauri v2 with a Bun or Node sidecar:** smaller installers, but no working encryption binding on Windows and Linux today. An offline Windows install also adds about 127 MB of WebView2.
- **Tauri v2 with a Rust rewrite:** keeps Tauri, but throws away the handlers, their validation and the idempotency logic.
- **Electrobun:** runs Bun in-process, but officially supports only Windows 11+ and builds no MSI, deb or rpm.

Evidence: [desktop shell research](../offline-research/desktop-shell.md).
