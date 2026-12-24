// What each operation an agent may use does, in words: list_operations shows a summary with every
// name, and a note and a working example with its arguments. The operations themselves, their
// areas and what they hide are declared in src/shared/rpc-catalogue.ts and agent-policy.ts;
// tests/local/agent-operations.test.ts keeps this list complete and every example valid.
import type { RpcName } from "../../../src/shared/rpc-catalogue";
import { SEARCH_FIELDS } from "../../../src/shared/search";
import { vehicleHeadline } from "../../../src/shared/vehicle-label";

export interface OperationWords {
  /** One line: what it reads or changes. */
  summary: string;
  /** What an agent gets wrong without being told: units, signs, what else changes, which operation is the right one. */
  note?: string;
  /** Other words a person has for it, which list_operations finds it by. */
  also?: string;
  /** Arguments that pass its checks, with made-up ids. */
  example?: Record<string, unknown>;
}

const replaces = "Replaces the whole record when `id` is given: use update_record to change some fields.";
/** What a document an agent leaves is, and what of it the agent decides. */
const draftOnly =
  "The document is always a draft with no number: only the person issues or removes it. kind is invoice for a business and receipt for anyone else unless you send it, and notes print on the document, where the customer reads them.";
const approves = "approved records that the customer accepted the order's total: set it only when the person says so.";

