// What an agent is told when a call does not go through: one shape for every failure, whoever
// answers it (a tool, the local service, or the bridge while the app can't be reached). It says
// what happened (`code`, `message`), why (`reason`), what to do now (`next`) and whether the call
// is worth sending again (`retry`), so an agent never has to guess from a sentence. The window
// words its own failures (src/lib/errors.ts); this is only for agents, in English.
import type { ErrorCode, NotAllowedDetails } from "../../../src/shared/errors";
import { rpcEntry, RPC_NAMES, type RpcName } from "../../../src/shared/rpc-catalogue";
import { isRpcError, RpcError } from "../lib/rpc-error";
import { SEARCHABLE, STATUS_OPERATIONS } from "./agent-operations";

/**
 * Whether the call is worth sending again: once what `next` names is fixed, after a wait, only
 * once the person has done something in kleaf, or not at all.
 */
type AgentRetry = "after_fixing" | "after_waiting" | "after_person" | "never";

/** The codes only an agent sees, beside the service's own (src/shared/errors.ts). */
type AgentErrorCode = ErrorCode | "BUSINESS_RULE" | "OTHER_USER" | "OTHER_SESSION";

export interface AgentFailure {
  error: {
    code: AgentErrorCode;
    /** What happened, in one sentence. */
    message: string;
    /** Why kleaf answers this way. */
    reason: string;
    /** What the agent does now. */
    next: string;
    retry: AgentRetry;
    retryAfterSeconds?: number;
    /** The operation the call named, when it named one. */
    operation?: string;
    details?: unknown;
  };
}

const PERSON = "Tell the person";

/** What the call that failed was about: the failure's words name its operation and record. */
export interface FailedCall {
  tool?: string;
  operation?: string;
  id?: string;
  /** False when the agent's grant does not let it read records. */
  canRead?: boolean;
}

type Guide = {
  code?: AgentErrorCode;
  /** In place of the service's own words, where they fit another case. */
  message?: string;
  reason: string;
  next: string;
  retry: AgentRetry;
  retryAfterSeconds?: number;
  details?: unknown;
};

/** The operation that reads one record back, as an instruction: by its getter, or by the module's list. */
function readAgain({ operation, id }: FailedCall) {
  const module = operation?.split(".")[0];
  const getter = operation ? rpcEntry(operation)?.entry.getter : undefined;
  const which = id ? ` ${id}` : " the record";
  return getter ? `Read${which} again with read_records (${module}.${getter})` : `Read${which} again with read_records`;
}

/** Where the records of a kind find_records does not search are listed, by the name a refusal gives the kind. */
export const LISTED_IN: Record<string, RpcName> = {
  Sale: "customerSales.listCustomerSales",
  Location: "locations.listLocations",
  Category: "inventory.listInventoryCategories",
  "Price list": "priceLists.listPriceLists",
  "Recurring expense": "recurringExpenses.listRecurringExpenses",
  "Recurring sale": "recurringSales.listRecurringSales",
  Rental: "rentalAgreements.listRentalAgreements",
  "Vehicle listing": "vehicleSalesListings.listVehicleSalesListings",
  "Register closure": "registerClosures.listRegisterClosures",
  "Check-in entry": "checkInLog.listEntries",
  Shift: "shifts.listShifts",
  "Job hours": "repairOrders.listJobHours",
  Calendar: "calendar.listCalendarPageData",
  "Calendar event": "calendar.listCalendarPageData",
  Report: "reports.listReports",
  Template: "catalog.listTemplates",
  "Serial number": "tracking.listSerials",
  "Order line": "purchaseOrders.getPurchaseOrder",
};

/** The list beside the operation a call named, when find_records does not search its kind of record. */
function listBeside(operation: string | undefined): RpcName | undefined {
  const [module, own] = (operation ?? "").split(".");
  const reads = `${module}.${(operation && rpcEntry(operation)?.entry.getter) ?? own}`;
  if (SEARCHABLE.some(({ list, open }) => reads === list || reads === open)) return undefined;
  return RPC_NAMES.find((name) => name === reads && name.includes(".list")) ?? RPC_NAMES.find((name) => name.startsWith(`${module}.list`));
}

