# Offline kleaf

These terms describe the planned desktop ERP.

## Language

### Business file and access

**Business file**  
The independently protected collection of records and attachments for one business. It can be opened, backed up and restored as a unit.

**Backup**  
A single-file snapshot of a business file that restores on any computer with the passphrase or the recovery key.

**Local unlock**  
The act of opening protected business records on the computer. It establishes access for the current session and requires no online identity.

**Device unlock**  
A local unlock using the computer's own fingerprint, face or system sign-in instead of the passphrase.  
_Avoid_: login, sign-in

**Lock**  
The state in which the open business file is closed to the app, the browser view and agents until the next local unlock. Locking the app and locking the business file are the same act.  
_Avoid_: app lock, file lock, log out

**Recovery key**  
A printed secret that unlocks a business file or its backups when the passphrase is lost.

**Sample business file**  
A business file of made-up records in every module, for developing and testing, opened with a published sample-only passphrase and recovery key.  
_Avoid_: demo data, test database

**Staff member**  
A person recorded by a business for operational purposes such as shifts or repair assignments. Recording a staff member grants no access to the business file.

### Appointments

**Internal schedule**  
The owner's own appointment book: staff members' free slots, generated from their working hours and the schedule settings, which the owner books customers into. Customers never book themselves.  
_Avoid_: booking page, online booking

**Staff availability**  
One entry of time off or special hours, for one or several staff members or for everyone. Time off runs once over a span of days or repeats by the calendar's repeat rule (daily, weekly, monthly or yearly), all day or by hours; it removes their slots from the internal schedule. Special hours replace their weekly hours on the days the entry covers.  
_Avoid_: staff closure, holiday, absence (when meaning the entry)

**Special hours**  
Working hours that replace the usual weekly hours on given dates: the business's own, set in the schedule settings, or a staff member's, set as a staff availability entry.

### Vehicles

**Vehicle check-in log**  
The record of each vehicle's arrival at the premises and its departure. An open repair order, or a rental agreement while its vehicle is out, keeps an entry open on its own while automatic entries are on (the Greek preset's default); walk-ins are checked in by hand. Nothing in it is transmitted.  
_Avoid_: client registry, digital client registry, πελατολόγιο

**Repair estimate**  
A repair order printed for its customer to accept, under the order's own code. Moving the order to Approved records the day and the total they accepted; work that comes to more afterwards is warned of, never refused.  
_Avoid_: quote (that is an offer of catalog items, which becomes a sale)

**Job card**  
A repair order printed for the workshop: the vehicle, what is wrong, what to do, a blank column for the hours worked and the job hours recorded so far. It shows no prices and is not handed to the customer.  
_Avoid_: work order

**Job hours**  
The hours a staff member worked on a repair order in one day. They say how long a job took; the hours it bills are on the order's labour lines.  
_Avoid_: shift (that is a working day), billed hours

**Rental agreement**  
A rental-fleet vehicle rented to a customer by the day, from pickup to return. Closing it on the vehicle's return (or invoicing it) records its sale once and completes it.  
_Avoid_: booking (that is an accommodation stay)

**Vehicle sales listing**  
A dealer-stock vehicle offered for sale, with its asking price. Marking it sold (or invoicing it) records the sale once and makes the vehicle the buyer's.  
_Avoid_: ad, advert

### Purchasing

**Expense**  
A bill the business pays, recorded on the Expenses tab: a purchase order of kind expense: no lines, only an amount, a supplier and a title. It may have a due date, the day it must be paid. It never changes stock.  
_Avoid_: core bill

**Recurring expense**  
Rent, a utility or a subscription that falls due by a cadence (weekly, monthly, quarterly or yearly). When it is due, the owner posts it: one click creates its expense, dated on the due date, and moves the next due date on. Nothing posts on its own.  
_Avoid_: automatic bill, scheduled payment

### Sales

**Recurring sale**  
What a customer is sold again and again at an agreed price, in the currency it was agreed in, such as a rent, a contract or a subscription, and when it falls due next. When it is due, the owner creates its sale with one click: an unpaid one, dated on the due date (today when it is made early), which moves the next due date on. Nothing is created on its own.  
_Avoid_: automatic invoice, scheduled sale

