// What an agent is told beside the answer of a change it made or tried: what kleaf chose because
// nothing was sent, what looks wrong beside the business's other records, and what is still left
// for the person to do. None of it refuses anything, for the person may well have wanted it.
import { searchKey } from "../../../src/shared/search";
import { availabilityFor, staffDay, staffOffersTopic, toHHMM, toMin } from "../../../src/shared/schedule";
import { FREEING_APPOINTMENT_STATUSES, FREEING_BOOKING_STATUSES, FREEING_RENTAL_STATUSES } from "../../../src/shared/vocabularies";
import type { RpcName } from "../../../src/shared/rpc-catalogue";
import type { RpcResult } from "../routes/registry";
import { isEmpty } from "./agent-records";

type Row = Record<string, any>;

/** A change as its notes look at it. */
interface Change<Name extends RpcName> {
  /** What the operation answered. */
  saved: RpcResult<Name>;
  /** What the agent sent. */
  asked: Row;
  /** The record before the change; null for a new one. */
  stored: Row | null;
  read: <Read extends RpcName>(name: Read, args?: Row) => Promise<RpcResult<Read>>;
  /** The business's own date and time: YYYY-MM-DDTHH:MM. */
  now: string;
  /** Whether the agent sees prices: a note never tells what its grant hides. */
  seesPrices: boolean;
  /** Only tried, not saved: a record read back is still the one from before. */
  check: boolean;
}

const said = (...notes: Array<string | false | null | undefined>) => notes.filter((note): note is string => Boolean(note));
/** The first few of a list, and how many more there are. */
const some = (all: readonly string[], most = 3) => (all.length > most ? `${all.slice(0, most).join("; ")} and ${all.length - most} more` : all.join("; "));

/**
 * The other records of a kind that share a mark (a phone, a tax ID, a name) with the one saved. An
 * edit is only checked for the marks it changed.
 */
function doubles<Kind extends Row>(
  kind: string,
  rows: readonly Kind[],
  saved: Row,
  stored: Row | null,
  marks: Record<string, (row: Row) => string | null | undefined>,
  name: (row: Kind) => string | null | undefined,
) {
  const key = (row: Row, mark: string) => searchKey(marks[mark]!(row) ?? "").replace(/\s+/g, " ").trim();
  const fresh = Object.keys(marks).filter((mark) => key(saved, mark) && (!stored || key(stored, mark) !== key(saved, mark)));
  const found = rows.flatMap((row) => {
    const same = row.id === saved.id ? [] : fresh.filter((mark) => key(row, mark) === key(saved, mark));
    return same.length ? [`${row.id} (${name(row) || "no name"}) has the same ${same.join(" and ")}`] : [];
  });
  return found.length
    ? `This may be a double of a ${kind} that is already there: ${some(found)}. Tell the person, who can delete the one that is not needed.`
    : null;
}

const contactMarks = {
  phone: (row: Row) => row.phone,
  email: (row: Row) => row.email,
  "tax ID": (row: Row) => row.taxId,
};

const customerName = (row: Row): string | null | undefined => row.companyName || row.fullName;
const customerDoubles = (all: readonly Row[], saved: Row, stored: Row | null) => doubles("customer", all, saved, stored, { ...contactMarks, name: customerName }, customerName);

/** The lines of a sale, quote or order that are priced at nothing. */
const unpriced = (lines: readonly Row[], seesPrices: boolean) => {
  const free = lines.filter((line) => !line.unitPrice).map((line) => String(line.name ?? line.description ?? line.itemName ?? line.id));
  return seesPrices && free.length ? `Priced at 0: ${some(free)}. If that is not meant, ask the person for the price.` : null;
};

const overlaps = (l: readonly [string, string], r: readonly [string, string]) => l[0] < r[1] && r[0] < l[1];

const PERSON_PLACES_IT = "kleaf sends nothing to the supplier: the person places the order themselves.";
const LEFT_AS_DRAFT = "The document was left as a draft with no number: only the person issues it, in kleaf under Documents.";
const APPROVAL = "This order is over the business's approval threshold: it cannot be ordered or received until the person approves it.";

