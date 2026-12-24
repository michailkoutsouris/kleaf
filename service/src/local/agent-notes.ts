// What an agent is told beside the answer of a change it made or tried: what kleaf chose because
// nothing was sent, what looks wrong beside the business's other records, and what is still left
// for the person to do. None of it refuses anything, for the person may well have wanted it.
import { searchKey } from "../../../src/shared/search";
import { addDays } from "../../../src/shared/business-dates";
import { isLateRental, rentalClashes, repairOrderClashes, shiftClashes, stayClashes } from "../../../src/shared/double-bookings";
import type { ClosureWarning } from "../../../src/shared/register-closure";
import { availabilityFor, staffDay, staffOffersTopic, toHHMM, toMin } from "../../../src/shared/schedule";
import { roundMoney } from "../../../src/shared/rounding";
import { vehicleHeadline } from "../../../src/shared/vehicle-label";
import { CLOSED_LISTING_STATUSES, FREEING_APPOINTMENT_STATUSES, FREEING_BOOKING_STATUSES, FREEING_RENTAL_STATUSES } from "../../../src/shared/vocabularies";
import { rpcEntry, type RpcName } from "../../../src/shared/rpc-catalogue";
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
  /** Whether its grant allows an operation: a note sends it to no other. */
  may: (operation: RpcName) => boolean;
  /** Whether it may read records: if not, only a new record has notes, about nothing but what the agent sent. */
  reads: boolean;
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

/** That a sale counts as paid, for what nobody said: the agent puts it right, or its person when its grant keeps it from that. */
const paidInFull = (what: string, setsIt: boolean, sale = "the sale") =>
  `${what} ${setsIt ? `If it is still owed, set paymentStatus to unpaid on ${sale} with update_record (customerSales.upsertCustomerSale).` : "You cannot see or set what was paid: if it is still owed, tell the person."}`;

/** What invoicing a repair, or closing a rental or a listing, leaves behind: its draft document, and its sale. */
async function closed({ saved: document, asked, read, seesPrices, may, check }: Pick<Change<"invoices.createRepairOrderInvoice">, "saved" | "asked" | "read" | "seesPrices" | "may" | "check">) {
  // One invoiced before has its sale already, which may be owed since; one only tried has none yet.
  const sale = (await read("customerSales.listCustomerSales")).find((one) => one.id === document.sourceSaleId);
  return [
    document.documentNumber == null && LEFT_AS_DRAFT,
    document.sourceSaleId && (!sale || sale.paymentStatus === "paid") &&
      paidInFull(
        `The sale${check ? "" : ` ${document.sourceSaleId}`} is recorded as paid in full${seesPrices ? `, by ${document.paymentMethod}${asked.paymentMethod ? "" : " (none was sent)"}` : ""}.`,
        seesPrices && may("customerSales.upsertCustomerSale"),
        check ? undefined : document.sourceSaleId,
      ),
  ];
}

/** Some of a record's lines by name, or only how many for an agent that may not read what an item is called. */
const linesOf = (lines: readonly Row[], reads: boolean) =>
  reads ? some(lines.map((line) => String(line.name ?? line.itemName ?? line.description ?? line.id))) : `${lines.length} of the lines`;

/** The lines of a sale, quote or order that are priced at nothing. */
const unpriced = (lines: readonly Row[], { seesPrices, reads }: Pick<Change<RpcName>, "seesPrices" | "reads">) => {
  const free = lines.filter((line) => !line.unitPrice);
  return seesPrices && free.length ? `Priced at 0: ${linesOf(free, reads)}. If that is not meant, ask the person for the price.` : null;
};

const rentalWords = (rentals: RpcResult<"rentalAgreements.listRentalAgreements">, today: string) =>
  some(
    rentals.map((one) => {
      const days = [one.pickupAt, isLateRental(one, today) ? `${today}, late and still out` : one.actualReturnAt || one.expectedReturnAt || "no return day set"];
      return `${one.publicId} (${days.join(" to ")})`;
    }),
  );

const orderWords = (orders: RpcResult<"repairOrders.listRepairOrders">) => some(orders.map((one) => `${one.publicId} (opened ${one.openedAt})`));