/** How to find the record a call named and kleaf does not have. */
function whereFound(error: RpcError, call: FailedCall) {
  const kind = error.params?.record;
  const list = kind ? LISTED_IN[String(kind)] : listBeside(call.operation);
  return list ? ` in ${list} (read_records)` : " with find_records, by its name, number or phone";
}

const NOT_ALLOWED: { [Why in NotAllowedDetails["why"]]: (details: Extract<NotAllowedDetails, { why: Why }>) => Guide } = {
  area_off: ({ area }) => ({
    reason: `The person who runs kleaf decides which parts of the business each agent reaches, and ${area} is off for you.`,
    next: `Do what you can without it, and tell the person they can switch ${area} on for you in Settings > Agents, under Advanced.`,
    retry: "after_person",
  }),
  reading_off: () => ({
    reason: "The person who runs kleaf has switched reading off for you.",
    next: 'Tell the person: "Read records" is off for you in Settings > Agents.',
    retry: "after_person",
  }),
  changing_off: () => ({
    reason: "The person who runs kleaf lets you read but not change anything.",
    next: 'Tell the person what you would add or change, so they can do it, or switch on "Add and change records" for you in Settings > Agents.',
    retry: "after_person",
  }),
  prices_off: ({ whole }) =>
    whole
      ? {
          reason: "This is about money and needs an amount, and you cannot see or set prices, costs or money totals.",
          next: 'Do what you can without it, and tell the person: "See prices" is off for you in Settings > Agents.',
          retry: "after_person",
        }
      : {
          reason: "You cannot see prices, costs or money totals, so you cannot set them or replace a record that holds them.",
          next:
            "Leave money fields out. To change the other fields of a record that has prices, use update_record, which keeps its prices as they are. " +
            'If the task needs prices, tell the person that "See prices" is off for you in Settings > Agents.',
          retry: "after_fixing",
        },
  never_for_agents: () => ({
    reason:
      "No agent may do this, whatever its grant: deleting, importing, undoing History, changing settings or grants, and issuing documents stay with the person.",
    next: "Tell the person what to do in kleaf themselves. Do not look for another way around it.",
    retry: "never",
  }),
  wrong_tool: ({ tool }) => ({
    reason: "read_records only reads, and change_records only adds or changes, so that your client can tell them apart.",
    next: `Send the same operation and arguments to ${tool}.`,
    retry: "after_fixing",
  }),
};

const TRACKED = "This item is tracked by serial number or by lot, so every movement of it says which units it moves.";
const PICK_UNITS =
  "Give `serials` (one for each unit) or `lots` (each with its lotNumber and quantity) that add up to the quantity. tracking.listSerials and tracking.listLots show the ones in stock. Ask the person which units it is if you do not know.";
const CLOSED_STAYS = "A record that was completed, invoiced, sold or cancelled stays as it was, so that stock and documents keep adding up.";

/**
 * The way out of the service's own refusals that an agent can do something about, by the refusal's
 * words as the service writes them (tests/agent-errors.test.ts checks that it still does).
 */
