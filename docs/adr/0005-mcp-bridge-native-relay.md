# The MCP bridge is a tiny native relay, and the app serves the protocol

An agent's MCP client starts a local server as a command over stdio. kleaf's is `kleaf-mcp`, a C program of about 500 lines in `service/native/kleaf-mcp.c`. It connects to the running app over the local connector's Unix socket, `agent.sock` in the per-user 0700 folder `~/.kleaf`, sends the agent grant's token from `KLEAF_GRANT` as its first line, and from then on relays the client's newline-delimited JSON-RPC both ways. The app serves the MCP protocol itself with the official TypeScript SDK v2 in dual-era mode (`serveStdio` over the socket, `service/src/local/connector.ts`), checks the peer's OS user with a small Node-API addon (`service/native/peer-user.c`: `SO_PEERCRED` on Linux, `getpeereid()` on macOS) and runs every tool call through the local service's dispatch.

On Windows the channel is a named pipe, `\\.\pipe\kleaf-agent.<the user's SID>`, and the bridge is `kleaf-mcp.exe`, built from the same source. Node can neither set a pipe's security nor tell who connected to one, so the service starts a second small program, `agent-pipe.exe` (`service/native/agent-pipe.c`), which owns the pipe and passes each client's lines to the service over its own standard input and output. See "Windows" below.

