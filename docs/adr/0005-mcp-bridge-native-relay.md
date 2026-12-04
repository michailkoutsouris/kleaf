# The MCP bridge is a tiny native relay, and the app serves the protocol

An agent's MCP client starts a local server as a command over stdio. kleaf's is `kleaf-mcp`, a C program of about 300 lines in `worker/native/kleaf-mcp.c`. It connects to the running app over the local connector's Unix socket, `agent.sock` in the per-user 0700 folder `~/.lm-korvin`, sends the agent grant's token from `LMK_GRANT` as its first line, and from then on relays the client's newline-delimited JSON-RPC both ways. The app serves the MCP protocol itself with the official TypeScript SDK v2 in dual-era mode (`serveStdio` over the socket, `worker/src/local/connector.ts`), checks the peer's OS user with a small Node-API addon (`worker/native/peer-user.c`: `SO_PEERCRED` on Linux, `getpeereid()` on macOS) and runs every tool call through the local service's dispatch.

The bridge never starts the app and holds no keys or records. While the app can't be reached (closed, or its connector off) or refuses the connection, the bridge answers by itself from a table generated at build time out of the app's own tool registry (`worker/native/build.ts`): `initialize` (echoing the requested 2025-era version), `tools/list` (the same list the app serves), `ping`, and an `isError` result with the locked error for every `tools/call`. Any other request gets a JSON-RPC error with the same text. Each message tries the app again, so a client started before the app needs no restart once the app is unlocked. A client that probes for the 2026 era first (the SDK's `auto` negotiation) gets that error and falls back to the 2025 handshake, which every current client supports. Seam 2 (`worker/tests/local/mcp-bridge.test.ts`) checks the bridge in both eras against a real local service, and with the app closed.

## Considered options

The spec left three runtimes open (spec, "Local agent access").

- **A Bun-compiled bridge** with the SDK in the bridge. It is the simplest to write, and with no app it could serve MCP fully. We built it as a prototype. Its size made it a poor fit. Measured with Bun 1.4.5 (`bun build --compile --minify`), it was 89.6 MB on macOS arm64, 98.7 MB on macOS x64 and 109.7 MB on Linux x64 and arm64, against the spec's estimate of 58 MB. It also statically links JavaScriptCore and WebKit, which are LGPL-2, along with the other libraries in Bun's runtime. Each would need a place in the third-party notices, and LGPL is not on `tools/third-party-notices.mjs`'s allowed list. On macOS it needs the JIT entitlements under the hardened runtime.
- **A Node single-executable app:** the same design inside a Node binary of 100 MB or more per target, which has to be downloaded for each target. Electron's own Node can't stand in for it, because the release fuses switch run-as-node off.
- **A tiny native relay, with the protocol in the app (chosen):** about 20 to 70 kB per target, our own AGPL code with no third-party parts, and no special entitlements. The SDK runs in the service process, where its licence (Apache-2.0) is already covered by the notices. The cost is a minimal JSON scanner in C: it reads only a message's `id`, `method` and `params.protocolVersion`, which is just enough to answer without the app.

## Sizes

Built with `-O2` by `worker/native/build.ts`:

| Target | `kleaf-mcp` | `peer-user.node` | Built with |
| --- | --- | --- | --- |
| macOS arm64 | 51,384 bytes | 50,816 bytes | Apple clang 21 |
| macOS x64 | 18,096 bytes | 13,400 bytes | Apple clang 21 (`-arch x86_64`) |
| Linux arm64 | 71,864 bytes | 70,216 bytes | gcc 12.2, Debian 12 |
| Linux x64 | 21,424 bytes | 15,984 bytes | gcc 12.2, Debian 12 |

The arm64 files are larger because their segments are aligned to 16 kB (macOS) and 64 kB (Linux) pages. The packaged desktop test records the shipped bridge's size per target as `mcpBridgeBytes` (`desktop/e2e/agent-access.spec.ts`). On Linux the bridge needs the glibc of the build machine or later: 2.34 when built on Ubuntu 22.04, the same floor as the SQLite module's prebuilds.

## Consequences

- **A second binary to sign.** `kleaf-mcp` ships in every macOS and Linux package as a resource (`Contents/Resources/kleaf-mcp`, `resources/kleaf-mcp`). On macOS, `mac.binaries` in `desktop/electron-builder.config.ts` lists it, so it is signed and notarized with the app once releases are signed (#66). Linux packages rely on the signed checksums and attestations (#66).
- **Windows comes later.** Windows packages get the bridge and the connector together with a named pipe restricted to the logon SID and its peer checks (#60). Until then the app does not offer the connector on Windows, and there is no fallback channel.
- **A C compiler at build time** on macOS and Linux (`cc`), for the bridge and the addon. The addon needs only the Node-API headers from the `node-api-headers` package.
- **The JSON scanner is a trust boundary**, though a narrow one: it reads input from the agent's client, which runs as the same user. It only skips and compares bytes inside the line it was given, and it never answers a message it can't parse.