export const WAYS_OUT: Record<string, { reason: string; next: string; retry?: AgentRetry; code?: AgentErrorCode }> = {
  "This record is closed and cannot be edited": {
    reason: CLOSED_STAYS,
    next: "Read its status, and tell the person what you would change. If they want it, the operation that changes its status can often reopen it first.",
    retry: "after_person",
  },
  'Insufficient stock for "{{item}}"': {
    reason: "This would take more out of stock than there is, and the item is not allowed below zero.",
    next:
      "Read the item (inventory.getInventoryItem) and tell the person what is left. If goods came in, receive their order with purchaseOrders.receivePurchaseOrder, or add them with inventory.createStockMovement, and then send this again.",
  },
  "Not enough stock for this sale (in stock / needed): {{items}}": {
    reason: "A sale takes its items out of stock at once, and there are fewer than it needs.",
    next:
      "Tell the person what is short, and ask whether to sell less. If goods came in, receive their order with purchaseOrders.receivePurchaseOrder, or add them with inventory.createStockMovement, and then send this again.",
  },
  'Change the stock of "{{item}}" with a stock movement or a count, not by editing the item': {
    reason: "Every change of stock is recorded with its cause, so an item's own fields do not change it.",
    next: "Leave currentStock out. To add or take out stock, use inventory.createStockMovement; to set it to what was counted, use inventory.reconcileStockCount.",
  },
  '"{{item}}" is serial/lot-tracked: change its stock with a movement carrying serial/lot detail': { reason: TRACKED, next: `Use inventory.createStockMovement. ${PICK_UNITS}` },
  '"{{item}}" is serial/lot-tracked: adjust it with a stock movement carrying serial/lot detail, not a count': {
    reason: TRACKED,
    next: `Leave the item out of the count, and correct it with inventory.createStockMovement. ${PICK_UNITS}`,
  },
  '"{{item}}" is serial-tracked: give {{count}} serial numbers ({{given}} given)': { reason: TRACKED, next: PICK_UNITS },
  '"{{item}}" is serial-tracked: pick {{count}} serial numbers': { reason: TRACKED, next: PICK_UNITS },
  '"{{item}}" is lot-tracked: lot allocations must total {{quantity}} ({{total}} given)': { reason: TRACKED, next: PICK_UNITS },
  '"{{item}}" is lot-tracked: allocate {{quantity}} across its lots': { reason: TRACKED, next: PICK_UNITS },
  "Serial {{serial}} is not in stock": {
    reason: "That unit was sold or taken out already, or its number is mistyped.",
    next: "Look the number up with tracking.lookupSerial, or list the units in stock with tracking.listSerials.",
  },
  "Serial {{serial}} is already in stock": {
    reason: "A serial number names one unit, and that one is there already.",
    next: "Look it up with tracking.lookupSerial, and ask the person to check the number on the goods.",
  },
  "Tracking mode can only change while the item's stock is 0": {
    reason: "Units that are already in stock have no serial numbers or lots to go by.",
    next: "Tell the person: the stock has to be taken out first, and added again with its serial numbers or lots.",
    retry: "after_person",
  },
  "The item is already at that location": {
    reason: "An item with stock at two locations is two records, and this one is of the location you named.",
    next: "Read the item for its locationId, and give another toLocationId from locations.listLocations.",
  },
  "Purchase order cannot receive items in its current status": {
    reason: "Goods are received on an order that was placed: a draft was not, and a cancelled or fully received one waits for nothing.",
    next: "Read the order. If it is a draft and the person says it was placed, set it to ordered with purchaseOrders.updatePurchaseOrderStatus, then receive it with the version that gives.",
  },
  "Only purchase orders can receive items": { reason: "This is an expense, which has an amount and no goods.", next: "Find the purchase order with purchaseOrders.listPurchaseOrders, where kind is order." },
  "Line {{line}} appears more than once": { reason: "A line is one row of its record, and is sent once.", next: "Send the line once. To add another like it, leave its id out." },
  "Line {{line}} belongs to another record": {
    code: "VALIDATION_ERROR",
    reason: "A line keeps its id inside the record it was read in, and does not move to another.",
    next: "Leave the id out to add the line here. To change a line of this record, read the record and send the id that line has there.",
  },
  "Order line {{line}} cannot receive more than was ordered": {
    reason: "An order takes in what it ordered and no more.",
    next: "Read the order: a line still waits for quantityOrdered less quantityReceived. If more came, tell the person, and add the rest with inventory.createStockMovement if they keep it.",
  },
  'Already received of "{{item}}": {{received}}. The line cannot be removed or order less': {
    reason: "Goods that came in stay on the order they came in on.",
    next: "Read the order, and keep that line with its itemId and at least its quantityReceived. If the rest is not coming, set quantityOrdered to quantityReceived.",
  },
  "This purchase order requires approval first": {
    reason: "The order is over the amount the business wants approved.",
    next:
      "Ask the person whether they approve this order. Only if they say yes, run purchaseOrders.approvePurchaseOrder, and then send this again with the version it gives. " +
      "An order that is not saved yet cannot be approved: save it first with no status, as a draft.",
    retry: "after_person",
  },
  "Catalog item {{item}} is not available": {
    reason: "A line sells an item of the catalog, whose ids start with PSV-. An inventory item (ITM-) is what the catalog item uses up, and cannot be sold by itself.",
    next: "Find the catalog item with search_catalog. If there is none, ask the person whether to add it with catalog.upsertCatalogItem.",
  },
  'Serials or lots can only be chosen for a line that takes one tracked item ("{{product}}")': {
    reason: "The product of this line takes no tracked stock item, or more than one, so kleaf picks the units itself.",
    next: "Send serials and lots of that line as empty lists.",
  },
  '"{{product}}" takes goods with serial numbers or lots, which are chosen on each sale. It cannot be in a recurring sale': {
    reason: "The sales of a recurring one are created without their form, so nobody would see which units left.",
    next: "Leave that item out of the recurring sale, and record each sale of it with customerSales.upsertCustomerSale.",
  },
  "This recurring sale has ended. Give it a later end to create more sales": {
    reason: "It made as many sales as it was to make, or its last date has passed.",
    next: "Ask the person whether it goes on. If it does, send its recurrence with a later until, a higher count or neither, with update_record (recurringSales.upsertRecurringSale).",
    retry: "after_person",
  },
  "Only a product that is not made in house is sold from a stock item": {
    code: "VALIDATION_ERROR",
    reason: "A service has no stock, a bundle takes that of its items, and a product made in house that of its components.",
    next: "Leave inventoryItemId out. For a product made in house, the person links its components in kleaf.",
  },
  'Catalog item "{{item}}" is inactive': {
    reason: "The business no longer sells this item.",
    next: "Ask the person whether to sell another one, or to set isActive to true on it with update_record (catalog.upsertCatalogItem).",
    retry: "after_person",
  },
  "A register closure already exists for this date and location": {
    reason: "A day is closed once at each location.",
    next: "Find it with registerClosures.listRegisterClosures, and correct it with update_record if the person wants that.",
  },
  "{{paid}} is already paid, which is more than the total of {{total}}. Lower or remove a payment first": {
    reason: "Money that was paid does not go away when a total is lowered.",
    next:
      "Ask the person what was really paid. If it was only the new total and you may set prices, send the change again with paymentStatus paid, which lowers or removes the latest payments to match. " +
      "If goods came back, record that with customerSales.recordReturn instead: it pays back what is due. If you may not, tell the person.",
  },
  "The payment is more than the {{open}} still owed": {
    code: "VALIDATION_ERROR",
    reason: "A payment covers what is owed on its own sale, order or expense, and no more.",
    next: "Ask the person how much was paid for this one. What was paid for another sale or bill is recorded on that one.",
  },
  "{{refunded}} of this sale was paid back, so its payments cannot come to less. Delete the return first": {
    reason: "The money paid back for a return came out of the sale's payments.",
    next: "Tell the person: only they can delete a return, in kleaf under Returns on the sale.",
    retry: "after_person",
  },
  "Goods of this sale came back, so its items cannot change. Delete the return first": {
    reason: "What came back was worked out from the sale's items as they are.",
    next: "Send the change without items to keep them. For other items, record a new sale; only the person can delete the return, in kleaf under Returns on the sale.",
  },
  'Of "{{item}}", at most {{quantity}} can still come back': {
    code: "VALIDATION_ERROR",
    reason: "No more can come back than was sold, less what is back already.",
    next: "Read the sale: its items say how many were sold, and its returns how many are back already. Ask the person how many came back.",
  },
  'Name the {{count}} serial numbers of "{{item}}" that came back, out of {{units}}': {
    code: "VALIDATION_ERROR",
    reason: "Each unit has its own serial number, and only some of them came back.",
    next: "Ask the person which ones came back, and send them in the line's serials.",
  },
  'Say how much of the {{quantity}} of "{{item}}" came back from each lot, out of {{units}}': {
    code: "VALIDATION_ERROR",
    reason: "The line was taken from more than one lot, and only some of it came back.",
    next: "Ask the person for the lot numbers on the goods, and send them in the line's lots with their quantities.",
  },
  "Serial {{serial}} did not leave with this line": {
    code: "VALIDATION_ERROR",
    reason: "A return takes back the units its own sale line sold.",
    next: "Read the sale for the serials of each line, and ask the person which sale the unit was sold on.",
  },
  "Lot {{lot}} did not leave with this line": {
    code: "VALIDATION_ERROR",
    reason: "A return takes back the lots its own sale line sold.",
    next: "Read the sale for the lots of each line, and ask the person for the lot number on the goods.",
  },
  "Goods of this sale came back on {{date}}, so it cannot be dated later": {
    code: "VALIDATION_ERROR",
    reason: "Goods cannot come back before they were sold.",
    next: "Ask the person which day the sale was made. If the return's date is wrong, only they can delete it, in kleaf under Returns on the sale.",
  },
  "A vehicle's sale cannot be returned here": {
    reason: "A sold vehicle belongs to its buyer, with its papers.",
    next: "Tell the person: they take it back by changing the vehicle's ownership, and issue the credit note under Invoicing.",
    retry: "after_person",
  },
  "Nothing is owed on this record any more": { reason: "Everything on it is recorded as paid.", next: "Read the record for its payments, and tell the person. To correct one, send its paymentId.", retry: "after_person" },
  "This order is cancelled, so nothing more is paid for it": { reason: "A cancelled order is owed nothing.", next: "Ask the person which order or expense was paid.", retry: "after_person" },
  "This customer has no outstanding balance": { reason: "Everything this customer bought is recorded as paid.", next: "There is nothing to remind them of. Tell the person.", retry: "never" },
  "Only rental-fleet vehicles can be rented": {
    reason: "A vehicle is a customer's own, for sale or for rent, and this one is not for rent.",
    next: "Choose one from vehicles.listVehicles where ownership is rental_fleet. Change a vehicle's ownership only if the person asks for it.",
  },
  "Only dealer-stock vehicles can have sales listings": {
    reason: "A vehicle is a customer's own, for sale or for rent, and this one is not for sale.",
    next: "Choose one from vehicles.listVehicles where ownership is dealer_stock. Change a vehicle's ownership only if the person asks for it.",
  },
  "Only dealer-stock vehicles can be sold from a listing": { reason: "The vehicle is no longer the business's own to sell.", next: "Read the vehicle, and tell the person what its ownership says.", retry: "after_person" },
  "Withdrawn vehicle sales listings cannot be sold or invoiced": {
    reason: CLOSED_STAYS,
    next: "If the person wants to sell it, set the listing to available with vehicleSalesListings.updateVehicleSalesListingStatus first.",
  },
  "Only open rental agreements can be closed and invoiced": {
    reason: "The rental was already closed or cancelled.",
    next: "Read the rental for its status, and tell the person. A cancelled one is reopened first, with rentalAgreements.updateRentalAgreementStatus, if they want that.",
    retry: "after_person",
  },
  "This staff member cannot perform the appointment topic.": {
    reason: "A staff member does the services chosen for them, and this is not one of them.",
    next: "Give another staffId: in personnel.listPersonnel, one whose bookableServiceIds hold the service, or are empty (they do every service). Let the person choose.",
  },
  "This staff member works at another location than this service": {
    reason: "The service is offered at one location, and this staff member works at another.",
    next: "Give another staffId: in personnel.listPersonnel, one whose locationId is the service's. Let the person choose.",
  },
  "Only an open repair order can be completed": {
    reason: CLOSED_STAYS,
    next: "Read its status. A cancelled one is reopened first, with repairOrders.updateRepairOrderStatus, if the person wants that.",
  },
  "Only an open or completed repair order can be invoiced": {
    reason: CLOSED_STAYS,
    next: "Read its status. A cancelled one is reopened first, with repairOrders.updateRepairOrderStatus, if the person wants that.",
  },
  "Repair order must have a customer to invoice": {
    reason: "The invoice or receipt of a repair names who it is for, and this order has no customer, or one that was deleted.",
    next: "Ask the person whose vehicle it is, set customerId on the order with update_record (repairOrders.upsertRepairOrder), and send this again with the version that gives.",
  },
  "Appointment vehicle missing": {
    reason: "A repair order is for a vehicle, and this appointment names none.",
    next: "Set vehicleId on the appointment with update_record (serviceAppointments.upsertServiceAppointment), then convert it with the version that gives.",
  },
  "Only an upcoming appointment can be converted to a repair order": { reason: "The appointment was completed, cancelled or missed.", next: "Read the appointment, and tell the person. A repair order can also be added by itself with repairOrders.upsertRepairOrder." },
  "Actual return date is required to invoice this rental": {
    code: "VALIDATION_ERROR",
    reason: "Closing a rental charges the days up to the vehicle's return, so it takes the day it came back.",
    next: "Ask the person when the vehicle came back, and send that as actualReturnAt.",
  },
  "Customer and sold price are required to invoice this listing": {
    code: "VALIDATION_ERROR",
    reason: "Selling a listed vehicle records who bought it and for how much.",
    next: "Ask the person for both, and send soldToCustomerId and soldPrice. If you may not set prices, the person sells it in kleaf themselves.",
  },
  '"{{item}}" is kept at another location than the one counted': {
    reason: "A count is of one location, and the same product at two locations is two items.",
    next: "Take the item out of this count, or count the one kept there: inventory.listInventoryItems, where locationId is the one you count.",
  },
  "Location is required": {
    reason: "Every such record belongs to a location, and the business has no default one to fall back on.",
    next: "Give a locationId from locations.listLocations, or ask the person to add their first location.",
  },
  "The tax group does not exist: {{group}}": { reason: "Tax groups are the person's own, in Settings.", next: "Leave taxGroupId out for the usual one, or use an id from taxGroups in settings.getSettings." },
};

