# Governance

LM Korvin is a small project with a single maintainer today. This page says
who decides, how decisions are made, and how the project gains maintainers.

## Maintainers

| GitHub account | Role |
| --- | --- |
| michailkoutsouris | Founder and project lead |

## Who decides

The project lead decides what is merged, what goes on the roadmap, when a
release ships, and any change to the licence or to these policies. While the
project has one maintainer, that maintainer makes every decision.

Once there are several maintainers:

- Day-to-day decisions, such as reviewing and merging pull requests and
  triaging issues, are made by any maintainer. A pull request needs the
  approval of one maintainer who did not write it.
- Larger decisions (a new architecture decision record, a change to the
  roadmap, a new maintainer, a policy change) are made by consensus of the
  maintainers in a public issue. Without consensus, the maintainers vote and a
  simple majority wins; the project lead breaks a tie.

Decisions are made in public, in issues and pull requests, except for
vulnerability reports ([SECURITY.md](SECURITY.md)) and conduct reports
([CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)), which stay private. Decisions that
shape the design are recorded in `docs/adr/`.

## Roles

- **Contributors** are everyone who opens an issue, reviews a change or sends a
  pull request. The [contributor guide](CONTRIBUTING.md) explains how.
- **Maintainers** review and merge pull requests, triage issues, handle
  vulnerability and conduct reports, and prepare releases. They act as the
  Community Moderators of the code of conduct.

## Becoming a maintainer

1. A contributor becomes a candidate after sustained, careful work on the
   project, typically several merged pull requests and reviews over at least
   three months.
2. Any maintainer can propose a candidate. The maintainers decide as for any
   larger decision above; while there is one maintainer, the project lead
   decides. Candidates can also ask to be considered.
3. The new maintainer accepts the code of conduct, turns on two-factor
   authentication for their GitHub account, and is added to the table above in
   a pull request.

A maintainer can step down at any time. A maintainer who has not been active
for twelve months is asked whether they want to stay, and is moved out of the
table if they do not answer within a month. Removing a maintainer for any
other reason, such as a code of conduct violation, is a decision of the other
maintainers.

## Changing this document

Changes to this document go through a pull request and are decided like any
larger decision above.