The bridge never starts the app and holds no keys or records. While the app can't be reached (closed, or its connector off) or refuses the connection, the bridge answers by itself from a table generated at build time out of the app's own tools, prompts and wording (`service/native/build.ts`): `initialize` (echoing the requested 2025-era version, with the same instructions), `tools/list` and `prompts/list` (the same lists the app serves), `ping`, and an `isError` result with the locked error for every `tools/call`, in the form every refusal has (`service/src/local/agent-errors.ts`). Any other request gets a JSON-RPC error that says to unlock kleaf. Each message tries the app again, so a client started before the app needs no restart once the app is unlocked. A client that probes for the 2026 era first (the SDK's `auto` negotiation) gets that error and falls back to the 2025 handshake, which every current client supports. Seam 2 (`service/tests/local/mcp-bridge.test.ts`) checks the bridge in both eras against a real local service, and with the app closed.

## Considered options

The spec left three runtimes open (spec, "Local agent access").

- **A Bun-compiled bridge** with the SDK in the bridge. It is the simplest to write, and with no app it could serve MCP fully. We built it as a prototype. Its size made it a poor fit. Measured with Bun 1.4.5 (`bun build --compile --minify`), it was 89.6 MB on macOS arm64, 98.7 MB on macOS x64 and 109.7 MB on Linux x64 and arm64, against the spec's estimate of 58 MB. It also statically links JavaScriptCore and WebKit, which are LGPL-2, along with the other libraries in Bun's runtime. Each would need a place in the third-party notices, and LGPL is not on `tools/third-party-notices.mjs`'s allowed list. On macOS it needs the JIT entitlements under the hardened runtime.
- **A Node single-executable app:** the same design inside a Node binary of 100 MB or more per target, which has to be downloaded for each target. Electron's own Node can't stand in for it, because the release fuses switch run-as-node off.
- **A tiny native relay, with the protocol in the app (chosen):** about 20 to 70 kB per target, our own AGPL code with no third-party parts, and no special entitlements. The SDK runs in the service process, where its licence (Apache-2.0) is already covered by the notices. The cost is a minimal JSON scanner in C: it reads only a message's `id`, `method` and `params.protocolVersion`, which is just enough to answer without the app.

## Sizes

Built with `-O2` by `service/native/build.ts`:

| Target | `kleaf-mcp` | `peer-user.node` | Built with |
| --- | --- | --- | --- |
| macOS arm64 | 51,384 bytes | 50,816 bytes | Apple clang 21 |
| macOS x64 | 18,096 bytes | 13,400 bytes | Apple clang 21 (`-arch x86_64`) |
| Linux arm64 | 71,864 bytes | 70,216 bytes | gcc 12.2, Debian 12 |
| Linux x64 | 21,424 bytes | 15,984 bytes | gcc 12.2, Debian 12 |

The arm64 files are larger because their segments are aligned to 16 kB (macOS) and 64 kB (Linux) pages. The packaged desktop test records the shipped bridge's size per target as `mcpBridgeBytes` (`desktop/e2e/agent-access.spec.ts`). On Linux the bridge needs the glibc of the build machine or later: 2.34 when built on Ubuntu 22.04, the same floor as the SQLite module's prebuilds.

## Consequences

- **A second binary to sign.** `kleaf-mcp` ships in every macOS and Linux package as a resource (`Contents/Resources/kleaf-mcp`, `resources/kleaf-mcp`). On macOS, `mac.binaries` in `desktop/electron-builder.config.ts` lists it, so it is signed and notarized with the app once releases are signed (#66). Linux packages rely on the signed checksums and attestations (#66).
- **Two programs on Windows.** Windows packages ship `kleaf-mcp.exe` as a resource and `agent-pipe.exe` unpacked from the ASAR, for x64 and arm64, both built in CI. Nothing is compiled when the app is installed. Neither is signed outside the Microsoft Store package, like the rest of the unsigned installer.
- **A C compiler at build time:** `cc` on macOS and Linux, for the bridge and the addon, and the MSVC build tools on Windows (found with `vswhere`; a gcc-style compiler named in `CC` also works). The addon needs only the Node-API headers from the `node-api-headers` package.
- **The JSON scanner is a trust boundary**, though a narrow one: it reads input from the agent's client, which runs as the same user. It only skips and compares bytes inside the line it was given, and it never answers a message it can't parse.

## Windows

The spec asked for a pipe that only the current user's logon session can open, a check of the client's user before anything is read from it, and no fallback channel (#60).

- **A helper program, not a Node addon.** The POSIX peer check is an addon because it only reads a fact about a socket Node already holds. On Windows the pipe itself has to be created with a security descriptor, which Node's `net` module cannot do, so a native part must own the pipe either way. A separate program needs no Node import library and no delay-load hook, is plain C like the bridge, and the service reaches it through the same `createConnector` interface. The cost is one more process while the connector is on.
- **The pipe's rules.** `agent-pipe.exe` creates the pipe with `FILE_FLAG_FIRST_PIPE_INSTANCE` (so it fails if anything else holds the name), `PIPE_REJECT_REMOTE_CLIENTS`, and the descriptor `O:<user SID>D:P(A;;FRFW;;;<logon SID>)(A;;RC;;;OW)`: owned by the user, readable and writable by this logon session only, and with the owner's usual right to rewrite the rules removed. The next instance is created before a connected one can close, so the name is never free for another program to take.
- **Who connected.** For each client the helper impersonates it, reads the user of that token, reverts, and compares the user with its own, before it reads a byte. A client of another user is sent one line saying why and is closed. The bridge opens the pipe with `SECURITY_IDENTIFICATION`, so the app can learn who it is and do nothing as it, and sends the grant's token only when the pipe's owner is its own user.
- **No fallback.** If the pipe can't be created or the helper is missing, the connector refuses to start with `CONNECTOR_PIPE_REFUSED` and stays off. There is no unrestricted pipe and no TCP port.

### What was checked, and where

`service/tests/local/mcp-windows-pipe.test.ts` and the bridge's own suite (`mcp-bridge.test.ts`) run in the `MCP bridge on Windows` workflow, each with a second local account made for the run. Recorded on 2026-12-05:

| Check | Windows 10 line, x64 (Server 2022) | Windows 11 line, x64 (Server 2025) | Windows 11, arm64 |
| --- | --- | --- | --- |
| Bridge suite, both protocol eras | pass | pass | pass |
| A second local account is denied by the pipe's descriptor | pass | pass | pass |
| With the descriptor opened up (a test-only build), the user check alone refuses the second account, and admits the same user | pass | pass | pass |
| A client over the network (`\\localhost\pipe\...`) is refused, while a control pipe is reachable that way | pass | pass | pass |
| The connector refuses to start when the name is taken, and when its program is missing | pass | pass | pass |

GitHub offers no Windows 10 arm64 runner and no client editions of Windows, so Windows 10 on arm64 was not run, and the x64 rows are the server editions built from the same Windows 10 and 11 code. Not tested: the bridge refusing a pipe that another account created under kleaf's name. That needs a process running as the other account, and the bridge's owner check is covered only by reading it.

### Sizes on Windows

Built by MSVC with `/O2 /MT` (the C runtime linked in, so nothing has to be installed beside them), on the Windows Server 2025 and Windows 11 arm64 runners:

| Target | `kleaf-mcp.exe` | `agent-pipe.exe` |
| --- | --- | --- |
| Windows x64 | 168,448 bytes | 160,256 bytes |
| Windows arm64 | 172,032 bytes | 164,864 bytes |