/** What to say about each failure the service or a tool throws. A code not here is kleaf's own fault. */
function guide(error: RpcError, call: FailedCall): Guide {
  if (error.is("AGENT_NOT_ALLOWED") && error.details) {
    return (NOT_ALLOWED[error.details.why] as (details: NotAllowedDetails) => Guide)(error.details);
  }
  const details = error.details as Record<string, any> | undefined;
  switch (error.code) {
    case "LOCKED":
      return {
        reason: "kleaf answers agents only while it is open, its business file is unlocked, and the local connector is on.",
        next:
          "Ask the person to open kleaf, unlock the business file and turn on the local connector in Settings > Agents. Then send the same call again: you need no restart. " +
          "If it was a change and kleaf closed while it ran, read the record first to see whether it was saved, or send it with the same retryKey.",
        retry: "after_person",
      };
    case "AGENT_GRANT_REFUSED":
      return details?.why === "paused"
        ? {
            reason: "The person who runs kleaf paused this grant.",
            next: "Tell the person your grant is paused: they can switch it back on in Settings > Agents.",
            retry: "after_person",
          }
        : {
            reason: "A grant works only with the business file it was made in, and stops as soon as it is revoked.",
            next: "Ask the person to open that business file, or to create a new grant in Settings > Agents and put its token in your MCP configuration as KLEAF_GRANT.",
            retry: "after_person",
          };
    case "RATE_LIMITED":
      return {
        reason: "A grant may make only so many calls in a minute, so that no agent slows the person's own work.",
        next: "Wait, then send the same call again. Ask for more rows a call, or fewer fields, instead of many small calls.",
        retry: "after_waiting",
        retryAfterSeconds: details?.retryAfterSeconds,
      };
    case "TOOL_NOT_FOUND":
      return { reason: "This version of kleaf has no such tool.", next: "Use one of the tools the server lists.", retry: "never" };
    case "RPC_NOT_FOUND":
      return {
        reason: "An operation is named exactly as list_operations writes it, module and function: customers.listCustomers.",
        next: details?.didYouMean?.length
          ? `Use one of these: ${details.didYouMean.join(", ")}. list_operations with their names in \`operations\` gives their arguments.`
          : "Find it with list_operations, by area or with words in `search`.",
        retry: "after_fixing",
      };
    case "VALIDATION_ERROR":
      return {
        reason: "kleaf checks every argument before it does anything, and nothing was read or saved.",
        next: details?.arguments
          ? "Fix the fields named in details.fields, using details.arguments, which is what the operation takes. Ask the person for anything you do not know: never make a value up."
          : "Fix the fields named in details.fields, then send the call again.",
        retry: "after_fixing",
      };
    case "VERSION_CONFLICT":
      if (details?.current?.deletedAt != null) {
        return {
          reason: "The record was deleted, by the person or by a change they undid, so it can no longer be changed.",
          next: "Do not add it again by yourself. Tell the person: they can bring it back in kleaf's History.",
          retry: "after_person",
        };
      }
      if (details && !details.current) {
        return {
          code: "RECORD_NOT_FOUND",
          message: "There is no record with this id.",
          reason: "A version was sent, which only a record that is there has, and no record has this id.",
          next: `To add a new record, leave the id and expectedVersion out. To change one, find its id${whereFound(error, call)}.`,
          retry: "after_fixing",
        };
      }
      return details?.expectedVersion == null
        ? {
            reason: "A change says which version of the record it was made from, so that you never overwrite what you have not seen.",
            next: `${readAgain(call)}, then send your change with the \`version\` it gives (now ${details?.currentVersion}).`,
            retry: "after_fixing",
          }
        : {
            reason: "The record was changed after you read it: by the person in kleaf, by another agent, or by an earlier change of your own.",
            next: `${readAgain(call)}. If your change still makes sense, send it with version ${details?.currentVersion}.`,
            retry: "after_fixing",
          };
    case "RECORD_NOT_FOUND":
      if (/^[a-z][\w-]*:/.test(String(details?.id ?? call.id ?? ""))) {
        return {
          reason: "That is only the row's place on the calendar, not the id of a record.",
          next: "Send the row's recordId instead.",
          retry: "after_fixing",
        };
      }
      return {
        reason: "No record has this id: it was mistyped, belongs to another kind of record, or was deleted.",
        next: `Find the record${whereFound(error, call)}, and use the id it gives.`,
        retry: "after_fixing",
      };
    case "STATUS_CHANGE_REFUSED": {
      const { record, to, action: own } = error.params ?? {};
      const allowed = (details?.allowed as string[] | undefined) ?? [];
      // A new record has no status to move from, and a final one goes nowhere: their action would refuse too.
      // Without details the status is not told (agent-calls.ts withoutRecords).
      const action = (details ? details.from != null && allowed.length : own) ? STATUS_OPERATIONS[`${record}:${to}`] : undefined;
      return {
        reason: action
          ? `Reaching ${to} does more than set the status, so it has its own operation.`
          : "A record's status only moves along the steps the business works by.",
        next: action
          ? `Run ${action.operation} with change_records instead.`
          : allowed.length
            ? details?.from == null
              ? `A new one may be: ${allowed.join(", ")}. Save it so first, and take it further afterwards.`
              : `From here the status may become: ${allowed.join(", ")}.`
            : !details
              ? "Read its status: from the one it has it does not become this."
              : "This status is final. Tell the person if they expected something else.",
        retry: action || allowed.length ? "after_fixing" : "never",
      };
    }
    case "BUSINESS_PROFILE_INCOMPLETE":
      return {
        reason: "A document to a customer carries the business's own details, and some are missing.",
        next: `Tell the person to fill in the business profile in Settings (missing: ${(details?.missing as string[] | undefined)?.join(", ") ?? "see kleaf"}).`,
        retry: "after_person",
      };
    case "SLOT_TAKEN":
    case "STAFF_CLOSED":
      return {
        reason: error.code === "SLOT_TAKEN" ? "Another appointment holds that time." : "The staff member or the business is closed then.",
        next: "Find free times with serviceAppointments.getAvailableSlots, and let the person choose one.",
        retry: "after_fixing",
      };
    case "IDEMPOTENCY_KEY_REUSED":
      return {
        reason: "A retryKey is for sending one same change again, and this one already saved a change with other arguments.",
        next: "Use a new retryKey for a new change.",
        retry: "after_fixing",
      };
    case "HTTP_ERROR": {
      const way = WAYS_OUT[error.key ?? error.message];
      if (way) return { code: ({ 404: "RECORD_NOT_FOUND", 409: "BUSINESS_RULE" } as const)[error.status as 404 | 409] ?? "VALIDATION_ERROR", retry: "after_fixing", ...way };
      if (error.status === 404) {
        return {
          code: "RECORD_NOT_FOUND",
          reason: "A record this call names does not exist, or was deleted.",
          next: "Check each id in your arguments: find_records gives a record's id from its name, number or phone.",
          retry: "after_fixing",
        };
      }
      if (error.status === 400) {
        return {
          code: "VALIDATION_ERROR",
          reason: "The arguments have the right form, but this value does not fit the business's records. Nothing was saved.",
          next: "Correct what the message names, then send the call again. Ask the person if you do not know the right value.",
          retry: "after_fixing",
        };
      }
      if (error.status === 409) {
        return {
          code: "BUSINESS_RULE",
          reason: "The records as they are now do not allow this: a rule of the business, not a mistake in the call's form. Nothing was saved.",
          next: `${readAgain(call)} to see its state, then tell the person what the message says and what would have to change first.`,
          retry: "after_fixing",
        };
      }
    }
  }
  return {
    code: "INTERNAL_ERROR",
    reason: "This is a fault in kleaf, not in your call. Whether a change was saved is not certain.",
    next: "Read the record or list to see whether the change is there before you send it again. If it fails twice, tell the person.",
    retry: "after_waiting",
  };
}

