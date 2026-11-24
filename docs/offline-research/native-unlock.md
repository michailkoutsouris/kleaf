> Fact-checked 2026-11-24: (1) Apple DTS forum 804612 never mentions provisioning profiles, and it tested default access control, not `.userPresence`. The "no profile needed" claim now rests only on `age-plugin-se`, and the two DTS quotes are attributed to their October and November 2025 replies. (2) Bitwarden restored the Windows Hello signing path on 2025-10-20 (PR #16432, `f65e5d52`), not in July 2026 (`3f8a52e8` only changed its encryption format). (3) `keytar` was archived on 2022-12-15; 2022-12-12 is its last push. Confirmed against primary sources: the KeyCredentialManager remarks say "PSS" (updated 2026-09-30) while the Hello guide (2026-09-27) and Chromium say PKCS#1 v1.5; RFC 8017 says v1.5 is deterministic; the Bitwarden and KeePassXC hash-the-signature design; TN3137 (rev. 2026-09-24) on the data protection keychain and provisioning profiles; Keychain Sharing is available to Developer ID; the Secure Enclave hardware and P-256 limits; the Electron 45.4.1 `promptTouchID` docs and source (`canPromptTouchID` checks for Touch ID only); `electron-windows-hello` 0.1.0 (UserConsentVerifier only, with x64 and arm64 prebuilds).

# Native unlock: binding the device slot to Touch ID, Windows Hello or the passphrase

Research note, 2026-11-24. Question: how can the device slot (see `encrypted-local-database.md` §3 and §5) be opened only after the OS's native unlock, so that the slot needs more than a UI prompt in front of a key that any same-user process could read? It covers macOS, Windows and Linux from Electron 45 (45.4.1, released 2026-11-19). Web facts link to primary sources (Apple, Microsoft, Electron, freedesktop, RFCs, source repos) as read on 2026-11-24.

**Summary**
1. **macOS: use a Secure Enclave key-agreement key with `.userPresence`.** The device slot is an ECIES wrap to that key, so only the Secure Enclave can open it, and only after Touch ID or the account password. CryptoKit lets the app keep the key blob in its own file, outside the keychain. `promptTouchID` and `safeStorage` are not enough: the first only returns yes or no, and the second has no access-control flags.
2. **Windows: use a Windows Hello `KeyCredential` (RSA-2048) to sign a random challenge stored in the slot, and derive the wrapping key with HKDF over the signature.** In practice the signature is PKCS#1 v1.5, which is deterministic. Bitwarden and KeePassXC ship this design. Microsoft's reference contradicts itself on the padding, so the app must check each new enrollment. `UserConsentVerifier` is a UI gate only. DPAPI and `safeStorage` never ask for the user.
3. **No maintained npm module exposes either mechanism.** `keytar` is archived, `node-mac-auth` and `electron-windows-hello` are UI gates, and the NodeRT bindings date from 2019–2022. We need two small native addons: Swift/CryptoKit for macOS, and Rust `windows` or C++/WinRT for Windows, with x64 and arm64 prebuilds.
4. **Linux has no standard API that releases a key only after user presence.** fprintd and polkit return only yes or no, systemd-homed manages only home directories, and the TPM device node is restricted to the `tss` group. Ship passphrase-only, with an opt-in libsecret "remember on this computer" slot labelled as convenience.
5. **What it protects against:** a bound slot stops a stolen disk, other OS users, and same-user malware that tries to open the file **while the app is locked**. Nothing stops malware once the app is unlocked, a user who approves a fake prompt, or anyone who knows the Mac password or Windows PIN. Pair this with Electron fuses and the configurable idle lock.

---

## 1. Definitions

- **UI gate:** the app asks the OS "is this the user?", gets a boolean, then reads a key that the OS releases to any code running as the user, with no further check. Any code in or beside the app can skip the boolean.
- **Cryptographic binding:** the secret that opens the slot is computed by the Secure Enclave or by the Windows Hello key store (TPM-backed where a TPM exists), and only after that component has verified the user. Without the user's gesture, the bytes that open the slot never exist.

## 2. macOS

**What Electron gives us (45.x)**
- `systemPreferences.promptTouchID(reason)` "resolves if the user has successfully authenticated with Touch ID". The docs say that it "will not protect your user data". They suggest storing a key with access-control flags such as `kSecAccessControlUserPresence` "with node-keytar", and fetching it only after the prompt resolves ([docs](https://www.electronjs.org/docs/latest/api/system-preferences)).
  - In the 45-x-y source it calls `LAContext evaluateAccessControl` with `PrivateKeyUsage | UserPresence`, so the password fallback works. The call still only resolves or rejects a promise, so it is a UI gate ([source](https://github.com/electron/electron/blob/45-x-y/shell/browser/api/electron_api_system_preferences_mac.mm)).
  - `canPromptTouchID()` returns true only when `biometryType == TouchID`. Macs without Touch ID would never be offered the password path.
- `safeStorage` takes no access-control flags. Its Keychain item keeps out other apps only "without user override" ([docs](https://www.electronjs.org/docs/latest/api/safe-storage)). It suits a convenience slot, not a presence-bound one.

**Apple primitives**
- `.userPresence` is "biometry or passcode" and equals `biometryAny` or `devicePasscode`. It survives adding or removing fingers ([Apple](https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/userpresence)). On macOS the passcode is "the user's password" ([LAPolicy](https://developer.apple.com/documentation/localauthentication/lapolicy/deviceownerauthentication)). That matches the owner's choice of "Touch ID or the macOS password".
- `.biometryCurrentSet` invalidates the item "if fingers are added or removed" ([Apple](https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/biometrycurrentset)). It is stricter, but it offers no password path. Do not use it.
- **Secure Enclave:** P-256 only (signing and ECDH). Keys cannot be imported. It needs "a Mac with the Touch Bar and Touch ID or with an M1 or later processor" ([Apple](https://developer.apple.com/documentation/security/protecting-keys-with-the-secure-enclave)). Older Intel Macs (macOS 13+ is in scope) get passphrase-only unlock.
- **Keychain route and signing.** TN3137 (revised 2026-09-24) lists three features that need the *data protection* keychain: biometric protection, Secure Enclave keys and iCloud Keychain. Access to that keychain comes from entitlements that "must be authorized by a provisioning profile" ([TN3137](https://developer.apple.com/documentation/technotes/tn3137-on-mac-keychains)). The "Keychain sharing" capability is available to Developer ID apps ([capabilities table](https://developer.apple.com/help/account/reference/supported-capabilities-macos)). Our planned Developer ID build can therefore use it, but self-built or forked copies without our profile cannot.
- **CryptoKit route (no keychain).** In November 2025 Apple DTS wrote, in a thread about `launchd` daemons, that CryptoKit can create a Secure Enclave key "directly via the types underneath the `SecureEnclave` type", so "the old answer of 'No, because of the data protection keychain constraint' is no longer valid". In an earlier reply (October 2025) DTS said the Secure Enclave "doesn't *store* keys": it wraps them, and "you could just as easily write the wrapped key to a file" ([forum 804612](https://developer.apple.com/forums/thread/804612?answerId=865384022)). The blob is `dataRepresentation`, and `init(accessControl:)` takes a `SecAccessControl` ([CryptoKit](https://developer.apple.com/documentation/cryptokit/secureenclave/p256/keyagreement/privatekey)).
  - Evidence that no app profile is needed: `age-plugin-se` (MIT, v0.2.1, 2025-12-27) is a Homebrew command-line tool, not an app bundle, and creates such keys with `any-biometry-or-passcode` ([repo](https://github.com/remko/age-plugin-se)).
  - The DTS reply (Nov 2025) does not mention provisioning profiles or entitlements. It says "AFAICT this does actually work", tested with the default access control (no flags, not `.userPresence`), and "Is it supported? And I don't have an official answer to that." So "works without a profile, with `.userPresence`" rests only on `age-plugin-se`. Treat it as unverified until our prototype passes.
- `LARightStore`/`LAPersistedRight` (macOS 13+) wrap the same idea: a Secure Enclave key plus a secret that is released after `authorize()`. Apple says it "stores your secret in the keychain" ([docs](https://developer.apple.com/documentation/localauthentication/larightstore)). Apple does not say whether it needs the provisioning profile. We have not tested it.

**Recommended macOS slot (ECIES to a Secure Enclave key)**
1. Enrol (one prompt is optional): create `SecureEnclave.P256.KeyAgreement.PrivateKey` with `SecAccessControlCreateWithFlags(kSecAttrAccessibleWhenUnlockedThisDeviceOnly, [.privateKeyUsage, .userPresence])`. Store `dataRepresentation` and the public key in the per-device app data folder, never in the business file or backups.
2. Wrap (no prompt): an ephemeral P-256 key in Node `crypto` performs ECDH with the stored public key. HKDF-SHA256(shared, salt = file ID, info = "lmk-device-slot-v1") yields the KEK, which wraps the data key with AES-256-GCM. Store the ephemeral public key in the slot. A data-key rotation can re-wrap without a prompt.
3. Unwrap (one prompt): the addon rebuilds the key from the blob and calls `sharedSecretFromKeyAgreement` with the slot's ephemeral public key. macOS shows the Touch ID / password sheet, the Secure Enclave returns the shared secret, and the app runs HKDF and opens the slot. Lock = close the database and drop the keys; unlock = repeat step 3.
- If the blob stops working (OS reinstall, logic-board swap, a changed Secure Enclave state), fall back to the passphrase and re-enrol.

**Modules (npm registry and GitHub, 2026-11-24)**

| Package | Latest | Status | Binding? |
|---|---|---|---|
| `keytar` | 7.9.0 (2022-02-17) | repo archived 2022-12-15, last push 2022-12-12 ([GitHub](https://github.com/atom/node-keytar)), which leaves Electron's own suggestion dead | No (no access-control flags) |
| `node-mac-auth` | 1.1.0 (2024-06-04) | `canPromptTouchID`/`promptTouchID` only ([GitHub](https://github.com/codebytere/node-mac-auth)) | No, UI gate |
| `secure-enclave` | 0.4.1 (2021-02-13) | keychain-stored keys; README: "limited to MacBooks with a Touch Bar", needs codesigning plus a provisioning profile ([GitHub](https://github.com/antelle/node-secure-enclave)) | Yes, but unmaintained |
| `@napi-rs/keyring` | 2.1.2 (2026-10-19) | maintained `keyring-rs` binding: Keychain, Credential Manager, Secret Service ([GitHub](https://github.com/Brooooooklyn/keyring-node)) | No (convenience store only) |

**Decision:** write a small addon: Swift (CryptoKit) functions exported with `@_cdecl`, called from a `node-addon-api` shim, built as a universal (arm64 + x86_64) binary. Run it in the main process; LocalAuthentication shows its sheet in the user's GUI session. Use `age-plugin-se`'s `Sources/Crypto.swift` as the reference.

**Code identity (fuses).** A signed Electron app that can still be started with `--inspect-brk` lets anyone "enjoy your secrets from Secure Enclave", as the `secure-enclave` README puts it. Malware could then show a genuine-looking LM Korvin prompt. Turn these Electron fuses off before signing: `runAsNode`, `nodeOptions`, `nodeCliInspect`. Turn these on: `embeddedAsarIntegrityValidation`, `onlyLoadAppFromAsar` ([fuses](https://www.electronjs.org/docs/latest/tutorial/fuses)). The same applies on Windows.

## 3. Windows

**Gates without a key**
- `UserConsentVerifier` "performs a verification" and returns a `UserConsentVerificationResult` enum, with no key material. Desktop apps call `IUserConsentVerifierInterop::RequestVerificationForWindowAsync(hwnd, …)` ([Microsoft, 2025-11-21](https://learn.microsoft.com/en-us/uwp/api/windows.security.credentials.ui.userconsentverifier)). This is a UI gate.
- DPAPI and `safeStorage` decrypt for any process with the same logon, with no prompt (see `encrypted-local-database.md` §5).

**Key binding with `KeyCredentialManager`**
- A Hello key is per user and device. The TPM "generates and protects this private key"; without a TPM it "is encrypted and protected by software". Signing triggers the PIN or biometric prompt, and "the key material is not exposed to the requesting application" ([Windows Hello dev guide, 2026-09-27](https://learn.microsoft.com/en-us/windows/apps/develop/security/windows-hello)).
- APIs: `IsSupportedAsync`, `RequestCreateAsync(name, FailIfExists)`, `OpenAsync(name)`, `KeyCredential.RequestSignAsync(buffer)` and `RetrievePublicKey()`. All exist since Windows 10 10240 ([KeyCredentialManager](https://learn.microsoft.com/en-us/uwp/api/windows.security.credentials.keycredentialmanager), [KeyCredential](https://learn.microsoft.com/en-us/uwp/api/windows.security.credentials.keycredential)).
- **Determinism.** RSASSA-PKCS1-v1_5 encoding "is deterministic", while PSS "is probabilistic" ([RFC 8017](https://www.rfc-editor.org/rfc/rfc8017)). Microsoft's own documents disagree:
  - The `KeyCredentialManager` remarks (updated 2026-09-30) say "PKCS #1 RSA PSS with SHA256".
  - The Hello dev guide says servers verify with SHA-256 and `RSASignaturePadding.Pkcs1`.
  - Chromium's `user_verifying_key_win.cc` accepts only `RSA_PKCS1_SHA256`: "Windows keys come in any algorithm you want, as long as it's RSA 2048" ([source](https://chromium.googlesource.com/chromium/src/+/main/crypto/user_verifying_key_win.cc)).

  Two shipping apps depend on determinism:
  - **Bitwarden** (`desktop_native/biometric/src/windows.rs`, last commit 2026-10-15): "signing a per-user challenge, which produces a deterministic signature which is hashed to obtain a key" ([source](https://github.com/bitwarden/clients/blob/main/apps/desktop/desktop_native/biometric/src/windows.rs)).
  - **KeePassXC** ("Use the SHA-256 hash of the challenge signature as the encryption key", [WindowsHello.cpp](https://github.com/keepassxreboot/keepassxc/blob/develop/src/quickunlock/WindowsHello.cpp)).
- **Enrollment self-test (one prompt).** Verify the first signature against `RetrievePublicKey()` in Node `crypto` with `RSA_PKCS1_PADDING` and SHA-256. A valid v1.5 signature is the only one possible for that key and message, so it will be reproducible. If verification fails (for example because Windows switched to PSS), refuse to enrol and keep the passphrase.
- **Known problems**
  - In August 2025 a Bitwarden developer wrote that the signing path "broke on newer Windows versions" and that the Hello window "would not consistently focus". Bitwarden removed it ([forum](https://community.bitwarden.com/t/unable-to-unlock-bitwarden-desktop-app-on-app-start-using-windows-hello/88182?page=2)), then brought it back on 2025-10-20 in the "Windows native biometric rewrite" (PR #16432, commit `f65e5d52`). The July 2026 commit `3f8a52e8` only changed that path's encryption format.
  - Bitwarden keeps a focus workaround: a thread that calls `SetForegroundWindow` on the "Credential Dialog Xaml Host" window every 500 ms (loop in `windows.rs`, window lookup in `windows_focus.rs`). Its comment reads "Ugly hack … until Microsoft releases a new API". Chromium does the same.
  - SDK 26100 adds `RequestSignForWindowAsync(WindowId, …)` and `RequestDeriveSharedSecretAsync(WindowId, message, encryptedRequest)`, but Microsoft has not documented either ([KeyCredential](https://learn.microsoft.com/en-us/uwp/api/windows.security.credentials.keycredential?view=winrt-28000)). They are not usable on Windows 10, which is in scope, so they are a later upgrade.
  - Microsoft scopes credentials "for the current user and application" but does not define application identity for unpackaged Win32 apps. Bitwarden's threat note assumes another same-user process can drive the same prompt: "the attacker would need to create a fake Windows-Hello prompt, and get the user to confirm it."
  - A Hello PIN reset removes "all keys and certificates encrypted with the old key material" (dev guide). The slot then fails, and the user falls back to the passphrase or recovery key.
  - The derived KEK is static. Anyone who once captured a signature (for example from a memory dump during unlock) can reopen the slot later. Re-enrol (new challenge) on every passphrase unlock.
- **Recommended Windows slot**
  - Store a random 32-byte challenge in the slot.
  - On unlock, `OpenAsync` the credential named "LM Korvin device unlock", then `RequestSignAsync(challenge)`.
  - KEK = HKDF-SHA256(signature, salt = challenge, info = "lmk-device-slot-v1"). Use it to unwrap the data key with AES-256-GCM.

**Modules**

| Package | Latest | What it does |
|---|---|---|
| `@nodert-win10-rs4/windows.security.credentials` | 0.4.4 (2019-11-06) | Generated WinRT projection; community forks up to `@nodert-win11-22h2/…` 0.1.6 (2022-09-27). No Electron 45 prebuilds. |
| `electron-windows-hello` | 0.1.0 (2026-10-15) | `IUserConsentVerifierInterop` only, with x64 and ARM64 prebuilds ([GitHub](https://github.com/huhuanming/electron-windows-hello)). A UI gate, useful as a reference for HWND handling and focus. |

**Decision:** write a minimal addon of about 150 lines. Either use napi-rs with the `windows` crate, as Bitwarden does (GPL-3.0, so we may reuse it in our AGPL-3.0 code; it builds `aarch64-pc-windows-msvc`), or C++/WinRT with `node-addon-api`, as KeePassXC does. Ship `win32-x64` and `win32-arm64` prebuilds. Pass `BrowserWindow.getNativeWindowHandle()` and call `allowSetForegroundWindow` before the prompt.

## 4. Linux

- **fprintd** (D-Bus): `VerifyStart` reports `verify-match` or `verify-no-match` status strings through the `VerifyStatus` signal, and no key material ([API](https://fprint.freedesktop.org/fprintd-dev/Device.html)).
- **polkit:** a mechanism asks whether a subject "is authorized". `auth_self` asks the session owner to authenticate. Actions must be installed as XML in `/usr/share/polkit-1/actions` ([polkit(8)](https://www.freedesktop.org/software/polkit/docs/latest/polkit.8.html)). deb/rpm can install that file; an AppImage cannot.
  - Bitwarden's Linux code: "polkit only returns a yes/no authorization decision and no key material". Its persistent path relies on the Secret Service, where "any un-sandboxed process running as the user can read the key", so it is "opt-in only, gated behind an explicit warning" ([linux.rs](https://github.com/bitwarden/clients/blob/main/apps/desktop/desktop_native/biometric/src/linux.rs)).
- **systemd-homed** (systemd 262) manages "home areas" and exposes no app-secret API ([man](https://www.freedesktop.org/software/systemd/man/latest/systemd-homed.service.html)).
- **TPM2:** tpm2-tss's udev rules make `/dev/tpmrm*` mode 0660, group `tss` ([rules](https://github.com/tpm2-software/tpm2-tss/blob/master/dist/tpm-udev.rules)), so ordinary desktop users usually cannot reach it. `systemd-creds --user` (systemd 256+) binds a credential to the TPM2 and the UID, but it asks for no presence ([man](https://www.freedesktop.org/software/systemd/man/latest/systemd-creds.html)). A TPM-sealed key with a PIN is just a second passphrase with anti-hammering.

**Recommendation:** passphrase-only unlock, including after the idle lock.
- Optional "Remember on this computer" slot via `safeStorage.encryptStringAsync` (Secret Service or portal). Hide it when the backend is `basic_text`/`unknown` (`encrypted-local-database.md` §5).
- With that slot on, the idle lock still asks for the passphrase, and the slot is used only when the app starts.
- Optional polkit gate (deb/rpm only), labelled as a UI confirmation, not encryption.
- Suggested user text:
  > On Linux, LM Korvin unlocks with your passphrase. If you turn on "Remember on this computer", your desktop keyring holds the key. Anyone using your unlocked desktop, and any program you run, can then open this business file without the passphrase. Leave it off on shared or untrusted computers.

## 5. Threat model

"Locked" means the app is running or closed with no key in memory. "Unlocked" means the database is open.

| Approach | Stolen disk or backup | Other OS user | Same-user malware, app locked | Person at unlocked desktop, app locked | App unlocked |
|---|---|---|---|---|---|
| Passphrase slot (Argon2id) | Safe if the passphrase is strong | Safe | A keylogger can capture the next entry | Needs the passphrase | Not protected |
| macOS Secure Enclave + `.userPresence` | Safe: key bound to this Mac's Secure Enclave | Safe | Cannot open silently; must get the user to approve a prompt | Needs Touch ID **or the Mac password** | Not protected |
| Windows Hello sign-derive | Safe (TPM-bound; software-protected without a TPM) | Safe | Cannot open silently; can raise a real Hello prompt | Needs face, finger **or the Windows PIN** | Not protected |
| `promptTouchID` / `UserConsentVerifier` + `safeStorage`/DPAPI | Safe without the login password | Safe | **Opens it** (DPAPI silently; macOS after a keychain "allow") | Bypassed by running a script | Not protected |
| Linux libsecret convenience slot | Safe if the keyring is encrypted with the login password | Safe | **Opens it** | **Opens it** | Not protected |

- The device slot is never written into backups, so a backup needs the passphrase or the recovery key.
- None of these stop malware that reads the unlocked app's memory. Bitwarden's Windows notes call for "further process isolation", or kernel or admin compromise.
- Fuses and the idle lock shrink the "app unlocked" window. Nothing closes it.

## 6. Next steps for the first-milestone prototype

1. macOS:
   - Build the CryptoKit addon and test it on Apple silicon and on an Intel Mac with T2/Touch ID.
   - Confirm that it works without a provisioning profile, both with ad-hoc and Developer ID signing. If it does not, add a Developer ID profile with `keychain-access-groups`.
2. Windows:
   - Build the KeyCredential addon on Windows 10 22H2 and Windows 11 25H2, x64 and arm64.
   - Run the enrollment self-test, and test PIN reset and prompt focus from a utility-process call path.
3. All platforms:
   - Fuses on, and check that `--inspect`, `ELECTRON_RUN_AS_NODE` and `NODE_OPTIONS` are ignored by the packaged app.
   - Hide the device option when the hardware is missing: no Secure Enclave, `IsSupportedAsync` false, or Linux.