export const OPERATION_WORDS: Partial<Record<RpcName, OperationWords>> = {
  // Business
  "accountant.getExport": {
    summary: "The accountant's figures for a period: sales, expenses, tax totals and staff hours.",
    example: { from: "2026-01-01", to: "2026-03-31" },
  },
  "activity.list": {
    summary: "History: who added, changed or deleted what, newest first.",
    note: "`before` and `after` hold the record's stored fields. Give entityId for one record's history.",
  },
  "businessProfile.getBusinessProfile": { summary: "The business's own details, as printed on its documents." },
  "locations.getLocation": { summary: "One location." },
  "locations.listLocations": { summary: "The business's locations: shops, warehouses, offices, garages. One is the default." },
  "locations.upsertLocation": { summary: "Add or replace a location.", note: replaces, example: { name: "Second shop", type: "store", city: "Athens" } },
  "personnel.getPersonnel": { summary: "One staff member." },
  "personnel.listPersonnel": { summary: "The staff, with their hours, contract and the services they can be booked for." },
  "personnel.upsertPersonnel": {
    summary: "Add or replace a staff member.",
    also: "employee",
    note: replaces,
    example: { firstName: "Maria", lastName: "Papadaki", employmentType: "full_time", employmentStatus: "active" },
  },
  "reports.getFilterOptions": { summary: "The values a report's filter can take.", note: "source and field come from reports.getReportSchema." },
  "reports.getReport": { summary: "One saved report's settings, not its figures." },
  "reports.getProfit": {
    summary: "What the business made between two days: net sales less what the goods cost, by item, customer and month, with the expenses.",
    note:
      "All without tax, in the business currency. profit covers knownNet and serviceNet only: unknownNet is sales whose goods have no known cost, so never call it profit. " +
      "margin is a share (0.25 is 25%), null where no goods with a known cost are in it. Expenses are not taken off profit.",
    also: "margin earnings cost of goods gross made money",
    example: { from: "2026-01-01", to: "2026-12-24" },
  },
  "reports.getReportData": {
    summary: "Totals, averages and counts over sales, expenses, stock and more, grouped as you ask.",
    note:
      "The way to answer questions about totals: do not add up rows yourself. Sources, metrics and groupings come from reports.getReportSchema. " +
      "For best sellers, count sold_items by item. A group or month with nothing in it is left out, and a row named — holds the records with nothing in that field. " +
      "expenses holds purchase orders too, drafts among them: filter it by kind or status for the bills alone. With avg, a total is the average over all the records, and average is the mean of the groups.",
    also: "best seller top statistics how much",
    example: { source: "expenses", metric: { field: "total_amount", agg: "sum" }, groupBy: "month", dateRange: { from: "2026-01-01", to: "2026-12-31" } },
  },
  "reports.getReportSchema": { summary: "What reports can count: each source with its metrics, groupings and filters." },
  "reports.listReports": { summary: "The saved reports." },
  "reports.saveReport": {
    summary: "Save a report the person can open under Reports.",
    example: {
      name: "Expenses by month",
      config: { source: "expenses", metric: { field: "total_amount", agg: "sum" }, groupBy: "month", chartType: "bar" },
    },
  },
  "settings.getSettings": { summary: "The business's settings: currency, time zone, opening hours, tax codes and tax groups, document series." },
  "shifts.listShifts": { summary: "Staff shifts in a period.", example: { from: "2026-12-21", to: "2026-12-27" } },
  "shifts.upsertShift": {
    summary: "Add or replace one shift of a staff member.",
    note: "An endTime before startTime is on the next day. kleaf does not refuse two shifts at once: read the answer's notes.",
    example: { personnelId: "PER-00000001", date: "2026-12-28", startTime: "09:00", endTime: "17:00", breakMinutes: 30 },
  },

  // Sales
  "crm.addActivity": {
    summary: "Add a note, call, email or meeting to a lead.",
    note: "It counts as a change of the lead: send the lead's version as expectedVersion, and take the new one from `record` in the answer.",
    example: { leadId: "LED-00000001", kind: "call", body: "Asked for a price on 40 units.", expectedVersion: 1 },
  },
  "crm.convertLead": {
    summary: "Mark a lead as won, and make it a customer if it is not one yet.",
    note: "Look for the customer with find_records first: a lead with no linked customer always makes a new one.",
    example: { id: "LED-00000001", expectedVersion: 1 },
  },
  "crm.getLead": { summary: "One lead." },
  "crm.listActivities": { summary: "A lead's notes, calls, emails and stage changes." },
  "crm.listDueFollowUps": { summary: "Open leads to follow up on or before a date, soonest first.", example: { onOrBefore: "2026-12-31" } },
  "crm.listLeads": { summary: "The sales pipeline: leads with their stage, value and next follow-up." },
  "crm.updateLeadStage": {
    summary: "Move a lead to another stage.",
    note: "won is reached with crm.convertLead.",
    example: { id: "LED-00000001", stage: "offer", expectedVersion: 1 },
  },
  "crm.upsertLead": {
    summary: "Add or replace a lead.",
    also: "prospect opportunity deal inquiry",
    note: replaces,
    example: { title: "Uniforms for Orion Hotel", contactName: "Nikos", phone: "+306900000000", source: "phone", nextFollowUpAt: "2026-12-30" },
  },
  "customerSales.listCustomerSales": {
    summary: "Sales with their lines, payments, returns and payment status; one customer's with customerId.",
    note: 'amount is what was sold. What a customer still owes is amount minus returnedAmount minus paidAmount. The ones still open: where {"paymentStatus": ["unpaid", "partial"]}.',
    also: "receipt payment",
  },
  "customerSales.recordPayment": {
    summary: "Record a payment a customer made for a sale, or correct one with paymentId.",
    note:
      "id is the sale and expectedVersion its version. amount is this payment alone, and date the day the money came in. " +
      "It cannot be more than what is still owed. The answer is the sale with all its payments.",
    also: "paid receive money settle deposit instalment",
    example: { id: "SAL-00000001", date: "2026-12-24", amount: 40, paymentMethod: "cash", expectedVersion: 1 },
  },
  "customerSales.recordReturn": {
    summary: "Record what a customer brought back of a sale, all of it or a part.",
    note:
      "id is the sale and expectedVersion its version. Each of lines names one of the sale's items by its id, and how many came back. kleaf works out what they were sold for. " +
      "It puts them back in stock (damaged true leaves them out), takes them off what is owed, and records only the rest as paid back, by refundMethod. " +
      "Where only some of a line's serial or lot numbers came back, name them in its serials or lots. The sale's items stay as they were sold and cannot be edited after it. No credit note is issued.",
    also: "refund return give back bring exchange money",
    example: { id: "SAL-00000001", date: "2026-12-24", lines: [{ id: "SLI-00000001", quantity: 1 }], refundMethod: "cash", expectedVersion: 1 },
  },
  "customerSales.upsertCustomerSale": {
    summary: "Record a sale: its lines take their items from stock.",
    note:
      "Every line names a catalogItemId. Leave unitPrice out for the customer's usual price. The sale counts as paid in full unless paymentStatus (unpaid, partial) or paidAmount says otherwise. " +
      "Record a payment that comes later with customerSales.recordPayment. A sale whose lines change keeps its payments: what they no longer cover is owed.",
    also: "sell payment paid checkout",
    example: { customerId: "CUS-00000001", date: "2026-12-24", paymentMethod: "card", items: [{ catalogItemId: "PSV-00000001", quantity: 2 }] },
  },
  "customers.getCreditStatus": { summary: "A customer's credit limit and what they owe now, in one currency." },
  "customers.getCustomer": { summary: "One customer." },
  "customers.listCustomers": { summary: "Customers with their contact details and purchase totals." },
  "customers.upsertCustomer": {
    summary: "Add or replace a customer.",
    note: `Look for them with find_records first, by phone or email, so you make no duplicate. ${replaces}`,
    example: { customerType: "business", fullName: "Eleni Georgiou", companyName: "Orion Hotel", email: "eleni@example.com", country: "GR" },
  },
  "fiscalDocuments.listFiscalDocuments": { summary: "The official tax documents recorded against sales and invoices." },
  "invoices.createCustomerSaleInvoice": {
    summary: "Draft a sale's invoice or receipt, for the person to issue.",
    note:
      `${draftOnly} It changes nothing on the sale, and is dated on the sale's day unless you send issueDate. A sale that has a document already gives that one back. ` +
      "A draft whose sale was corrected since cannot be issued: ask the person to send the sale for invoicing again, which replaces it.",
    also: "bill",
    example: { id: "SAL-00000001", dueDate: "2027-01-23" },
  },
  "invoices.getInvoice": {
    summary: "One invoice, receipt, credit note or delivery note, with its lines.",
    note: "One with no documentNumber is a draft that the person has not issued yet.",
  },
  "invoices.listInvoices": { summary: "Invoices, receipts, credit notes and delivery notes, drafts included." },
  "priceLists.getResolvedPrices": {
    summary: "What a customer pays for catalog items, by their price list and the quantity.",
    note: "source says where a price comes from. An item with no price of its own, or an id the catalog does not have, comes with unitPrice null.",
    example: { customerId: "CUS-00000001", lines: [{ catalogItemId: "PSV-00000001", quantity: 10 }] },
  },
  "priceLists.listPriceLists": { summary: "Price lists, with their overall adjustment and per-item prices." },
  "priceLists.upsertPriceList": {
    summary: "Add or replace a price list.",
    note: "The items you send are the whole list: an item left out is removed from it.",
    example: { name: "Wholesale", adjustmentPercent: -10, items: [{ catalogItemId: "PSV-00000001", minQuantity: 5, unitPrice: 32 }] },
  },
  "quotes.convertToSale": {
    summary: "Accept a quote: records the sale from its lines and takes the stock.",
    note: "The sale is unpaid, by transfer unless you send paymentMethod. When it is paid, use customerSales.recordPayment.",
    example: { id: "QUO-00000001", saleDate: "2026-12-24", paymentMethod: "transfer", expectedVersion: 1 },
  },
  "quotes.getQuote": { summary: "One quote with its lines." },
  "quotes.listQuotes": { summary: "Quotes with their status and totals, without their lines." },
  "quotes.updateQuoteStatus": {
    summary: "Mark a quote as sent or declined.",
    note: "It sends nothing: it records that the person sent it. accepted is reached with quotes.convertToSale.",
    example: { id: "QUO-00000001", status: "sent", expectedVersion: 1 },
  },
  "quotes.upsertQuote": {
    summary: "Add or replace a quote.",
    note: `A new quote is a draft. Every line names a catalogItemId; leave unitPrice out for the customer's usual price. ${replaces}`,
    example: { customerId: "CUS-00000001", issueDate: "2026-12-24", validUntil: "2027-01-24", items: [{ catalogItemId: "PSV-00000001", quantity: 3 }] },
  },
  "receivables.getAging": {
    summary: "Who owes money, how much and for how long, by customer.",
    note:
      "current is not yet late or late by up to 30 days; d30, d60 and d90 are late by more than that many days. " +
      "A row with no customerName is sales made to nobody in particular: customerSales.listCustomerSales shows them.",
    also: "debt owed unpaid overdue balance",
  },
  "receivables.getStatement": {
    summary: "One customer's account between two days: sales, returns, payments and money paid back, with the balance after each.",
    note: "One account per currency. An amount above zero adds to what they owe, one below zero takes off it. closing is what they owed as the last day ended. Leave out to for everything up to today, and any entry dated ahead.",
    also: "account ledger history balance",
    example: { customerId: "CUS-00000001", from: "2026-01-01", to: "2026-12-24" },
  },
  "receivables.getReminder": { summary: "What one customer owes and their email, for a payment reminder.", note: "kleaf sends nothing: write the message for the person." },
  "recurringSales.generateSale": {
    summary: "Create the next sale of a recurring one, unpaid, and move it to its next due date.",
    note: "Its lines take their items from stock like any sale. The sale carries the due date, or today's when it is not due yet. Record its payment with customerSales.recordPayment when the money comes in.",
    example: { id: "RSL-00000001", expectedVersion: 1 },
  },
  "recurringSales.getRecurringSale": { summary: "One recurring sale." },
  "recurringSales.listRecurringSales": { summary: "Recurring sales, such as a rent or a contract, with their customer, lines and next due date." },
  "recurringSales.upsertRecurringSale": {
    summary: "Add or replace a recurring sale: what a customer is sold again and again.",
    note:
      `${replaces} It makes no sale by itself: recurringSales.generateSale does, one at a time. Its prices stay as sent, with their tax in them or not as pricesIncludeTax says (left out: as the customer's prices are today); leave unitPrice out for the customer's usual price today. An edit that sends items replaces them all. ` +
      "Goods with serial numbers or lots cannot be in one: record those with customerSales.upsertCustomerSale.",
    also: "subscription contract rent repeat monthly",
    example: { customerId: "CUS-00000001", paymentMethod: "transfer", nextDueDate: "2027-01-01", recurrence: { frequency: "monthly", interval: 1 }, items: [{ catalogItemId: "PSV-00000001", quantity: 1, unitPrice: 300 }] },
  },
  "registerClosures.listRegisterClosures": { summary: "Daily cash register closures, with what was expected and what was counted." },
  "registerClosures.upsertRegisterClosure": {
    summary: "Record a day's register closure for a location.",
    note: "One closure per date and location.",
    example: { date: "2026-12-23", locationId: "LOC-00000001", cashSales: 120, cardSales: 340, totalSales: 460, closingCash: 220 },
  },
  "reminders.listReminders": {
    summary: "What needs attention today: balances and bills due soon or overdue, low stock, expiring lots, follow-ups and more.",
    note:
      "The best first read for \"what should I do today?\". meta.overdue says whether money is late. date is the due date, " +
      "or the record's own day where there is none: a sale with meta.noDueDate, a bill with no meta.",
  },

  // Stock
  "catalog.getCatalogItem": { summary: "One product, service or bundle of the catalog." },
  "catalog.listCatalogItems": { summary: "The catalog: the products, services and bundles the business sells." },
  "catalog.listTemplates": { summary: "Ready-made catalog classifications to start an item from.", example: { query: "repair", limit: 10 } },
  "catalog.upsertCatalogItem": {
    summary: "Add or replace a catalog item.",
    note: `A new item takes manualTemplate, or a templateId from catalog.listTemplates. A product with inventoryItemId is sold from that stock item: each one sold in a customer sale takes one of it (on a repair order, add the stock item as a part). Without it, and not made in house, its sales take no stock. ${replaces}`,
    example: { customName: "Oil change", itemType: "service", defaultPrice: 45, unitLabel: "pcs", manualTemplate: { templateName: "Oil change" } },
  },
  "inventory.createStockMovement": {
    summary: "Add stock to an item, take it out, or correct it.",
    note:
      "quantity is positive for in, out, return, damaged and expired: the type says which way it goes. For adjustment it is the difference, and may be negative. " +
      "A sale, a received order or a completed repair moves its own stock: do not add a movement for it. To move stock to another location use inventory.transferStock. " +
      "Serial- and lot-tracked items need serials or lots.",
    also: "restock write off waste loss",
    example: { itemId: "ITM-00000001", movementType: "in", quantity: 10, notes: "Found in the back room" },
  },
  "inventory.getInventoryItem": { summary: "One inventory item, with its stock and suppliers." },
  "inventory.listCountDueItems": { summary: "Items not counted for a while (90 days unless you give days)." },
  "inventory.listInventoryCategories": { summary: "Inventory categories." },
  "inventory.listInventoryItems": { summary: "Inventory items with their stock on hand, minimum and reorder quantity." },
  "inventory.listLowStockItems": { summary: "Items at or below their minimum stock." },
  "inventory.listStockCounts": { summary: "Finished stock counts." },
  "inventory.listSupplierPrices": {
    summary: "What one supplier charges for each item: the price of their latest delivery, after its discount.",
    note: "Compare suppliers by reading each one. An item they never delivered, and have no price for, is not listed.",
    example: { supplierId: "SUP-00000001" },
  },
  "inventory.listStockMovements": { summary: "Every change of stock, newest first; one item's with itemId." },
  "inventory.reconcileStockCount": {
    summary: "Record a stock count: each item's stock becomes what was counted.",
    note:
      "Each line takes its item's own expectedVersion. An item is counted where it is kept: the same product at two locations is two items. " +
      "Serial- and lot-tracked items cannot be counted this way.",
    example: { locationId: "LOC-00000001", items: [{ itemId: "ITM-00000001", countedQuantity: 14, expectedVersion: 3 }] },
  },
  "inventory.transferStock": {
    summary: "Move stock of an item to another location.",
    note: "An item with stock at two locations is two records with one SKU. A location that does not keep the item yet gets its record with the transfer.",
    example: { itemId: "ITM-00000001", toLocationId: "LOC-00000002", quantity: 5 },
  },
  "inventory.upsertInventoryCategory": { summary: "Add or replace an inventory category.", example: { name: "Filters" } },
  "inventory.upsertInventoryItem": {
    summary: "Add or replace an inventory item.",
    note: `Stock changes with inventory.createStockMovement, not here. ${replaces}`,
    example: { sku: "FLT-010", name: "Cabin filter", unit: "pcs", costPrice: 6, sellingPrice: 14, currentStock: 0, minimumStock: 5 },
  },
  "productBundles.listBundleComponents": { summary: "What a bundle is made of." },
  "productBundles.upsertBundleComponent": {
    summary: "Add or replace one item of a bundle.",
    example: { productId: "PSV-00000001", childProductId: "PSV-00000002", quantityRequired: 1 },
  },
  "productComponents.listProductComponents": { summary: "The inventory items one catalog product uses up when it is sold." },
  "productComponents.upsertProductComponent": {
    summary: "Add or replace one inventory item a catalog product uses up.",
    example: { productId: "PSV-00000001", inventoryItemId: "ITM-00000001", quantityRequired: 4 },
  },
  "productSuppliers.listProductSuppliers": { summary: "Who a catalog product is bought from." },
  "productSuppliers.listSupplierProducts": { summary: "The catalog products bought from one supplier." },
  "productSuppliers.upsertProductSupplier": {
    summary: "Add or replace a supplier of a catalog product.",
    example: { productId: "PSV-00000001", supplierId: "SUP-00000001", costPrice: 8.5, isPrimary: true },
  },
  "tracking.listLots": { summary: "An item's lots, with their expiry dates and what is left." },
  "tracking.listSerials": { summary: "An item's serial numbers and where each one is." },
  "tracking.lookupSerial": { summary: "Find a unit by its serial number: its item, sale and warranty." },
  "tracking.updateSerial": { summary: "Change a serial's warranty or notes. It never changes stock." },

  // Purchasing
  "purchaseOrders.approvePurchaseOrder": {
    summary: "Approve a purchase order that is over the business's approval threshold.",
    note: "Only when the person has said yes to this order.",
  },
  "purchaseOrders.createReplenishmentDraft": {
    summary: "Make draft purchase orders for low stock, one per supplier.",
    note: "Leave itemIds out for every low-stock item. Items with no primary supplier, or with enough on an order already (drafts count), are left out and named in the answer.",
    also: "reorder restock",
    example: { itemIds: ["ITM-00000001", "ITM-00000002"] },
  },
  "purchaseOrders.getPurchaseOrder": { summary: "One purchase order or expense, with its lines and what was received." },
  "purchaseOrders.listPurchaseOrders": { summary: "Purchase orders and expenses (kind says which), without their lines." },
  "purchaseOrders.receivePurchaseOrder": {
    summary: "Record goods that arrived: adds them to stock.",
    note: "orderItemId is the order line's id from purchaseOrders.getPurchaseOrder. Send only what arrived.",
    example: { id: "POR-00000001", expectedVersion: 2, items: [{ orderItemId: "POI-00000001", quantityReceived: 10 }] },
  },
  "purchaseOrders.recordPayment": {
    summary: "Record a payment made for a purchase order or an expense, or correct one with paymentId.",
    note:
      "id is the order or expense and expectedVersion its version. amount is this payment alone, and date the day it was paid. " +
      "It cannot be more than what is still owed. The answer is the order with all its payments.",
    also: "paid pay bill supplier settle",
    example: { id: "POR-00000001", date: "2026-12-24", amount: 120, paymentMethod: "transfer", reference: "Bank transfer 1207", expectedVersion: 1 },
  },
  "purchaseOrders.updatePurchaseOrderStatus": {
    summary: "Move a purchase order to another status.",
    note: "partial and received are reached with purchaseOrders.receivePurchaseOrder.",
    example: { id: "POR-00000001", status: "ordered", expectedVersion: 1 },
  },
  "purchaseOrders.upsertPurchaseOrder": {
    summary: "Add or replace a purchase order, or an expense.",
    also: "bill cost buy payment paid",
    note: `kind order takes items; kind expense takes subtotal and no items, for a bill such as rent or fuel. dueDate is the day it must be paid. ${replaces}`,
    example: { kind: "order", supplierId: "SUP-00000001", orderDate: "2026-12-24", items: [{ itemId: "ITM-00000001", quantityOrdered: 20, unitPrice: 6.5 }] },
  },
  "recurringExpenses.generateRecurringExpenseBill": {
    summary: "Record the next expense of a recurring one, and move it to its next due date.",
    example: { id: "REX-00000001", expectedVersion: 1 },
  },
  "recurringExpenses.getRecurringExpense": { summary: "One recurring expense." },
  "recurringExpenses.listRecurringExpenses": { summary: "Recurring expenses, such as rent, with their next due date." },
  "recurringExpenses.upsertRecurringExpense": {
    summary: "Add or replace a recurring expense.",
    note: replaces,
    example: { name: "Rent", amount: 800, nextDueDate: "2027-01-01", recurrence: { frequency: "monthly", interval: 1 } },
  },
  "suppliers.getSupplier": { summary: "One supplier with its contacts." },
  "suppliers.listSuppliers": { summary: "Suppliers with their contact details and terms." },
  "suppliers.upsertSupplier": {
    summary: "Add or replace a supplier.",
    note: replaces,
    example: { name: "Aegean Parts", email: "orders@example.com", country: "GR", paymentTerms: "net_30" },
  },

  // Schedule
  "calendar.listCalendarPageData": {
    summary: "The calendar in a period: appointments, rentals, bookings, sales and the business's own events.",
    note:
      "Give from and to, both days included: a period is much shorter than everything. A row's id is only its place on the calendar: recordId is the record's own id, for its other operations. " +
      "An all-day event's end is the day after its last.",
    example: { from: "2026-12-21", to: "2026-12-27" },
  },
  "calendar.getCalendarEvent": {
    summary: "One of the business's own calendar events, for a change to it.",
    note: "id is the CAL- id that calendar.listCalendarPageData gives as recordId. A repeating event is one record: a change to it changes every repeat.",
    example: { id: "CAL-00000001" },
  },
  "calendar.upsertCalendar": { summary: "Add or replace one of the business's own calendars.", example: { title: "Deliveries", color: "#2f7d6d" } },
  "calendar.upsertCalendarEvent": {
    summary: "Add or replace a calendar event.",
    note: `A visit by a customer is an appointment: use serviceAppointments.upsertServiceAppointment. With allDay, endAt is the day after the last one. ${replaces}`,
    example: { title: "Accountant visit", startAt: "2026-12-29T10:00", endAt: "2026-12-29T11:00" },
  },
  "serviceAppointments.convertAppointmentToRepairOrder": {
    summary: "Open a repair order from an appointment.",
    example: { id: "APT-00000001", expectedVersion: 1 },
  },
  "serviceAppointments.getAvailableSlots": {
    summary: "A staff member's free times, day by day.",
    note: "Call it before you book, and let the person choose the time.",
    example: { staffId: "PER-00000001", durationMinutes: 60, from: "2026-12-28", to: "2027-01-02" },
  },
  "serviceAppointments.getServiceAppointment": { summary: "One appointment." },
  "serviceAppointments.listServiceAppointments": { summary: "Appointments with their customer, staff member, time and status." },
  "serviceAppointments.updateServiceAppointmentStatus": {
    summary: "Confirm, start, complete, cancel or reopen an appointment, or mark a no-show.",
    example: { id: "APT-00000001", status: "confirmed", expectedVersion: 1 },
  },
  "serviceAppointments.upsertServiceAppointment": {
    summary: "Book or replace an appointment.",
    note: `Times are in the business's time zone, with no zone written. Find a free time with serviceAppointments.getAvailableSlots. Left out, the length and the price are the service's, as the staff member does it; an appointment set to another serviceId takes that one's price unless you send totalPrice. ${replaces}`,
    also: "schedule reschedule visit meeting",
    example: { customerId: "CUS-00000001", personnelId: "PER-00000001", serviceId: "PSV-00000001", scheduledStart: "2026-12-28T10:00", durationMinutes: 60 },
  },
  "staffAvailability.listOverlappingAppointments": { summary: "The appointments that time off would fall on." },
  "staffAvailability.listStaffAvailability": { summary: "Staff time off and special hours." },

  // Workshop
  "checkInLog.addEntry": {
    summary: "Log a vehicle that came in.",
    note: "Repair orders and rentals log their own vehicles: use it for a wash, parking or a missed entry.",
    example: { vehiclePlate: "ABC-1234", entryType: "wash" },
  },
  "checkInLog.closeEntry": { summary: "Record that a vehicle left.", example: { id: "VCI-00000001", expectedVersion: 1 } },
  "checkInLog.listEntries": { summary: "The register of vehicles that came in and left." },
  "invoices.createRepairOrderInvoice": {
    summary: "Invoice a repair order: finishes it, records its sale and leaves its invoice or receipt as a draft.",
    note:
      `Do it only when the person wants the repair invoiced: the parts not taken yet leave the stock, the sale is recorded as paid and the order can no longer be changed, not even once the draft is removed. ${draftOnly} ` +
      "An order that has a document already gives that one back.",
    also: "bill receipt charge finish",
    example: { id: "ROR-00000001", expectedVersion: 3, paymentMethod: "card" },
  },
  "invoices.createVehicleRentalInvoice": {
    summary: "Close a rental: records the return, the sale and its document.",
    note: "It charges the days to actualReturnAt, unless finalAmount says otherwise, and records the sale as paid. Its document is always left as a draft: the person issues it.",
    also: "return complete rental",
    example: { id: "RNT-00000001", expectedVersion: 2, actualReturnAt: "2026-12-24", returnMileage: 45210, paymentMethod: "card" },
  },
  "invoices.createVehicleSaleInvoice": {
    summary: "Sell a listed vehicle: records the buyer, the sale and its document.",
    note: "The sale is recorded as paid. Its document is always left as a draft: the person issues it.",
    also: "car",
    example: { id: "VSL-00000001", expectedVersion: 1, soldToCustomerId: "CUS-00000001", soldPrice: 9800, soldAt: "2026-12-24" },
  },
  "rentalAgreements.getRentalAgreement": { summary: "One rental." },
  "rentalAgreements.listRentalAgreements": { summary: "Vehicle rentals with their dates, daily rate and status." },
  "rentalAgreements.updateRentalAgreementStatus": {
    summary: "Start, cancel or reopen a rental.",
    note: "completed is reached with invoices.createVehicleRentalInvoice.",
    example: { id: "RNT-00000001", agreementStatus: "active", expectedVersion: 1 },
  },
  "rentalAgreements.upsertRentalAgreement": {
    summary: "Add or replace a rental of a fleet vehicle.",
    note: `kleaf does not refuse a vehicle that is rented on the same days or in for repair: read the answer's notes. ${replaces}`,
    also: "car hire",
    example: { vehicleId: "VEH-00000001", customerId: "CUS-00000001", pickupAt: "2026-12-28", expectedReturnAt: "2027-01-02", dailyRate: 40 },
  },
  "repairOrders.completeRepairOrder": {
    summary: "Finish a repair order: takes its parts from stock.",
    example: { id: "ROR-00000001", expectedVersion: 3 },
  },
  "repairOrders.getRepairOrder": { summary: "One repair order with its lines." },
  "repairOrders.listJobHours": {
    summary: "The hours staff worked on repair orders, newest first: who, which day, which order.",
    note: "The time spent, not what is billed: that is the quantity of the order's labor lines. All arguments are optional. Shifts are apart, in shifts.listShifts.",
    also: "time spent labour labor worked timesheet",
    example: { from: "2026-12-01", to: "2026-12-31" },
  },
  "repairOrders.listRepairOrders": { summary: "Repair orders with their lines, status and totals." },
  "repairOrders.updateRepairOrderStatus": {
    summary: "Move a repair order to another status.",
    note: `${approves} Sent again on an order that is approved already, it records their yes to the total it comes to now. completed is reached with repairOrders.completeRepairOrder; invoiced with invoices.createRepairOrderInvoice, which leaves a draft for the person to issue.`,
    example: { id: "ROR-00000001", status: "in_progress", expectedVersion: 1 },
  },
  "repairOrders.upsertJobHours": {
    summary: "Record the hours one staff member worked on a repair order in one day, or replace an entry.",
    note: `hours is a number: 1.5 is an hour and a half. It changes no price, tax or stock, bills nothing and is not a shift. An invoiced order takes hours too, a cancelled one does not. ${replaces}`,
    also: "time spent labour labor worked timesheet",
    example: { repairOrderId: "ROR-00000001", personnelId: "PER-00000001", date: "2026-12-24", hours: 1.5 },
  },
  "repairOrders.upsertRepairOrder": {
    summary: "Add or replace a repair order.",
    note: `A labor line names a productServiceId, a part line an inventoryItemId, a misc line only a description. ${approves} On an order that is approved already it records nothing new: repairOrders.updateRepairOrderStatus does. kleaf does not refuse a vehicle that is out on rental or has an open order already: read the answer's notes. ${replaces}`,
    example: {
      vehicleId: "VEH-00000001",
      customerId: "CUS-00000001",
      complaint: "Noise from the front brakes",
      items: [{ lineType: "labor", productServiceId: "PSV-00000001", quantity: 2 }, { lineType: "part", inventoryItemId: "ITM-00000001", quantity: 1 }],
    },
  },
  "vehicleSalesListings.getVehicleSalesListing": { summary: "One vehicle for sale." },
  "vehicleSalesListings.listVehicleSalesListings": { summary: "Vehicles for sale, reserved and sold." },
  "vehicleSalesListings.updateVehicleSalesListingStatus": {
    summary: "Publish, reserve, withdraw or reopen a listing.",
    note: "sold is reached with invoices.createVehicleSaleInvoice.",
    example: { id: "VSL-00000001", listingStatus: "reserved", expectedVersion: 1 },
  },
  "vehicleSalesListings.upsertVehicleSalesListing": {
    summary: "Add or replace a listing of a vehicle in dealer stock.",
    note: replaces,
    example: { vehicleId: "VEH-00000001", askingPrice: 10500, listingStatus: "available" },
  },
  "vehicles.getVehicle": { summary: "One vehicle." },
  "vehicles.listVehicles": { summary: "Vehicles: customers' own, for sale and for rent." },
  "vehicles.upsertVehicle": {
    summary: "Add or replace a vehicle.",
    also: "car",
    note: replaces,
    example: { ownership: "customer", customerId: "CUS-00000001", make: "Fiat", model: "Panda", licensePlate: "ABC-1234", year: 2019 },
  },

  // Stays
  "bookings.getBooking": { summary: "One stay." },
  "bookings.listBookings": { summary: "Accommodation bookings with their guest, dates and amounts." },
  "bookings.upsertBooking": {
    summary: "Add or replace an accommodation booking.",
    note:
      "kleaf does not refuse two stays on the same nights: read the answer's notes, or look first with bookings.listBookings. " +
      `Cancel a stay with update_record and bookingStatus cancelled, which frees its dates. ${replaces}`,
    also: "reservation guest room property",
    example: { guestName: "Anna Weber", checkInDate: "2026-12-28", checkOutDate: "2026-12-31", platform: "direct", numGuests: 2, totalPrice: 240 },
  },
};

