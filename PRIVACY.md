# Privacy

kleaf is an offline app. The project runs no server that the app talks to, so
the project holds no data about the people who use kleaf or about their
businesses. This page says what that means in practice, and where other
companies are involved.

## The app

- **Your records stay on your computer.** They are in a business file you
  create, encrypted with your password. The project cannot read it, and cannot
  recover it if the password and the recovery key are both lost.
- **No account.** You do not sign up, and the app has no telemetry, analytics,
  crash reporting or advertising.
- **One network request, on macOS and Linux only: the update check.** At launch
  and once a day the app asks the project's GitHub Releases whether a newer
  version exists. GitHub sees your IP address, the app version, and your
  operating system and processor. No business data is sent, and no identifier.
  Settings > Updates turns it off. [docs/updates.md](docs/updates.md) has the
  details.
- **On Windows the app makes no network request at all.** The Microsoft Store
  updates the Store copy; the installer copy is updated by hand.
- **Things you open leave through your own programs.** "Report an issue" opens
  the public issue tracker in your browser, and an email draft opens in your
  mail app. The app itself sends nothing.
- **Agent access is off unless you turn it on.** You can let an AI agent that
  you run on the same computer work with your business file. Each agent has its
  own switches in Settings > Agents: what it may read, whether it may add and
  change records, whether it sees prices, and which areas it reaches. kleaf
  sends nothing anywhere when you do. What that agent does with what it reads,
  including sending it to its maker, is covered by the agent's own terms.

## Where you get kleaf

- **Microsoft Store.** Microsoft delivers, installs and updates the Store copy
  under the [Microsoft Privacy Statement](https://privacy.microsoft.com/privacystatement).
  Microsoft shows a publisher summary figures, such as the number of installs
  per country, and the crash reports Windows collects under your Windows
  diagnostic settings. The project gets nothing else and cannot tell who you
  are from them.
- **GitHub.** The other downloads, and the source code, are on GitHub, under the
  [GitHub Privacy Statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).
- **kleaf.app.** The website is static pages delivered by Cloudflare. It sets
  no cookies and loads no analytics or scripts from anywhere else. Your browser
  remembers your choice of theme and language on your own device. Cloudflare,
  as the host, handles your IP address to deliver the pages and to protect the
  site.

## Questions

Open an issue at <https://github.com/michailkoutsouris/kleaf/issues>. For
anything that should not be public, use the private report form in
[SECURITY.md](SECURITY.md).

## Changes to this page

This file's history on GitHub shows every change and its date.
