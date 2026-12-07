# kleaf in the Microsoft Store

Windows shows a warning for any installer nobody signed, and the project has no Windows signing
certificate. The Microsoft Store signs the packages it distributes, at no cost, so the Store copy
is the Windows download a business owner can install without a warning. The unsigned NSIS
installer stays on the download page as the second choice.

## The package

`bun run desktop:package --x64` (or `--arm64`) on Windows writes two things to
`desktop/build/release`: the NSIS installer and `kleaf-<version>-win-<arch>.appx`. Only Windows
can build the appx. It is unsigned on purpose: the Store signs it after certification, and
Windows installs an unsigned package from nowhere else.

Its identity is `STORE_IDENTITY` in `desktop/electron-builder.config.ts`: the package identity
name, the publisher (`CN=...`) and the publisher display name, copied from Partner Center
(Product identity). They are not secrets. The Store refuses a package whose identity differs from
the one it reserved. The reserved name is kleaf, its package family name is
`LM12Development.kleaf_snpbe9k8dp022` and its Store ID is `9PHGLJLS0G7V`; Windows derives the
family name from the identity name and the publisher, and the check in CI compares it.

The tile images are in `desktop/resources/appx` (`desktop/resources/README.md` has the commands
that made them).

## What differs in the Store copy

- **Updates.** The Store installs them. The app's own update check is off and cannot be turned on
  (`desktop/updates.ts`, `docs/updates.md`), so the Store copy asks no server for anything.
- **User data.** Windows keeps a packaged app's `AppData` files in the package's own folder,
  `%LOCALAPPDATA%\Packages\<package family>\LocalCache\Roaming\LM Korvin`, and deletes them when
  the app is uninstalled. That folder holds settings only. Business files live where the person
  put them and are not touched.
- **"Open in kleaf"** on a business file folder is written by the NSIS installer. The Store copy
  does not have it.
- **The MCP bridge** has a command of its own, `kleaf-mcp.exe`. The package's folder changes with
  every update, so a path into it would break an agent's settings. The package declares an app
  execution alias (`desktop/resources/appx-extensions.xml`), which Windows keeps in
  `%LOCALAPPDATA%\Microsoft\WindowsApps`, and Settings > Agents gives an agent that path. The
  alias needs Windows 10 version 1709; the package asks for 1809, the oldest Windows 10 that
  still gets security updates.

## The check in CI

On the Windows runners, `bun desktop/ci/spike.ts store` unpacks the appx, checks its identity,
architecture, version and release fuses, registers it with Windows in developer mode, and launches
it from the Start menu entry with the firewall blocking it. The run fails if the app is not
running after 25 seconds, makes any outbound attempt, or wrote no user data to the package's own
folder (which is the proof it ran with its package identity). The appx is uploaded with the other
packages of the run.

This is not the Store's certification. Partner Center runs that on submission.

## Submitting (the maintainer)

`docs/microsoft-store-listing.md` has the value for every field, in the order of these pages.

1. Partner Center, Apps and games, the reserved name. Start a submission.
2. Pricing and availability: free, every market, public.
3. Properties: category Business, the privacy policy address, the website and the support address.
4. Age ratings: the questionnaire, with No to every question about content.
5. Packages: upload the x64 and the arm64 appx from the same run of the Desktop packages workflow.
6. Store listings: the texts, the nine screenshots and the 300 x 300 logo, one listing per language
   the package has (English, Greek, German, French, Spanish, Italian).
7. Submission options: the Store asks why the package has the `runFullTrust` capability. Every
   Electron app has it; the answer and the notes for certification are in the listing document.
8. Submit to the Store. Certification takes up to three business days. A failure comes with a
   report, and the fix goes in as a new submission.
9. Each later version is a new submission with the two new packages and a "What's new" text. The
   version must be higher than the published one and end in `.0`, which the build takes care of.
