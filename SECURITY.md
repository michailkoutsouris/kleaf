# Security policy

LM Korvin keeps a business's records in an encrypted business file on the
owner's own computer and makes no outbound requests but its update check, which
reaches only the project's GitHub Releases ([docs/updates.md](docs/updates.md)).
A flaw that lets someone read, change or destroy those records, that makes the
app reach any other address, or that installs an update not signed by the
project, is a security issue. [The encryption threat model](docs/encryption-threat-model.md)
explains what the encryption is meant to protect against and what it is not.

## Report a vulnerability privately

Use GitHub's private vulnerability reporting:
<https://github.com/michailkoutsouris/lm-korvin/security/advisories/new>
(the repository's **Security** tab, then **Report a vulnerability**). Only the
maintainers see the report.

Please do not open a public issue, discussion or pull request about it.

A useful report says:

- the LM Korvin version or commit, and the operating system and its version;
- what an attacker needs first (for example a copy of a backup, a second account
  on the same computer, or the app left unlocked);
- the steps to reproduce it, and what you expected instead.

Never attach a real business file, backup or recovery key. Make a business
file with made-up records to show the problem.

## How a report is handled

1. Within 14 days a maintainer acknowledges the report and says whether it is
   accepted as a vulnerability.
2. The fix is prepared in a private fork of the advisory, so nothing is public
   before the release. You are invited to review it.
3. A release with the fix ships, then the advisory is published with a CVE
   where one applies, and with credit to you unless you prefer otherwise.
4. Disclosure is coordinated with you. The aim is a fix within 90 days of the
   report; if it takes longer, the maintainer tells you why and agrees a new date.

LM Korvin is maintained by volunteers, so there is no bug bounty.

## Supported versions

The available downloads are previews. Until the first stable release, fixes
go to the development branch.

Starting with the first stable release, security fixes go to the latest stable release only. LM
Korvin checks the project's GitHub Releases at launch and once a day, downloads
a newer version in the background and installs it when you choose Restart to
update ([docs/updates.md](docs/updates.md)). If you turn that check off, install
new releases yourself. A release ships for every new Electron major version, so
the bundled Chromium keeps receiving security fixes.

| Version | Security fixes |
| --- | --- |
| Latest stable release, once available | Yes |
| Earlier releases and previews | Development branch only |
| Development branch | Yes |

## Scope

In scope: the desktop app and its local service, the business file and its
encryption, backups and restore, the recovery key, and the build and release
pipeline in this repository.

Out of scope: the weaknesses the threat model lists as not protected against
(for example malware running while the business file is unlocked), and the
retired hosted web version, which no longer runs.
