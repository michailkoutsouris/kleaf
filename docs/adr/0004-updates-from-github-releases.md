# The app checks GitHub Releases for updates

kleaf is otherwise fully offline, but it updates itself. At launch and once a day it checks the project's GitHub Releases for a newer signed build. It downloads that build in the background, and the person installs it with "Restart to update". A setting turns the check off. Before the new version opens a business file, the app writes a backup. The update host is the only network destination the app may contact. The blocked-egress release gate allows exactly that host and fails on anything else.

We chose this over "no network at all" because an offline-only app depends on its users to install security fixes by hand. Electron needs a new Chromium release roughly every 8 weeks, and people rarely reinstall that often. The cost is a small, documented network surface: no business data is sent, and the request reveals the app version and the user's IP address to GitHub.

Every package the project ships updates itself, so Windows gets the NSIS installer only. An MSI copy cannot use electron-updater, and its users would have been left on manual reinstalls.

**Amended 2026-12-05 for Windows.** The paragraph above assumed a signed NSIS installer. The project has no free way to sign one, and an update whose publisher cannot be checked must not install itself. Windows therefore gets its verified build and its updates from the Microsoft Store, whose package Microsoft signs. The NSIS installer stays on the download page unsigned and is updated by hand. No Windows copy contacts the update host ([updates.md](../updates.md)).

## Considered options

- **No update check (the original round 2 decision):** fully offline, but Chromium fixes reach only people who reinstall by hand.
- **Opt-in check, off by default:** offline unless the person agrees; most people would never turn it on.
- **Manual "Check for updates" button only:** offline until clicked; easily forgotten.
- **Notify only, with a link:** no background download, but every update is a manual reinstall.