/** What an agent does instead when a status is reached by more than a status change (STATUS_CHANGE_REFUSED), by record and status. */
export const STATUS_OPERATIONS: Record<string, { operation: RpcName }> = {
  "repair order:completed": { operation: "repairOrders.completeRepairOrder" },
  "repair order:invoiced": { operation: "invoices.createRepairOrderInvoice" },
  "listing:sold": { operation: "invoices.createVehicleSaleInvoice" },
  "rental:completed": { operation: "invoices.createVehicleRentalInvoice" },
  "purchase order:partial": { operation: "purchaseOrders.receivePurchaseOrder" },
  "purchase order:received": { operation: "purchaseOrders.receivePurchaseOrder" },
  "quote:accepted": { operation: "quotes.convertToSale" },
  "lead:won": { operation: "crm.convertLead" },
};

type Row = Record<string, any>;
type Text = string | null | undefined;

/** A kind of record find_records looks through: the list it reads, the operation that opens one, and its words. */
export interface SearchableKind {
  kind: string;
  list: RpcName;
  open: RpcName;
  /** The texts it is found by. */
  words: (row: any) => Text[];
  /** How a person would name it. */
  label: (row: Row) => Text;
  /** What tells it from another with the same name. */
  detail: (row: Row) => Text[];
}