const NOTES: { [Name in RpcName]?: (change: Change<Name>) => string[] | Promise<string[]> } = {
  "customerSales.upsertCustomerSale": ({ saved, asked, stored, now, seesPrices }) =>
    said(
      !stored && asked.paymentStatus === undefined && asked.paidAmount == null &&
        "Recorded as paid in full, because neither paymentStatus nor paidAmount was sent. If it is still owed, set paymentStatus to unpaid with update_record.",
      asked.paymentStatus === "partial" && asked.paidAmount == null && "paymentStatus is partial and no paidAmount was sent: send how much was paid.",
      stored && saved.paymentStatus === "paid" && asked.paymentStatus === undefined && asked.paidAmount == null && stored.amount !== saved.amount &&
        "The sale's total changed and it still counts as paid in full. If the difference is still owed, send paidAmount.",
      saved.paymentStatus !== "paid" && !saved.customerId && "No customer is on this sale, so kleaf cannot say who owes it.",
      saved.date > now.slice(0, 10) && `The sale is dated in the future (${saved.date}).`,
      unpriced(saved.items, seesPrices),
    ),
  "quotes.upsertQuote": ({ saved, now, seesPrices }) =>
    said(
      !saved.customerId && "No customer is on this quote.",
      saved.validUntil && saved.validUntil < now.slice(0, 10) && `The quote is already past its last day (${saved.validUntil}).`,
      unpriced(saved.items ?? [], seesPrices),
    ),
  "quotes.convertToSale": async ({ saved, asked, read }) => {
    const quote = await read("quotes.getQuote", { id: saved.quoteId });
    const sale = saved.sale;
    return said(
      sale && `Sale ${sale.id} is recorded as ${sale.paymentStatus}, by ${sale.paymentMethod}${asked.paymentMethod ? "" : " (none was sent)"}. When it is paid, record it on the sale with update_record.`,
      quote?.validUntil && sale && quote.validUntil < sale.date && `The quote was only valid until ${quote.validUntil}.`,
    );
  },
  "quotes.updateQuoteStatus": ({ saved }) => said(saved?.status === "sent" && "kleaf sent nothing: this records that the person sent the quote."),
  "customers.upsertCustomer": async ({ saved, stored, read }) => said(customerDoubles(await read("customers.listCustomers"), saved, stored)),
  "suppliers.upsertSupplier": async ({ saved, stored, read }) =>
    said(doubles("supplier", await read("suppliers.listSuppliers"), saved, stored, { ...contactMarks, name: (row) => row.name }, (row) => row.name)),
  "crm.convertLead": async ({ saved, read }) => {
    const all = await read("customers.listCustomers");
    const customer = all.find((one) => one.id === saved.customerId);
    return said(`The lead's customer is ${saved.customerId}.`, customer && customerDoubles(all, customer, null));
  },
  "catalog.upsertCatalogItem": async ({ saved, stored, read, seesPrices }) =>
    said(
      doubles("catalog item", await read("catalog.listCatalogItems"), saved, stored, { name: (row) => row.customName }, (row) => row.customName),
      seesPrices && !saved.defaultPrice && "It has no price: a sale or a quote takes it at 0 unless a line gives one.",
    ),
  "inventory.upsertInventoryItem": async ({ saved, stored, read, seesPrices }) => {
    // The same item at two locations is two records: only its own location's are doubles.
    const here = (await read("inventory.listInventoryItems")).filter((item) => item.locationId === saved.locationId);
    return said(
      doubles("item", here, saved, stored, { SKU: (row) => row.sku, barcode: (row) => row.barcode, name: (row) => row.name }, (row) => row.name),
      seesPrices && !stored && !saved.sellingPrice && "It has no selling price: a repair order takes it at 0 unless a line gives one.",
      !stored && !saved.minimumStock && "It has no minimum stock, so kleaf never says that it runs low.",
    );
  },
  "inventory.createStockMovement": async ({ saved, read, check }) => {
    if (check) return [];
    const item = await read("inventory.getInventoryItem", { id: saved.itemId });
    if (!item || !item.minimumStock || (item.currentStock ?? 0) > item.minimumStock) return [];
    return [`${item.name} is at or under its minimum: ${item.currentStock} ${item.unit ?? ""} left, and the minimum is ${item.minimumStock}.`.replace(/ +/g, " ")];
  },
  "purchaseOrders.upsertPurchaseOrder": ({ saved, seesPrices }) =>
    said(saved.needsApproval && APPROVAL, saved.kind === "order" && unpriced(saved.items ?? [], seesPrices)),
  "purchaseOrders.updatePurchaseOrderStatus": ({ saved, asked }) => said(asked.status === "ordered" && PERSON_PLACES_IT, saved.needsApproval && APPROVAL),
  "purchaseOrders.receivePurchaseOrder": async ({ saved, asked, read, check }) => {
    if (saved.orderStatus !== "partial") return ["That is everything on the order."];
    if (check) return ["Some of the order is still to arrive after this."];
    const order = await read("purchaseOrders.getPurchaseOrder", { id: asked.id });
    const waiting = (order?.items ?? []).flatMap((line) => {
      const left = (line.quantityOrdered ?? 0) - (line.quantityReceived ?? 0);
      return left > 0 ? [`${left} of ${line.itemName ?? line.description ?? line.id}`] : [];
    });
    return said(waiting.length > 0 && `Still to arrive: ${some(waiting, 5)}.`);
  },
  "purchaseOrders.createReplenishmentDraft": ({ saved }) =>
    said(
      saved.ordersCreated > 0 && `The orders are drafts. ${PERSON_PLACES_IT}`,
      saved.skipped.length > 0 && `Not ordered, for want of a primary supplier: ${some(saved.skipped.map((item) => item.itemName), 10)}.`,
      saved.alreadyOrdered.length > 0 && `Not ordered again, for enough is on its way: ${some(saved.alreadyOrdered.map((item) => `${item.itemName} (${item.quantityOnOrder})`), 10)}.`,
      !saved.ordersCreated && !saved.skipped.length && !saved.alreadyOrdered.length && "Nothing is at or under its minimum stock, so there was nothing to order.",
    ),
  "serviceAppointments.upsertServiceAppointment": async ({ saved, read, now }) => {
    if (FREEING_APPOINTMENT_STATUSES.includes(saved.status)) return [];
    const [settings, staff, entries] = await Promise.all([
      read("settings.getSettings"),
      read("personnel.listPersonnel"),
      read("staffAvailability.listStaffAvailability"),
    ]);
    const person = staff.find((one) => one.id === saved.personnelId);
    const date = saved.scheduledStart.slice(0, 10);
    const { hours, breakTime } = staffDay({
      date,
      schedule: settings.schedule,
      weekly: person?.workingHours,
      entries: entries.filter((entry) => (person ? availabilityFor(entry, person.id) : entry.everyone)),
    });
    const start = toMin(saved.scheduledStart.slice(11, 16));
    const end = start + (saved.durationMinutes ?? 0);
    const who = person?.fullName ?? "the business";
    const outside = start < toMin(hours.from) || end > toMin(hours.to);
    return said(
      saved.scheduledStart.slice(0, 16) < now && `The appointment is in the past (it is ${now} now).`,
      !hours.open
        ? person
          ? `${who} does not work on ${date}.`
          : `The business is closed on ${date}.`
        : outside
          ? `It is outside ${who}'s hours that day (${hours.from} to ${hours.to}).`
          : breakTime && start < breakTime.to && end > breakTime.from && `It falls in ${who}'s break (${toHHMM(breakTime.from)} to ${toHHMM(breakTime.to)}).`,
      person && saved.serviceId && !staffOffersTopic(person, saved.serviceId) && `${who} is not set to do this service.`,
      !person && "No staff member is on it, so it keeps nobody's time free.",
    );
  },
  "bookings.upsertBooking": async ({ saved, asked, stored, read, seesPrices }) => {
    if (FREEING_BOOKING_STATUSES.includes(saved.bookingStatus)) return [];
    const property = searchKey(saved.propertyName ?? "");
    const nights = (row: Row) => [row.checkInDate, row.checkOutDate] as const;
    const others = (await read("bookings.listBookings")).filter(
      (one) =>
        one.id !== saved.id && !FREEING_BOOKING_STATUSES.includes(one.bookingStatus) && searchKey(one.propertyName ?? "") === property && overlaps(nights(one) as never, nights(saved) as never),
    );
    const moved = stored && (stored.checkInDate !== saved.checkInDate || stored.checkOutDate !== saved.checkOutDate);
    return said(
      others.length > 0 &&
        `The same nights are already taken${saved.propertyName ? ` at ${saved.propertyName}` : ""}: ${some(others.map((one) => `${one.id}, ${one.guestName} (${one.checkInDate} to ${one.checkOutDate})`))}. Tell the person.`,
      moved && asked.totalPrice === undefined && "The dates changed and the price and tourist tax did not: they are still those of the old dates.",
      seesPrices && !stored && !saved.totalPrice && "The stay has no price.",
    );
  },
  "rentalAgreements.upsertRentalAgreement": async ({ saved, read }) => {
    if (FREEING_RENTAL_STATUSES.includes(saved.agreementStatus)) return [];
    const days = (row: Row) => [row.pickupAt.slice(0, 10), (row.actualReturnAt ?? row.expectedReturnAt).slice(0, 10)] as const;
    const others = (await read("rentalAgreements.listRentalAgreements")).filter(
      (one) => one.publicId !== saved.publicId && one.vehicleId === saved.vehicleId && !FREEING_RENTAL_STATUSES.includes(one.agreementStatus) && overlaps(days(one), days(saved)),
    );
    return said(
      others.length > 0 && `The vehicle is already rented for some of these days: ${some(others.map((one) => `${one.publicId} (${days(one).join(" to ")})`))}. Tell the person.`,
    );
  },
  "repairOrders.completeRepairOrder": () => ["Its parts leave the stock with this. The person invoices it, in kleaf."],
  "invoices.createVehicleRentalInvoice": () => [LEFT_AS_DRAFT],
  "invoices.createVehicleSaleInvoice": () => [LEFT_AS_DRAFT],
};

/** The notes of a change. They are read after it, so a failure among them is logged and never fails the change. */
export async function changeNotes(operation: string, change: Change<any>): Promise<string[]> {
  const notes = NOTES[operation as RpcName] as ((change: Change<any>) => string[] | Promise<string[]>) | undefined;
  if (!notes || isEmpty(change.saved)) return [];
  try {
    return await notes(change);
  } catch (error) {
    console.error(`[connector] the notes of ${operation} failed:`, error);
    return [];
  }
}