/** Whether a next step looks something up in the records. */
const LOOKS_UP = /\b([Rr]ead|find_records|search_catalog|stock_summary)\b|\.(get|list|lookup)[A-Z]/;

/** `guided` for an agent that may not read records: a next step it cannot take is one its person can. */
function withoutReading(guided: Guide, known: RpcError): Guide {
  if (!LOOKS_UP.test(guided.next)) return guided;
  if (known.is("VERSION_CONFLICT") && known.details?.currentVersion != null) {
    const { expectedVersion, currentVersion } = known.details;
    return expectedVersion == null
      ? { ...guided, next: `Send your change with version ${currentVersion}.` }
      : { ...guided, next: `You may not read records: ask the person whether your change still fits, then send it with version ${currentVersion}.`, retry: "after_person" };
  }
  return { ...guided, next: "You may not read records, so ask the person to look in kleaf: for the right id, for what the record says now, or for whether a change was saved. Then go on with what they tell you.", retry: "after_person" };
}

/** Any failure of an agent's call, as the agent is told it. A fault of kleaf's own is logged and kept vague. */
export function agentFailure(error: unknown, call: FailedCall = {}): AgentFailure {
  const known = isRpcError(error) ? error : new RpcError({ status: 500, code: "INTERNAL_ERROR", message: "Something went wrong in kleaf." });
  const guided = guide(known, call);
  const { code = known.code, message = known.message, details = known.details, retryAfterSeconds, reason, next, retry } =
    call.canRead === false && !known.is("AGENT_NOT_ALLOWED") ? withoutReading(guided, known) : guided;
  const internal = code === "INTERNAL_ERROR";
  if (internal) console.error("[connector] an agent's call failed:", error);
  return {
    error: {
      code,
      message: internal ? "Something went wrong in kleaf." : message,
      reason,
      next,
      retry,
      ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
      ...(call.operation ? { operation: call.operation } : {}),
      ...(details !== undefined && !internal ? { details } : {}),
    },
  };
}

