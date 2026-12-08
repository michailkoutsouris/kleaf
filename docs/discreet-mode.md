# Discreet mode

Discreet mode hides every amount in the app, for when someone else can see the
screen: a customer at the counter, a shared office, a screen share. It is the
eye button in the top bar.

## What it does

- **On at one click.** Every amount turns into its currency and five dots,
  blurred: tiles, tables, charts that plot amounts, totals inside sentences.
  The dots are the same length for every amount, so the size of a figure does
  not show either. Counts, quantities, percentages and dates stay as they are.
- **Dialogs with prices stay closed.** A dialog that holds a price field or an
  amount closes before it shows, and so does any dialog that shows a document,
  an export or an import preview. A notice says why, with a button to turn the
  mode off. A dialog with no price in it (a location, a calendar event) opens
  as usual.
- **Nothing leaves the app.** A PDF, a print or a CSV export is not made while
  the mode is on. The same notice appears.
- **Off only with the passphrase.** The eye button, or the notice's button,
  opens a dialog that asks for the business file's passphrase. A wrong one
  leaves the mode on. The recovery key is not accepted.
- **It stays on** when the app restarts or the business file is locked and
  unlocked, and it applies to every window. It is a setting of this computer,
  not of the business file: another computer with the same business file has
  its own.

## What it is not

Discreet mode is privacy for the screen. It is not access control.

- The business file and its backups hold the same data as before.
- An agent whose grant has "See prices" still reads prices through the MCP
  bridge. Turn that switch off in Settings > Agents if the agent should not.
- A sort by an amount column still orders the rows, which shows which amount is
  larger, not what it is. A search by amount and the amount range filter are
  off while the mode is on.
- History lists every action, but hides every figure of a changed record,
  because a record's snapshot does not say which of its figures are amounts.
- Someone who knows the passphrase can turn it off. Someone with the unlocked
  computer and time can also copy the business file. Lock the business file
  when you leave the computer.

## For developers

The rules are in `AGENTS.md`, "Discreet mode". In short: amounts go through
`formatMoney`, price fields are `MoneyInput`, a dialog that shows prices,
amounts or a document sets `showsMoney` on its `FormDialogShell`, every
download goes through `downloadBlob`, and anything else that writes a file or
prints starts with `blockedByDiscreetMode()`.