export const SEARCHABLE: readonly SearchableKind[] = [
  {
    kind: "customer", list: "customers.listCustomers", open: "customers.getCustomer", words: SEARCH_FIELDS.customer,
    label: (row) => row.companyName || row.fullName, detail: (row) => [row.companyName ? row.fullName : null, row.phone, row.email, row.city],
  },
  {
    kind: "supplier", list: "suppliers.listSuppliers", open: "suppliers.getSupplier", words: SEARCH_FIELDS.supplier,
    label: (row) => row.name, detail: (row) => [row.phone, row.email, row.city],
  },
  {
    kind: "inventory item", list: "inventory.listInventoryItems", open: "inventory.getInventoryItem", words: SEARCH_FIELDS.inventoryItem,
    label: (row) => row.name, detail: (row) => [row.sku, `${row.currentStock ?? 0} ${row.unit ?? ""} in stock`.replace(/ +/g, " ")],
  },
  {
    kind: "catalog item", list: "catalog.listCatalogItems", open: "catalog.getCatalogItem", words: SEARCH_FIELDS.catalogItem,
    label: (row) => row.customName, detail: (row) => [row.itemType, row.isActive === false ? "inactive" : null],
  },
  {
    kind: "vehicle", list: "vehicles.listVehicles", open: "vehicles.getVehicle", words: SEARCH_FIELDS.vehicle,
    label: (row) => vehicleHeadline(row), detail: (row) => [row.licensePlate, row.vin, row.ownership],
  },
  {
    kind: "invoice", list: "invoices.listInvoices", open: "invoices.getInvoice",
    words: (row) => [row.id, row.documentNumber, row.customerSnapshot?.name, row.customerSnapshot?.contactName],
    label: (row) => row.documentNumber || "Draft", detail: (row) => [row.documentKind, row.customerSnapshot?.name, row.issueDate, row.status],
  },
  {
    kind: "quote", list: "quotes.listQuotes", open: "quotes.getQuote", words: (row) => [row.id, row.documentNumber, row.customerName],
    label: (row) => row.documentNumber, detail: (row) => [row.customerName, row.issueDate, row.status],
  },
  {
    kind: "purchase order", list: "purchaseOrders.listPurchaseOrders", open: "purchaseOrders.getPurchaseOrder", words: (row) => [row.id, row.supplierName],
    label: (row) => row.id, detail: (row) => [row.kind, row.supplierName, row.orderDate, row.status],
  },
  {
    kind: "repair order", list: "repairOrders.listRepairOrders", open: "repairOrders.getRepairOrder", words: (row) => [row.id, row.complaint, row.serialNumber],
    label: (row) => row.id, detail: (row) => [row.complaint, row.openedAt, row.status],
  },
  {
    kind: "appointment", list: "serviceAppointments.listServiceAppointments", open: "serviceAppointments.getServiceAppointment",
    words: (row) => [row.id, row.customerName, row.customerPhone, row.customerEmail],
    label: (row) => row.customerName, detail: (row) => [row.scheduledStart, row.status],
  },
  {
    kind: "lead", list: "crm.listLeads", open: "crm.getLead", words: (row) => [row.id, row.title, row.contactName, row.companyName, row.phone, row.email],
    label: (row) => row.title, detail: (row) => [row.companyName || row.contactName, row.phone, row.stage],
  },
  {
    kind: "staff member", list: "personnel.listPersonnel", open: "personnel.getPersonnel", words: (row) => [row.id, row.fullName, row.preferredName, row.phone, row.email],
    label: (row) => row.fullName, detail: (row) => [row.department, row.employmentStatus],
  },
  {
    kind: "stay", list: "bookings.listBookings", open: "bookings.getBooking",
    words: (row) => [row.id, row.guestName, row.guestEmail, row.guestPhone, row.platformBookingId, row.propertyName],
    label: (row) => row.guestName, detail: (row) => [row.propertyName, row.checkInDate, row.checkOutDate, row.bookingStatus],
  },
];