/** A staff member's day (the business's when nobody is named): their hours, their break, and what to call them. */
async function dayOf(read: Change<RpcName>["read"], date: string, personnelId: string | null | undefined) {
  const [settings, staff, entries] = await Promise.all([read("settings.getSettings"), read("personnel.listPersonnel"), read("staffAvailability.listStaffAvailability")]);
  const person = staff.find((one) => one.id === personnelId);
  const day = staffDay({
    date,
    schedule: settings.schedule,
    weekly: person?.workingHours,
    entries: entries.filter((entry) => (person ? availabilityFor(entry, person.id) : entry.everyone)),
  });
  return { ...day, person, who: person?.fullName ?? "the business" };
}

const CLOSURE_WORDS: Record<ClosureWarning["type"], string> = { sales_total_mismatch: "total takings", card_sales_mismatch: "card takings", cash_total_mismatch: "cash in the drawer" };

const PERSON_PLACES_IT = "kleaf sends nothing to the supplier: the person places the order themselves.";
const LEFT_AS_DRAFT = "The document was left as a draft with no number: only the person issues it, in kleaf under Invoicing.";
const APPROVAL = "This order is over the business's approval threshold: it cannot be ordered or received until the person approves it.";

/** The actions whose own notes say why there was nothing to do, each with what an agent that may not read is told of it. */
export const WHY_IDLE: Partial<Record<string, string>> = {
  "purchaseOrders.createReplenishmentDraft": "Nothing was ordered: ask the person to look in kleaf at what is low, and at what is on order already.",
} satisfies { [Name in RpcName]?: string };

