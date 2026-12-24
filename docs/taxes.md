# How kleaf computes tax

This page explains how a business file's taxes turn into the tax on a line and
on a document. Customer sales, quotes, invoices, repair orders, purchase orders,
rental agreements and vehicle sales listings all use the same rules, so the same
item on the same terms gets the same totals on every document.

## Tax codes and tax groups

A **tax code** is one tax: its name, its rate, its kind (standard, reduced,
zero-rated, exempt or reverse charge), the note printed on documents, and
whether it applies on top of earlier taxes. A **tax group** is the set of codes
a line carries together, such as GST plus PST. Setup fills both in from the
business country's preset, where every code is also a group of its own and
the preset file lists only the real groups (`data/country-presets.json`); you add, rename and edit them in Settings, under
Tax codes and Tax groups, and choose the business default group there.

## Which group a line uses

The first of these that names a group:

1. the line itself (the Tax group field on a document line, or on a rental
   agreement or vehicle sales listing);
2. the customer (their Tax group, for example an exempt one; a purchase order
   has no customer, so it skips this step);
3. the item: a catalog item's Tax group, or an inventory item's (on a purchase
   order line or a repair order's part line);
4. the business default group.

## How the tax is computed

- Codes apply in the order the group lists them. A code that applies on top
  of earlier taxes is computed on the net plus the taxes before it in the group.
- An exempt or reverse-charge code puts no tax on the line, whatever rate it
  holds, and the line keeps its printed note.
- When a price includes tax, it stays the line's total: the tax is taken out of
  it and the net is the total minus that tax. When a price excludes tax, it is
  the net and the tax is added to it.

## Prices with or without tax

Each price list says whether its prices include tax (the "Prices include tax"
switch in the price-list dialog), so a retail list and a wholesale list can
sit side by side. Base catalog prices follow the business default, "Catalog
prices include tax" in Settings, which setup fills in from the business
country's preset; a new price list starts from it too.

A customer sale's line takes its basis from where its price comes from: a
price the customer's list sets (a quantity tier or the list's adjustment)
follows the list, and the plain catalog price follows the business default.
The price oracle (`priceLists.getResolvedPrices`) says this for each price,
and the sale dialog and the save both use it. Quotes take their basis the same
way. Repair orders, rental agreements and vehicle sales listings take the
business default.

What the business pays has an answer of its own, "Costs include tax" in
Settings: a stock item's cost, a supplier's price, the prices on a purchase
order and what a vehicle cost. The Profit tab of the Sales page asks it once;
until then costs follow "Catalog prices include tax". Profit and margins are
worked out without tax. Changing the answer changes the total of an open order
the next time it is saved. The first answer also goes for goods received before
it was given; a later change leaves what they cost as it is, and a received order
keeps its total either way. A typed cost (opening stock, a stock-in by hand, a
vehicle) follows the answer of today, less the tax there was in it when it was
typed: a rate or a tax group changed later changes no past sale's profit. An
expense keeps no tax of its own, so it counts as it was typed.

An invoice copies each line's taxes from the document it is raised from, so
invoicing a quote, a repair order, a rental agreement or a vehicle sale gives
exactly that document's totals. Rental and vehicle-sale invoices apply the
record's tax group; they are no longer forced to 0%.

## What documents print

Invoice and quote PDFs print each line's tax label and rate (the rate is added
when the label does not already show it), and under the line the printed note
of any exempt or reverse-charge code.

## Rounding

Tax is rounded **per line**: each code's tax on a line is rounded to 2 decimals,
half away from zero (0.005 becomes 0.01), and the line's tax is the sum of
those amounts. A document's net, tax and total are the sums of its rounded
lines. They are never recomputed from the document total, so three lines of
0.99 at 5% included carry 0.05 of tax each and 0.15 together, where 2.97 taxed
as one amount would carry 0.14.

## Saved documents keep their taxes

A saved line keeps the group it used and a copy of each code as it was then:
its name, rate, kind, note and amount. Changing a code's rate later changes new
lines only; a saved sale keeps its taxes and totals. The same goes for a price list's setting and the business default: changing
them changes new sales only. Editing a saved sale computes its lines again with
the codes and settings as they are at that time.