/**
 * What every agent call gets while kleaf is locked, closed or has its local
 * connector off. The bridge answers with it when it can't reach the app.
 */
export const LOCKED_FAILURE = agentFailure(new RpcError({ status: 423, code: "LOCKED", message: "kleaf is locked." }));

/** The same for the person, where their agent's app shows them the words itself (a prompt they picked). */
export const LOCKED_SENTENCE = "kleaf is locked. Open kleaf, unlock your business file and turn on the local connector in Settings > Agents, then try again.";

/** What a connection from another user account on the computer is told. On Windows the pipe server says it (native/agent-pipe.c). */
export const OTHER_USER_FAILURE: AgentFailure = {
  error: {
    code: "OTHER_USER",
    message: "kleaf refused this connection: it comes from another user account on this computer.",
    reason: "kleaf answers only programs of the user account it runs in.",
    next: `${PERSON}: start this agent in the user account that runs kleaf.`,
    retry: "after_person",
  },
};

/**
 * What the Windows bridge answers when the connector's pipe exists but is closed to it: the pipe
 * is kept to one sign-in, so an agent started in another session of the same account cannot open it.
 */
export const OTHER_SESSION_FAILURE: AgentFailure = {
  error: {
    code: "OTHER_SESSION",
    message: "kleaf is open in another Windows sign-in session of this user account, which this agent cannot reach.",
    reason: "kleaf answers only programs of the sign-in session it runs in.",
    next: `${PERSON}: start this agent in the same session as kleaf.`,
    retry: "after_person",
  },
};

/** A failure as the text a tool's result carries. */
export const failureText = (failure: AgentFailure) => JSON.stringify(failure);