const NOTES: { [Name in RpcName]?: (change: Change<Name>) => string[] | Promise<string[]> } = {
  "customerSales.upsertCustomerSale": ({ saved, asked, stored, now, seesPrices, reads }) =>
    said(
      !stored && asked.paymentStatus === undefined && asked.paidAmount == null &&
        paidInFull(seesPrices ? "Recorded as paid in full, because neither paymentStatus nor paidAmount was sent." : "Recorded as paid in full.", seesPrices),
      stored && !seesPrices && asked.items !== undefined && "The sale's lines changed, so its total may have too: ask the person to check what was paid.",
      asked.paymentStatus === "partial" && asked.paidAmount == null && "paymentStatus is partial and no paidAmount was sent: send how much was paid.",
      seesPrices && stored?.paymentStatus === "paid" && saved.paymentStatus === "partial" && asked.paymentStatus === undefined && asked.paidAmount == null &&
        `The sale was paid in full, and its total went up: ${roundMoney(saved.amount - saved.returnedAmount - saved.paidAmount, saved.currency)} is owed now. If the customer has paid that too, record it with customerSales.recordPayment.`,
      seesPrices && saved.paymentStatus !== "paid" && !saved.customerId && "No customer is on this sale, so kleaf cannot say who owes it.",
      saved.date > now.slice(0, 10) && `The sale is dated in the future (${saved.date}).`,
      unpriced(saved.items, { seesPrices, reads }),
    ),
  "recurringSales.upsertRecurringSale": ({ saved, seesPrices, reads }) => said(unpriced(saved.items, { seesPrices, reads })),
  "customerSales.recordReturn": async ({ saved, asked, read, check }) => {
    const back = saved.returns.find((one) => one.id === saved.returnId);
    const { document } = check ? { document: null } : await read("customerSales.getReturnOptions", { id: saved.id });
    return said(
      back && back.refundAmount > 0
        ? `${back.refundAmount} is recorded as paid back by ${back.refundMethod}${asked.refundMethod ? "" : ", as the sale was paid (no refundMethod was sent)"}: the person hands it over.`
        : "Nothing is paid back: it lowers what the customer still owes.",
      document && `The sale has ${document.kind} ${document.number}: only the person issues the credit note, in kleaf under Returns on the sale.`,
    );
  },
  "quotes.upsertQuote": ({ saved, now, seesPrices, reads }) =>
    said(
      !saved.customerId && "No customer is on this quote.",
      saved.validUntil && saved.validUntil < now.slice(0, 10) && `The quote is already past its last day (${saved.validUntil}).`,
      unpriced(saved.items ?? [], { seesPrices, reads }),
    ),
  "quotes.convertToSale": async ({ saved, asked, read, seesPrices }) => {
    const quote = await read("quotes.getQuote", { id: saved.quoteId });
    const sale = saved.sale;
    return said(
      sale && seesPrices && `Sale ${sale.id} is recorded as ${sale.paymentStatus}, by ${sale.paymentMethod}${asked.paymentMethod ? "" : " (none was sent)"}. When it is paid, record that with customerSales.recordPayment.`,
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
  "inventory.transferStock": ({ saved, check }) =>
    said(
      saved.destinationCreated &&
        `The item was not kept there yet, so it now has a record of its own at that location${check ? "" : ` (${saved.destinationItemId})`}, with the same SKU. The two are one product at two locations, not a double.`,
    ),
  "priceLists.upsertPriceList": async ({ saved, stored, read }) =>
    said(doubles("price list", await read("priceLists.listPriceLists"), saved, stored, { name: (row) => row.name }, (row) => row.name)),
  "recurringExpenses.upsertRecurringExpense": async ({ saved, stored, read }) =>
    said(doubles("recurring expense", await read("recurringExpenses.listRecurringExpenses"), saved, stored, { name: (row) => row.name }, (row) => row.name)),
  "vehicles.upsertVehicle": async ({ saved, stored, read }) => {
    const letters = (text: string | null | undefined) => text?.replace(/[^\p{L}\p{N}]/gu, "");
    return said(
      doubles("vehicle", await read("vehicles.listVehicles"), saved, stored, { plate: (row) => letters(row.licensePlate), VIN: (row) => letters(row.vin) }, (row) => vehicleHeadline(row) || row.licensePlate),
    );
  },
  "registerClosures.upsertRegisterClosure": ({ saved, reads }) =>
    said(
      // Said whether it does or not: the difference would tell the day's sales.
      !reads && "Ask the person to look at the closure in kleaf: it says there whether it adds up with the day's sales.",
      reads && saved.warnings.length > 0 &&
        `It does not add up with what kleaf has for the day: ${saved.warnings.map((one) => `${CLOSURE_WORDS[one.type]} ${one.declared}, and ${one.expected} expected`).join("; ")}. Tell the person, who counts again or finds the payment that is missing.`,
    ),
  "crm.addActivity": ({ check }) => said(!check && "The lead counts as changed: `record` has its new version for the next change of it."),
  "shifts.upsertShift": async ({ saved, read }) => {
    const [near, { hours, who }] = await Promise.all([
      read("shifts.listShifts", { from: addDays(saved.date, -1), to: addDays(saved.date, 1), personnelId: saved.personnelId }),
      dayOf(read, saved.date, saved.personnelId),
    ]);
    const others = shiftClashes(saved, near);
    return said(
      others.length > 0 && `${who} already has a shift then: ${some(others.map((one) => `${one.id} (${one.date}, ${one.startTime} to ${one.endTime})`))}. Tell the person.`,
      !hours.open && `By their hours and time off, ${who} does not work on ${saved.date}.`,
    );
  },
  "inventory.createStockMovement": async ({ saved, read, check }) => {
    if (check) return [];
    const item = await read("inventory.getInventoryItem", { id: saved.itemId });
    if (!item || !item.minimumStock || (item.currentStock ?? 0) > item.minimumStock) return [];
    return [`${item.name} is at or under its minimum: ${item.currentStock} ${item.unit ?? ""} left, and the minimum is ${item.minimumStock}.`.replace(/ +/g, " ")];
  },
  "calendar.upsertCalendarEvent": ({ saved, asked, stored }) =>
    said(
      stored?.endAt && asked.startAt !== undefined && asked.endAt === undefined && stored.startAt !== saved.startAt &&
        "Only the start was sent, so the event still ends when it did: send endAt too if all of it moved.",
    ),
  "purchaseOrders.upsertPurchaseOrder": ({ saved, seesPrices, reads }) => {
    const none = saved.kind === "order" ? (saved.items ?? []).filter((line) => !line.quantityOrdered) : [];
    return said(
      saved.needsApproval && APPROVAL,
      none.length > 0 && `Ordered 0 of: ${linesOf(none, reads)}. Send quantityOrdered for how many.`,
      saved.kind === "order" && unpriced(saved.items ?? [], { seesPrices, reads }),
    );
  },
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
      saved.alreadyOrdered.length > 0 && `Not ordered again, for enough is on an order already (a draft not placed yet counts too): ${some(saved.alreadyOrdered.map((item) => `${item.itemName} (${item.quantityOnOrder})`), 10)}.`,
      saved.notLow.length > 0 && `Not ordered, for there is more than the minimum of them: ${some(saved.notLow.map((item) => item.itemName), 10)}. To order them all the same, use purchaseOrders.upsertPurchaseOrder.`,
      !saved.ordersCreated && !saved.skipped.length && !saved.alreadyOrdered.length && !saved.notLow.length && "Nothing is at or under its minimum stock, so there was nothing to order.",
    ),
  "serviceAppointments.upsertServiceAppointment": async ({ saved, stored, read, now, seesPrices }) => {
    if (FREEING_APPOINTMENT_STATUSES.includes(saved.status)) return [];
    const date = saved.scheduledStart.slice(0, 10);
    const { hours, breakTime, person, who } = await dayOf(read, date, saved.personnelId);
    const start = toMin(saved.scheduledStart.slice(11, 16));
    const end = start + (saved.durationMinutes ?? 0);
    const another = stored && saved.serviceId && stored.serviceId !== saved.serviceId;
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
      another && !seesPrices && stored.totalPrice !== saved.totalPrice && "The service changed, and the price is now the new one's. Tell the person, in case another price was agreed.",
      another && stored.durationMinutes === saved.durationMinutes &&
        `The service changed and the length did not: it still takes ${saved.durationMinutes} minutes. Send durationMinutes if this service takes longer or less.`,
      !person && "No staff member is on it, so it keeps nobody's time free.",
    );
  },
  "bookings.upsertBooking": async ({ saved, asked, stored, read, seesPrices }) => {
    if (FREEING_BOOKING_STATUSES.includes(saved.bookingStatus)) return [];
    const others = stayClashes(saved, await read("bookings.listBookings"));
    const moved = stored && (stored.checkInDate !== saved.checkInDate || stored.checkOutDate !== saved.checkOutDate);
    return said(
      others.length > 0 &&
        `The same nights are already taken${saved.propertyName ? ` at ${saved.propertyName}` : ""}: ${some(others.map((one) => `${one.id}, ${one.guestName} (${one.checkInDate} to ${one.checkOutDate})`))}. Tell the person.`,
      moved && asked.totalPrice === undefined && "The dates changed and the price and tourist tax did not: they are still those of the old dates.",
      seesPrices && !stored && !saved.totalPrice && "The stay has no price.",
    );
  },
  "rentalAgreements.upsertRentalAgreement": async ({ saved, read, now, seesPrices }) => {
    if (FREEING_RENTAL_STATUSES.includes(saved.agreementStatus)) return [];
    const today = now.slice(0, 10);
    const [rentals, orders] = await Promise.all([read("rentalAgreements.listRentalAgreements"), read("repairOrders.listRepairOrders")]);
    const clashes = rentalClashes(saved, { rentals, orders }, today);
    return said(
      clashes.rentals.length > 0 && `The vehicle is already rented for some of these days: ${rentalWords(clashes.rentals, today)}. Tell the person.`,
      clashes.orders.length > 0 && `The vehicle has an open repair order: ${orderWords(clashes.orders)}. Tell the person.`,
      seesPrices && !saved.dailyRate && "The rental has no daily rate, so it charges nothing.",
    );
  },
  "repairOrders.upsertRepairOrder": async ({ saved, asked, read, now }) => {
    const today = now.slice(0, 10);
    const [rentals, orders] = await Promise.all([read("rentalAgreements.listRentalAgreements"), read("repairOrders.listRepairOrders")]);
    const clashes = repairOrderClashes(saved, { rentals, orders }, today);
    return said(
      clashes.rentals.length > 0 && `The vehicle is out on rental the day the order was opened: ${rentalWords(clashes.rentals, today)}. Tell the person.`,
      clashes.orders.length > 0 && `The vehicle already has an open repair order: ${orderWords(clashes.orders)}. Tell the person.`,
      // An edit sends its status along, so it cannot say that the customer accepted anew.
      asked.status === "approved" && saved.acceptedTotal !== saved.totalAmount &&
        "What the customer accepted is still an earlier total. If they said yes to this one, send approved with repairOrders.updateRepairOrderStatus.",
    );
  },
  "repairOrders.upsertJobHours": ({ saved, now }) => said(saved.date > now.slice(0, 10) && `The hours are dated in the future (${saved.date}).`),
  "repairOrders.completeRepairOrder": ({ saved }) =>
    said(
      saved.items.some((line) => line.lineType === "part" && line.inventoryItemId) &&
        "Parts not taken before leave the stock with this. A part already taken is not taken again, even if its quantity changed since: correct that with inventory.createStockMovement.",
      "When the person wants it invoiced, invoices.createRepairOrderInvoice leaves a draft that only they issue.",
    ),
  "vehicleSalesListings.upsertVehicleSalesListing": async ({ saved, read, seesPrices }) => {
    if (CLOSED_LISTING_STATUSES.includes(saved.listingStatus as never)) return [];
    const others = (await read("vehicleSalesListings.listVehicleSalesListings")).filter(
      (one) => one.publicId !== saved.publicId && one.vehicleId === saved.vehicleId && !CLOSED_LISTING_STATUSES.includes(one.listingStatus as never),
    );
    return said(
      others.length > 0 && `The vehicle already has a listing: ${some(others.map((one) => `${one.publicId} (${one.listingStatus})`))}. Tell the person, who can keep one.`,
      seesPrices && saved.askingPrice != null && saved.minimumPrice != null && saved.askingPrice < saved.minimumPrice &&
        `The asking price (${saved.askingPrice}) is below the least it may sell for (${saved.minimumPrice}).`,
    );
  },
  "invoices.createCustomerSaleInvoice": ({ saved }) => said(saved.documentNumber == null && LEFT_AS_DRAFT),
  "invoices.createRepairOrderInvoice": async (change) => said(...(await closed(change))),
  "invoices.createVehicleRentalInvoice": async (change) => {
    const { asked, read, now, seesPrices } = change;
    const rental = await read("rentalAgreements.getRentalAgreement", { id: asked.id });
    const returned = String(asked.actualReturnAt ?? "").slice(0, 10);
    return said(
      ...(await closed(change)),
      rental && returned && returned < rental.pickupAt.slice(0, 10) && `The return (${returned}) is before the pickup (${rental.pickupAt.slice(0, 10)}).`,
      returned > now.slice(0, 10) && `The return is in the future (${returned}).`,
      rental?.pickupMileage != null && asked.returnMileage != null && asked.returnMileage < rental.pickupMileage && `The mileage at the return (${asked.returnMileage}) is below the one at the pickup (${rental.pickupMileage}).`,
      seesPrices && (rental?.depositAmount ?? 0) > 0 && `The rental has a deposit of ${rental!.depositAmount}, which is not taken off the sale: the person settles it with the customer.`,
    );
  },
  "invoices.createVehicleSaleInvoice": async (change) => {
    const { asked, read, seesPrices } = change;
    const listing = await read("vehicleSalesListings.getVehicleSalesListing", { id: asked.id });
    return said(
      ...(await closed(change)),
      seesPrices && listing?.minimumPrice != null && asked.soldPrice < listing.minimumPrice && `The price (${asked.soldPrice}) is below the least the listing may sell for (${listing.minimumPrice}).`,
    );
  },
};

const READING_OFF = new Error("reading records is off");

/** The notes of a change. They are read after it, so a failure among them is logged and never fails the change. */
export async function changeNotes(operation: string, change: Change<any>): Promise<string[]> {
  const notes = NOTES[operation as RpcName] as ((change: Change<any>) => string[] | Promise<string[]>) | undefined;
  if (!notes || isEmpty(change.saved)) return [];
  const { action, getter } = rpcEntry(operation)!.entry;
  if (!change.reads && (change.stored || action || !getter)) return [];
  try {
    return await notes(change.reads ? change : { ...change, read: () => Promise.reject(READING_OFF) });
  } catch (error) {
    if (error === READING_OFF) return [];
    console.error(`[connector] the notes of ${operation} failed:`, error);
    return [];
  }
}
