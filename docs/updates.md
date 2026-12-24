# Automatic updates

kleaf works offline, with one exception: on macOS and Linux it checks the
project's GitHub Releases for a newer version
([ADR-0004](adr/0004-updates-from-github-releases.md)). This page says what
that check does, what it reveals and how to turn it off.

## On Windows

A Windows copy of kleaf never checks for, downloads or installs an update
itself, and so makes no network request at all:

- **From the Microsoft Store:** the Store installs updates, as it does for
  every app it delivers. Microsoft signs the Store's package.
- **From the installer on the download page:** the installer is unsigned, so
  nothing could prove who published an update, and kleaf does not install what
  it cannot check. To update, download the newer installer and run it over the
  installed version. Your business files stay where they are.

Settings > Updates says which of the two a copy is. The rest of this page is
about macOS and Linux.

## What happens

- At launch and once a day, the app asks GitHub Releases whether a newer
  version exists. It checks nowhere else, and never while the check is off.
- A newer version downloads in the background. The app checks the download's
  SHA-512 against the release's update metadata. On macOS it also checks the
  code signature: an update installs only when it is signed like the app
  itself, by the same Developer ID. Linux packages are checked by their SHA-512
  alone.
- When the download is ready, the app offers **Restart to update** (also in
  Settings > About kleaf). Choosing it first writes a backup of the open
  business file into its backup folder, then locks the business file once any
  save under way has finished, and only then installs the update and starts the
  new version. If that backup can't be written (no backup folder chosen, or its
  drive is missing), the update waits and the app says why. Any business file
  the new version has to upgrade, the last one opened or any other, it first
  backs up into that file's backup folder ("before upgrade", never pruned),
  whether or not it was open when the update installed.
- Nothing installs on its own: quitting without choosing Restart to update
  keeps the current version, and the next launch offers the update again.

## What the check reveals

Each check and download is an HTTPS request to GitHub. GitHub sees your IP
address and the app version: the update files the app asks for name your
operating system and processor, and the version being replaced or downloaded.
No business data is sent, and no identifier: the app strips electron-updater's
per-install ID and the language header from every update request.

## The update host

The update host is the only network destination kleaf contacts. Updates run
in the main process on a session of their own, which reaches only these
addresses, over HTTPS, and only while the check is on:

- `https://github.com/michailkoutsouris/kleaf/releases.atom` and
  `https://github.com/michailkoutsouris/kleaf/releases/…` (the release feed,
  the update metadata and the release files);
- `https://release-assets.githubusercontent.com/github-production-release-asset…`
  and `https://objects.githubusercontent.com/github-production-release-asset…`,
  where GitHub redirects a release file's download.

The operating system looks up those names, as it does for any program: the app
does not query DNS servers itself.

The app's windows still reach nothing outside the app. On Linux, a deb or rpm
update installs with `dpkg -i` or `rpm -U` from the downloaded file alone, which
asks for your password; nothing fetches missing packages from your
distribution's mirrors.

## Upgrading from an earlier build

kleaf 1.0.4 starts afresh. It keeps its settings in a new folder, and it opens
only business files and backups made by 1.0.4 or later: one made by 1.0.3 or
earlier does not open in it. A copy of 1.0.3 or earlier on macOS or Linux still
finds the newer release and offers it: decline it while you need its business
files.

1.0.4 has another name to the system too, so it does not replace an installed
1.0.3 or earlier. Remove the old one first:

- Windows: uninstall it in Settings > Apps.
- Linux, from the deb or rpm: the old package has another name, and the
  [release notes of 1.0.4](https://github.com/michailkoutsouris/kleaf/releases/tag/v1.0.4)
  give the command that removes it.

Removing the app leaves your business files where they are. From 1.0.4 on, a
newer version installs over the older one.

## Turning it off

Settings > Updates > **Check for updates automatically**. Turning it off stops
all update traffic at once, a download under way included. About shows the
version and when the last check ran. With the check off, kleaf makes no
outbound request at all; to update, download a newer release from
<https://github.com/michailkoutsouris/kleaf/releases> yourself.

## How it is tested

- `desktop/updates.test.ts`: when the check runs, what turning it off stops, and
  that Restart to update backs up and locks before it installs.
- `desktop/network-policy.test.ts`: the update host's endpoints, and nothing else.
- `desktop/e2e/updates.spec.ts` (Seam 3, on the packaged test build in CI):
  against a local fake release feed, the check at launch, the background
  download, Restart to update with its backup first, a download broken off by
  turning the check off, and the update session's reach. On Windows the one
  test is that the release feed is asked nothing. Installing a real update on
  macOS needs signed releases (#66).
- The blocked-egress gate (`desktop/ci/spike.ts`, `desktop/ci/egress.ts`)
  launches every package with the check on and allows attempts to the update
  host only; the kept install launches again with the check off and must make no
  outbound attempt. The whole desktop suite runs with the check off.
