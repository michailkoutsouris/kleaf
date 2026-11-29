# Packaged app spike: the first-milestone gate

Issue #12, 2026-11-25. This is the feasibility gate the spec puts before any
module port: the packaged Electron app with SQLite3 Multiple Ciphers, on
macOS, Windows and Linux, each on x64 and arm64. This page records what CI
measured and every gate item that failed, with its cause and a proposed
change.

Source: run [45532802155](https://github.com/michailkoutsouris/lm-korvin/actions/runs/45532802155)
of the `Desktop packages` workflow on branch `ticket/11`; its
`measurements-*` artifacts hold the raw numbers. Earlier runs on the branch
found the failed items below.

Since that run, Windows ships the NSIS installer only. An MSI install could
never update itself (`docs/updates.md`), so the MSI target is gone; the MSI
figures below are what that run measured.

## How it is checked

`.github/workflows/desktop.yml` runs one job per target on GitHub-hosted
runners: `macos-15` (arm64), `macos-15-intel` (x64), `windows-2022` (x64),
`windows-11-arm` (arm64), `ubuntu-22.04` (x64) and `ubuntu-22.04-arm`
(arm64). Each job does the following:

1. It builds the unsigned installers for its own arch with `bun run
   desktop:package --x64` or `--arm64`. The release fuses are flipped and
   checked after packing, before any installer is made (`desktop/fuses.ts`),
   so a wrong fuse fails the job.
2. It checks the update metadata electron-updater reads (`latest*.yml` names
   the target's update packages with their SHA-512), installs every package
   with the network disconnected, checks the installed app's fuses again, and
   launches each install offline (`desktop/ci/spike.ts install`). A launch
   passes when the app is still running after 20 s and has created its user
   data. These launches have the update check on, as a first launch does: an
   attempt to reach the update host is allowed and recorded, and any other
   destination fails the job (`desktop/ci/egress.ts`). On macOS, where DTrace
   sees a lookup only as a connection to mDNSResponder with no name, a
   process may make as many lookups as it makes connections to the update
   host, and any more fail the job. The kept install
   launches once more with the update check off and must make no attempt at all.
3. It turns the kept install into the test build: the same files with the
   inspector fuse on, because Playwright's Electron launcher needs it
   (`desktop/ci/spike.ts test-build`).
4. It runs the whole desktop suite (`desktop/e2e/*.spec.ts`) on the test build
   with all outbound traffic blocked and monitored (`desktop/ci/spike.ts
   offline`), the update check off (the update tests use a fake release feed
   on loopback). Before each monitored run, a control process tries a host
   lookup and a connection, and the run fails unless the monitor saw them. The
   one test that makes a lookup on purpose (the in-suite monitor's own check)
   runs in a step of its own.

A second job on macOS arm64, Windows x64 and Linux x64 then restores the
first-milestone backup that every target made, with that backup's recovery
key, offline and monitored, and checks the customer ID and the attachment's
checksum.

Blocking and monitoring per OS:

| OS | Blocked by | Monitored by |
| --- | --- | --- |
| Linux | A network namespace whose only routes lead into a dummy interface | `tcpdump` on every interface of the namespace, everything except the harness's own loopback TCP |
| macOS | Not blocked (see failed item 5) | DTrace on every `connect()` and addressed `sendto()` of the app's processes, including the DNS resolver's socket |
| Windows | A firewall rule blocking the app's executable (every app process runs it) | Audited refusals (Security event 5157), and DNS client queries matched to the app's process ids |

Inside the suite, `offline.spec.ts` also reads Chromium's network log and
samples the app's sockets with lsof (macOS, Linux) or netstat (Windows).

## Results

Per gate item and target, as the gate measured them; see the failed items
below. "To run" marks a check changed since the gate that has not run on that
target yet.

| Gate item | macOS arm64 | macOS x64 | Windows x64 | Windows arm64 | Linux x64 | Linux arm64 |
| --- | --- | --- | --- | --- | --- | --- |
| Unsigned installers built | dmg | dmg | NSIS, MSI | NSIS, MSI | AppImage, deb, rpm | AppImage, deb, rpm |
| Release fuses checked before any installer, and again on each install | pass | pass | pass | pass | pass | pass |
| Each package installs and launches with the network disconnected | pass, monitored only (item 5) | pass, monitored only (item 5) | pass | pass | pass | pass |
| First-milestone acceptance on the test build | pass | pass | pass | pass | pass | pass |
| Plaintext-marker scan after a forced exit | pass | pass | pass | pass | pass | pass |
| Blocked and monitored run (first run, printing, backup, restore and the rest of the suite) | pass, monitored only (item 5) | pass, monitored only (item 5) | pass | pass | pass | pass |
| Session block, CSP and permission handler (#13) | pass | pass | pass | pass | pass | pass |
| Database settings read back from the packaged app | pass | pass | pass | pass | pass | pass |
| Story 18 as amended (item 1): one item of the app's type on macOS; on Windows and Linux a folder with the app's icon, type name and "Open in LM Korvin", opening from the file manager | pass | pass | to run | to run | to run | to run |
| Backup made here restores on macOS arm64, Windows x64 and Linux x64 with its recovery key, same customer ID and attachment checksum | pass | pass | pass | pass | pass | pass |

## Measurements per target

### Installer size

Unsigned, Electron 45.4.1, version 0.1.0, in megabytes (10^6 bytes).

| Target | Installers |
| --- | --- |
| macOS arm64 | dmg 125.8 |
| macOS x64 | dmg 131.8 |
| Windows x64 | NSIS 124.3, MSI 130.8 |
| Windows arm64 | NSIS 118.3, MSI 125.2 |
| Linux x64 | AppImage 131.1, deb 105.4, rpm 94.1 |
| Linux arm64 | AppImage 132.2, deb 100.2, rpm 89.1 |

That is in line with other Electron apps (Actual Budget's dmg is 139 MB,
`docs/offline-research/desktop-shell.md`).

### Native-module loading on x64 and arm64

On all six targets, the local service loaded SQLite3 Multiple Ciphers 2.7.1
from the target's own prebuild (`darwin-arm64.node`, `darwin-x64.node`,
`win32-x64.node`, `win32-arm64.node`, `linux-x64.node`, `linux-arm64.node`),
unpacked from the ASAR archive, with nothing rebuilt. The packaged test
checks that the unpacked folder holds exactly that one prebuild. Only the
`.node` file is unpacked; the module's JavaScript stays inside the archive
that ASAR integrity covers.

### Database configuration (read back from the packaged app)

Identical on all six targets, for the writer and the reader connection:
`journal_mode` WAL, `synchronous` 2 (FULL), `temp_store` 2 (MEMORY),
`foreign_keys` 1, cipher `sqlcipher` with `legacy` 4 (SQLCipher 4: 4096-byte
pages, HMAC-SHA512, PBKDF2-HMAC-SHA512), and the reader `query_only`. The
database file has no SQLite header in the clear.

### Linux glibc floor

Measured with `objdump -T` over every ELF file of the installed deb (x64 and
arm64 alike):

| Part | Needs |
| --- | --- |
| Electron (the executable, its libraries, `chrome-sandbox`, `chrome_crashpad_handler`) | GLIBC_2.25; no libstdc++ (Electron links its own) |
| SQLite3 Multiple Ciphers prebuild | GLIBC_2.34 and GLIBCXX_3.4.29 |

So the SQLite module sets the floor: glibc 2.34 and libstdc++ from GCC 11,
which means Ubuntu 22.04, Debian 12, Fedora 35, RHEL 9 or later. Ubuntu 20.04
and Debian 11 cannot run the app. The CI runners are Ubuntu 22.04 (glibc
2.35).

### Printing the recovery key

| Target | Print view | PDF (Chromium's print path) | OS print queue |
| --- | --- | --- | --- |
| macOS | the sheet only: reminder and key | 1 page | CUPS file queue: printed |
| Windows | the sheet only | 1 page | "Microsoft Print To PDF" on a file port: printed |
| Linux | the sheet only | 1 page | CUPS-PDF: printed |

The print view first came out blank (failed item 2, fixed). Paper on a real
printer has not been tried: that needs a person with a printer.

### Accessibility (axe-core, setup, unlock and customers)

The same on every target: no critical findings. Serious: `color-contrast` on
the unlock screen, and `aria-hidden-focus` and `label-content-name-mismatch` on
the customers page. Moderate: `page-has-heading-one` on setup and unlock, and
`heading-order` on customers. See failed item 6, since fixed: the desktop
suite now fails on any serious or critical finding on these screens. A
screen-reader pass (VoiceOver, Narrator, Orca) needs a person.

### SQLCipher tools

| Tool | Opens a copy with the revealed raw key |
| --- | --- |
| SQLCipher 4.20.0 community (Homebrew, macOS arm64) | yes |
| SQLCipher 4.18.0 community (Homebrew, macOS x64) | yes |
| SQLCipher 4.6.1 community (built from source, Linux x64 and arm64) | yes |
| SQLCipher 3.4.1 (Ubuntu 22.04's `sqlcipher` package) | no: "file is encrypted or is not a database" |

SQLCipher 3 cannot read the SQLCipher 4 format, as
`docs/open-with-sqlcipher.md` already says. Windows has no packaged SQLCipher
tool and was not checked; the file format is the same everywhere.

### Linux keyring backend

| Session | `safeStorage.getSelectedStorageBackend()` | A real keyring? |
| --- | --- | --- |
| No keyring daemon (headless CI) | `basic_text` | no: the "Remember" option must stay hidden |
| GNOME Keyring unlocked on D-Bus, no desktop named | `basic_text` | no |
| GNOME Keyring unlocked on D-Bus, `XDG_CURRENT_DESKTOP=GNOME` | `gnome_libsecret` | yes |

`basic_text` is Electron's hard-coded fallback key, so it must never count as a
keyring. Chromium chooses the backend from the desktop environment, not from
whichever keyring is running: on a desktop it does not know (a tiling window
manager, say) it falls back to `basic_text` even with a keyring daemon up. So
`getSelectedStorageBackend()` is a sound test: offer "Remember" only for
`gnome_libsecret` or a `kwallet` backend. KDE's KWallet has not been tried.

### Plaintext-marker scan

After a forced kill of every app process mid-session, with the business file
unlocked and its WAL file still present, no app-owned file held the
customer's name (UTF-8 or UTF-16), a slice of the attachment's stored bytes,
or the same bytes in base64. It scanned 59 to 74 files per target: the
business file folder, the backups, the user data, logs, crash dumps, the
OS's cache folders for the app, macOS's saved application state, and every
file changed in the temp folder during the test.


## Gate items that failed, with cause and proposed change

### 1. A business file is not one item on Windows and Linux (story 18)

**Result.** macOS passes: Finder reports the folder as a package of kind "LM
Korvin business file", and `open` on it (what a double-click does) opens it
in the running app, locked. On Windows, Explorer shows it as a "File folder"
and a double-click opens the folder. On Linux, GIO reports
`inode/directory` and the file manager opens the folder. The packaged test
marks this as an expected failure on Windows and Linux, so it starts failing
if either ever passes.

**Cause.** A business file is a folder (`business.db`, its WAL files and
`key-envelope.json`, ADR-0002). Only macOS has document packages: a folder
whose extension an app declares as a package type. Explorer and the Linux
file managers apply file types to files only; a folder's type is always
"folder", whatever its name, and no installer-level association changes that.

**Proposed change** (for a decision before the port starts):

- **A. Keep the folder and change story 18 for Windows and Linux.** The folder
  gets the app's icon and type name where each OS allows it (a `desktop.ini`
  with `IconResource` and `InfoTip` on Windows, marked read-only so Explorer
  honours it; a `.directory` file for KDE), the app gains "Open in LM Korvin"
  for folders ending in `.korvin` (a `Directory\shell` verb on Windows, a
  file-manager action on Linux), and the app accepts a business file's path on
  its command line. The folder still opens as a folder on a double-click.
- **B. Make the business file one file everywhere.** The database file itself
  becomes `<name>.korvin`, and the key envelope moves into a small plaintext
  header written ahead of the encrypted pages through a SQLite VFS. This costs
  a custom VFS in the addon (none of the prebuilds have one), and WAL still
  adds `-wal` and `-shm` files beside it while the file is open, so it is one
  item only while closed.

A is a small change and keeps ADR-0002. B is the only way to meet story 18 as
written on Windows and Linux, and needs its own spike.

**Decision (round 4) and change made: option A** (issue #70). Story 18 is
amended for Windows and Linux; macOS keeps its document package.

- Creating or restoring a business file writes the folder's look beside the
  encrypted database (`worker/src/local/folder-look.ts`): on Windows a
  `desktop.ini` in UTF-16 with `IconResource` (the installed `LM Korvin.exe`)
  and `InfoTip` ("LM Korvin business file"), marked hidden and system, in a
  folder marked system, which is what makes Explorer read it (read-only would
  too, but stops programs deleting the folder); on Linux a `.directory` file
  with `Icon=lm-korvin` and the type name for KDE. Neither holds records.
- The NSIS installer registers an Explorer verb, "Open in LM
  Korvin", for folders whose name matches `*.korvin`
  (`HKCU\Software\Classes\Directory\shell\LMKorvin.Open`, `AppliesTo`
  `System.FileName:"*.korvin"`), and remove it on uninstall. The Linux desktop
  entry (deb, rpm, and the AppImage's own) lists `inode/directory`, so Files
  and Dolphin offer LM Korvin under "Open With" for folders. GIO and KIO give
  folders no type of their own, so this offers the app for every folder, and
  the app refuses one that is not a business file. On a desktop that sets no
  default application for folders, LM Korvin could become it.
- The app takes a business file's path, or a file URL, on its command line
  and opens it locked, at launch or handed over by a second start to the
  running app. Any other path is refused with a message, and the open
  business file stays as it was.
- The `.korvin` file associations the installers registered on Windows and
  Linux are gone: no `.korvin` file ever exists there.

The packaged test is no longer an expected failure. On Windows it checks the
`desktop.ini`, the attributes, and the verb (offered on the business file, not
on another folder), then opens the business file through the verb. On Linux
it checks the `.directory` file and that GIO lists LM Korvin for folders, then
opens the business file through `gio launch` on the desktop entry. The
install step checks that every installer registers the action and every
uninstall removes it, and each target runs the Seam 1 folder test
(`worker/tests/local/business-file-folder.test.ts`). These Windows and Linux
checks have not run on the CI runners yet (the "to run" cells above); what
Explorer shows for the icon and tip has been checked by no person.

### 2. The recovery key printed as a blank page (fixed)

**Result.** The print view of the recovery-key sheet showed nothing: the
printing check found the sheet hidden in print media on every OS.

**Cause.** `src/index.css` hid everything while a print sheet is on screen
with `body:has(.korvin-print-sheet) *` and showed the sheet with
`.korvin-print-sheet`, which is less specific, so the sheet stayed hidden.

**Change made.** The showing rule now carries the same `body:has(...)`
prefix. The packaged test asserts that the print view shows the key and none
of the screen's controls.

### 3. Windows and Linux fetched spellchecker dictionaries at start (fixed)

**Result.** The first blocked launch of the AppImage caught 56 host lookups
for `redirector.gvt1.com` within a second of start.

**Cause.** On Windows and Linux, Chromium downloads Hunspell dictionaries for
the system language from Google's CDN when a window starts. The network
policy did turn the spellchecker off, but the download comes from the browser
process, which the session's request block does not see.

**Change made.** Windows and Linux windows run with `spellcheck: false`, the
session has no spellchecker languages, and the dictionary address points at
the app protocol (`desktop/network-policy.ts`). macOS keeps its own offline
spellchecker. Lesson for later tickets: the session block covers only
requests from pages, so every Chromium feature that fetches on its own must
be switched off at its source.

### 4. Windows looked up "wpad" at start (fixed)

**Result.** The blocked launch of the MSI install caught four DNS lookups of
`wpad` made by `LM Korvin.exe` itself.

**Cause.** Chromium's proxy auto-discovery (WPAD), on by default on Windows.

**Change made.** The app starts with `--no-proxy-server` (`desktop/main.ts`):
it makes no network requests, so it has no proxy to find.

### 5. macOS runs are monitored, not blocked

**Result.** On macOS the app's outbound attempts are recorded, not prevented,
during the installs, the launches and the suite. DTrace sees every
`connect()` (the DNS resolver's socket included) and addressed `sendto()` of
the app's processes, and found none in the final run.

**Cause.** Two ways of blocking failed on GitHub's macOS runners.
`sandbox-exec` with a no-network profile stops the app from starting, because
Chromium's helpers cannot apply their own sandbox inside another one
("sandbox initialization failed: Operation not permitted"). `pf` cannot tell
the app's traffic from the runner's own: both run as the same user, and
blocking that user cuts the job off from GitHub.

On Windows the firewall blocks the app's connections, but a host lookup is
made by the DNS client service for the app, so a lookup would be seen
(through the DNS client log), not prevented.

**Proposed change.** Run the macOS blocked-egress job on a machine whose whole
network can be cut for the run: a self-hosted Mac or a macOS VM (for example
Tart) with its network interface removed during the test, or a dedicated test
user with a `pf` user rule. Until then the macOS result rests on the DTrace
monitor, which the control attempt proves on every run.

### 6. Accessibility: serious axe findings on unlock and customers (fixed)

**Result.** No critical findings (the gate). Serious findings, the same on
every target: `color-contrast` on the unlock screen, and `aria-hidden-focus`
and `label-content-name-mismatch` on the customers page. Moderate findings:
`page-has-heading-one` on setup and unlock, and `heading-order` on customers.
A screen-reader pass (VoiceOver, Narrator, Orca) needs a person.

**Cause.** The "Use the recovery key instead" link was the light theme's
accent, #0070F0, on the card's #F7F7F7: 4.28:1, and white on a hovered
primary button was 3.99:1. A compact customer card hid its details with
`aria-hidden` but left their link focusable. The sidebar's search button was
named "Search" by an `aria-label` while it showed "Search Ctrl+K". The gate
screens' titles were level-3 headings, and the metric tiles' labels were
level-3 headings straight under the page's level-1 title.

**Change made (#71).** The light accent is `212 100% 42%` (#0064D6): 5.18:1
on cards and 4.68:1 hovered (`src/theme-contrast.test.ts` checks the unlock
screen's colour pairs in both themes). Content that slides shut goes through
`CollapsibleRegion` (`src/components/ui/collapsible.tsx`), which makes it
inert as well as hidden: customer and supplier cards and the table toolbar's
search field. The search button is named by its visible label, its hint is
hidden from the name and announced with `aria-keyshortcuts`. Gate screen
titles are the page's one level-1 heading, and metric tile labels are not
headings. A `FieldLabel` that points at no control names the select in its
`Field` (`src/components/ui/field.tsx`), and the table's rows-per-page select
carries its label. `packaged.spec.ts` now fails on any serious or critical
finding, or either heading rule, on setup, unlock (light and dark) and
customers.

**Still open, outside the gate's screens.** Probing further states of the
customers page with axe found: the filter and Display popovers have no
accessible name (`aria-dialog-name`); a faceted filter's options sit in a
`group`, not a `listbox`, and each holds an unnamed checkbox button
(`aria-required-parent`, `button-name`, `nested-interactive`); an active
filter's clear control is a button inside the filter button
(`nested-interactive`); and the Columns menu's items hold unnamed checkboxes
(`button-name`). While that menu is open, axe also reports the page behind
it as hidden but focusable: Radix hides the page and keeps focus in the
menu, as a modal dialog does, but axe counts only dialogs as modal.

### 7. The SQLite module's JavaScript sat outside the ASAR archive (fixed)

**Result.** On Windows, the MSI log listed
`app.asar.unpacked\node_modules\better-sqlite3\lib\*.js`.

**Cause.** electron-builder's smart unpack moves a native module's whole
folder out of the archive, beyond ASAR integrity's reach.

**Change made.** `asar.smartUnpack` is off. Only the `.node` file is unpacked,
and the packaged tests still load it on every target.

### 8. A lock pressed during an unlock was undone by it (fixed)

**Result.** On Windows x64 the keys test pressed Lock while an unlock with the
recovery key was still running, and the window came back unlocked.

**Cause.** The local service handles each message as it comes. The lock found
no open database, because the unlock was still deriving the key, and the
unlock then opened the business file after the lock.

**Change made.** The service counts locks. An unlock that sees a lock arrive
while it derived the key drops the key and answers `LOCKED`
(`worker/tests/local/business-file.test.ts`, "a lock during an unlock").

## Notes for the release work

- **deb offline.** `dpkg -i` installs offline but resolves no dependencies.
  The deb needs `libgtk-3-0`, `libnotify4`, `libnss3`, `libxss1`, `libxtst6`,
  `xdg-utils`, `libatspi2.0-0`, `libuuid1` and `libsecret-1-0`, which a
  desktop Ubuntu has; the CI image lacked `libnotify4`. On a machine without
  them, the AppImage is the offline choice. The rpm was installed with `rpm -i
  --nodeps` on Ubuntu, not on a Fedora system.
- **Linux sandbox.** The suite runs with Chromium's sandbox on (`chromiumSandbox:
  true`). Ubuntu 22.04 allows unprivileged user namespaces; Ubuntu 24.04
  restricts them through AppArmor, where the deb installs the AppArmor profile
  electron-builder ships and the AppImage needs one from the person.
- **Windows file type.** The NSIS installer registers no `.korvin`
  file type; it adds the "Open in LM Korvin" folder verb instead (item 1).
- **Unsigned.** Nothing is signed yet. macOS arm64 runs only because the
  packaging signs the bundle ad hoc again after flipping its fuses; Gatekeeper
  still blocks a downloaded copy until the person allows it.
- **Debugging port.** `--remote-debugging-port` is a Chromium switch no fuse
  turns off, so the release accepts it on its command line.
- **Update metadata.** Each job writes its own `latest*.yml` (`docs/updates.md`).
  Linux names them per arch (`latest-linux.yml`, `latest-linux-arm64.yml`), but
  macOS and Windows write one name per OS: a release builds both arches of each
  in one electron-builder run, or merges the files, so `latest-mac.yml` lists
  both zips and `latest.yml` names an installer for both (#66).
- **Frameless window: Windows and Linux not yet run.** The window has no
  native frame on any OS (`desktop/window-chrome.ts`); on Windows and Linux
  the app draws minimise, maximise and close and a menu button in the
  window's top-right corner.
  `desktop/e2e/window-chrome.spec.ts` drives those buttons on macOS
  (`KORVIN_WINDOW_CONTROLS=custom`) and checks the drag regions everywhere,
  but nothing has run on a Windows or Linux machine since the change. To check
  there, by hand: the window resizes from every edge and corner; dragging the
  page head (at rest and as the pinned strip of a scrolled page), the
  sidebar's head or the canvas above the panel moves it and double-clicking
  maximises; clicks on content just under the pinned strip are not taken as
  drags; Aero Snap (drag to an edge,
  Win+arrows) and the tiling shortcuts of GNOME and KDE work; Ctrl+N, Ctrl+O,
  Ctrl+L and Ctrl+Q work with no menu bar on screen; the close button turns
  red under the pointer and the three buttons follow the theme; the taskbar
  shows the app's icon and name. Windows 11's snap-layout flyout does not
  open from the app's maximise button, which only the OS's own button
  can do.

## Reproduce locally (macOS)

```sh
bun run desktop:package --arm64           # installers in desktop/build/release
cp -R "desktop/build/release/mac-arm64/LM Korvin.app" /tmp/
bun desktop/fuses.ts check "/tmp/LM Korvin.app"
bun desktop/fuses.ts test-build "/tmp/LM Korvin.app"
KORVIN_APP="/tmp/LM Korvin.app/Contents/MacOS/LM Korvin" \
  npx playwright test --config desktop/e2e/playwright.config.ts
```

Set `SQLCIPHER` to a SQLCipher command-line tool to add the interoperability
check. The file-manager test needs the app installed in `/Applications` and
registered with LaunchServices, as CI does.