**Payment**  
Money received for a sale, or paid for an order or an expense, with the day it changed hands and how. One sale or bill may have several; what they add up to says whether it is unpaid, partly paid or paid.  
_Avoid_: deposit (a rental's is kept on the rental), transaction

**Gross profit**  
Net sales less what the goods in them cost, without tax. Services have no goods in them, so all of their net sales count. Expenses are shown beside it and are not taken off.  
_Avoid_: net profit, earnings

**Cost not known**  
Net sales whose goods have no known cost, because the product takes nothing from stock, or its stock came in without a price and no cost was typed on it. They are never counted as profit.  
_Avoid_: zero cost, free

**Register closure**  
A location's end-of-day record of its cash and card takings and the cash counted in the drawer, reconciled against the payments customers made that day, whichever day their sale was. One per location per day.  
_Avoid_: Z report, daily sales (when meaning the record); closure alone (staff time off is something else)

### Accommodation

**Booking**  
A guest's stay recorded by an accommodation business: the guest, the check-in and check-out dates, the nights, what the guest paid, the fees and the tourist tax. The owner enters it; nothing imports it from a booking platform.  
_Avoid_: reservation sync, platform booking

**Tourist tax**  
The per-stay tax or fee a local authority charges guests, one amount per booking. Its name comes from the business country's preset (Greece's climate resilience fee), else it is called a tourist or city tax.  
_Avoid_: environment tax, climate fee (except as Greece's own name for it)

### Documents

**Business profile**  
The optional issuer details a business prints on its business documents. A person can keep records before entering these details.

**Business document**  
A document the app issues: an invoice, receipt, credit note, delivery note or quote/pro-forma. Whether it counts as a tax document depends on the business country.

**Non-fiscal document**  
A business document that carries a notice saying it is not a tax document, because the business country requires certified software or an online channel for tax documents.  
_Avoid_: fiscal receipt, tax invoice (when referring to these)

**Document series**  
The prefix and running number sequence a business uses for one kind of business document, optionally restarting each year.

**Email draft**  
A message the app opens in the person's own mail app, addressed and worded for them, with any document saved where they choose and shown in its folder to attach. The app never sends it.  
_Avoid_: email the invoice, send by email

**Payment reminder**  
The text the app prepares for a customer who owes money, naming them and what they owe, which the owner opens as an email draft in their own mail app or prints as a letter. The app never sends it.  
_Avoid_: dunning email, reminder email

**Recorded fiscal document**  
A tax document issued outside the app through a channel connected to the tax authority, which the person records by its number and authority mark. The app does not verify it.  
_Avoid_: transmitted invoice, synced receipt

### Country and tax

**Business country**  
The country whose rules and defaults a business file follows. It is chosen at setup.

**Country preset**  
The starting settings for a business country: currency, tax codes, tax-ID format and document validity. The person can edit everything after setup.  
_Avoid_: locale, country pack, plugin

**Business currency**  
The one currency every price and document in a business file uses.

**Business time zone**  
The one time zone that decides what today, a reporting period and a business document's date are for a business file. It starts as the computer's time zone and can be changed.  
_Avoid_: local time, server time

**Tax code**  
One named tax with its rate, its kind (such as standard, reduced, zero, exempt or reverse-charge) and the note printed on documents. It may apply on top of earlier taxes.

**Tax group**  
A named combination of tax codes that applies to a line together, such as GST plus PST. Items carry a default group, and customers can override it.  
_Avoid_: tax rate (when meaning several taxes)

### Agents and history

**Agent grant**  
A revocable permission, created in the app, that lets one named AI agent read from one business file through the local connector and, if the grant allows, change its records.  
_Avoid_: API key, account, login

**Local connector**  
The opt-in channel on the computer through which an agent with a grant reaches the open business file. It is off until the person turns it on, and only their own OS account can use it.  
_Avoid_: API, server, port

**Change source**  
Where a recorded change came from: the desktop app, the browser view, or a named agent. History shows it in place of a person.  
_Avoid_: user, author, actor

**Bulk change**  
The same change made at once to the rows ticked in a list: a price set or moved by a percent, a category, a supplier, a tax group or a status. History shows it as one line, which undoes all of it.  
_Avoid_: batch, mass edit

**Notification**\
A message the app showed or raised for one business (a confirmation, an error, an update ready, a new item needing attention), kept in the business file's notification history with the actions that resolve it. It is not a record and is not in History.\
_Avoid_: alert, activity

**Notification center**\
The panel the top bar's bell opens: every notification the open business file keeps, newest first by day, unread ones marked, each with its actions.\
_Avoid_: inbox, activity feed
