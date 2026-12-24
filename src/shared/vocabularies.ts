// Every enum of the business domain, once: its values in list order, label
// keys and tones (vocabulary.ts says how). The local service validates input
// with `X.values`; the window shows them through defineVocabulary. Named
// lists beside an enum are the rules that group its values (an open order);
// a status machine says how a record's status may change.
import { defineEnum, type EnumValue, type StatusMachine } from "./vocabulary";

// Status tones (DESIGN.md): the accent marks the one status that is live work,
// green a finished step, amber one that waits on something, red one that stopped.

/** A repair order line: work, a stock part, or anything else. */
export const REPAIR_ORDER_LINE_TYPES = defineEnum({
  labor: { label: "Labor" },
  part: { label: "Part" },
  misc: { label: "Misc" },
});
export type RepairOrderLineType = EnumValue<typeof REPAIR_ORDER_LINE_TYPES>;

export const REPAIR_ORDER_STATUSES = defineEnum({
  draft: { label: "Draft", tone: "neutral" },
  estimate: { label: "Estimate", tone: "neutral" },
  approved: { label: "Approved", tone: "neutral" },
  in_progress: { label: "In progress", tone: "info" },
  awaiting_parts: { label: "Awaiting parts", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  invoiced: { label: "Invoiced", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
});
export type RepairOrderStatus = EnumValue<typeof REPAIR_ORDER_STATUSES>;
/** A new repair order's status, and what a stored blank reads as. */
export const DEFAULT_REPAIR_ORDER_STATUS: RepairOrderStatus = "estimate";

const RO_PLAIN = ["draft", "estimate", "approved", "in_progress", "awaiting_parts", "cancelled"] as const;
/** Completing takes the parts from stock and invoicing makes the sale: neither is a plain status change. An invoiced order is final. */
export const REPAIR_ORDER_MACHINE: StatusMachine<RepairOrderStatus> = {
  starts: RO_PLAIN,
  moves: {
    draft: RO_PLAIN,
    estimate: RO_PLAIN,
    approved: RO_PLAIN,
    in_progress: RO_PLAIN,
    awaiting_parts: RO_PLAIN,
    completed: RO_PLAIN,
    cancelled: RO_PLAIN,
    invoiced: [],
  },
  actions: { completed: "complete", invoiced: "invoice" },
  closed: ["invoiced", "cancelled"],
};
/** A repair order the customer has not said yes to: a draft or an estimate. */
export const UNACCEPTED_REPAIR_ORDER_STATUSES: readonly RepairOrderStatus[] = ["draft", "estimate"];
/** What a change of status does to what the customer accepted: approving records it, going back to an estimate forgets it, any other status keeps it. */
export const acceptanceAfter = (from: RepairOrderStatus | null, to: RepairOrderStatus): "recorded" | "forgotten" | "kept" => {
  if (from === to) return "kept";
  if (to === "approved") return "recorded";
  return UNACCEPTED_REPAIR_ORDER_STATUSES.includes(to) ? "forgotten" : "kept";
};
/** A repair order no longer edited or deleted: invoiced (final) or cancelled (reopened by a status change). */
export const CLOSED_REPAIR_ORDER_STATUSES: readonly RepairOrderStatus[] = REPAIR_ORDER_MACHINE.closed!;
/** A repair order the service refuses to delete: invoiced. */
export const LOCKED_REPAIR_ORDER_STATUSES: readonly RepairOrderStatus[] = ["invoiced"];
/** A repair order still being worked on. */
export const OPEN_REPAIR_ORDER_STATUSES: readonly RepairOrderStatus[] = ["draft", "estimate", "approved", "in_progress", "awaiting_parts"];

export const APPOINTMENT_STATUSES = defineEnum({
  scheduled: { label: "Scheduled", tone: "neutral" },
  confirmed: { label: "Confirmed", tone: "neutral" },
  in_progress: { label: "In progress", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  no_show: { label: "No show", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "danger" },
});
export type AppointmentStatus = EnumValue<typeof APPOINTMENT_STATUSES>;
/** A new appointment's status. */
export const DEFAULT_APPOINTMENT_STATUS: AppointmentStatus = "scheduled";
/** An appointment that still holds its slot. */
export const UPCOMING_APPOINTMENT_STATUSES: readonly AppointmentStatus[] = ["scheduled", "confirmed", "in_progress"];
/** An appointment that gives its staff member's slot back. */
export const FREEING_APPOINTMENT_STATUSES: readonly string[] = ["cancelled", "no_show"] satisfies AppointmentStatus[];

const APPOINTMENT_OPEN = ["scheduled", "confirmed", "in_progress", "completed", "no_show", "cancelled"] as const;
/**
 * Any status may be recorded on a new appointment (a past visit is saved as
 * completed). A started visit can no longer be a no-show, and a closed one
 * (completed, cancelled, no-show) only reopens to scheduled.
 */
export const APPOINTMENT_MACHINE: StatusMachine<AppointmentStatus> = {
  starts: APPOINTMENT_OPEN,
  moves: {
    scheduled: APPOINTMENT_OPEN,
    confirmed: APPOINTMENT_OPEN,
    in_progress: ["scheduled", "confirmed", "in_progress", "completed", "cancelled"],
    completed: ["scheduled"],
    no_show: ["scheduled"],
    cancelled: ["scheduled"],
  },
  actions: {},
};

export const APPOINTMENT_TYPES = defineEnum({
  service: { label: "Service" },
  diagnosis: { label: "Diagnosis" },
  inspection: { label: "Inspection" },
  tire_swap: { label: "Tire swap" },
  bodywork: { label: "Bodywork" },
  other: { label: "Other" },
});
export type AppointmentType = EnumValue<typeof APPOINTMENT_TYPES>;

export const LISTING_STATUSES = defineEnum({
  draft: { label: "Draft", tone: "neutral" },
  available: { label: "Available", tone: "info" },
  reserved: { label: "Reserved", tone: "warning" },
  sold: { label: "Sold", tone: "success" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
});
export type ListingStatus = EnumValue<typeof LISTING_STATUSES>;
/** A new listing's status. */
export const DEFAULT_LISTING_STATUS: ListingStatus = "draft";

const LISTING_PLAIN = ["draft", "available", "reserved", "withdrawn"] as const;
/** A sale takes the buyer, the price and the payment: only selling reaches "sold", which is final. */
export const LISTING_MACHINE: StatusMachine<ListingStatus> = {
  starts: LISTING_PLAIN,
  moves: { draft: LISTING_PLAIN, available: LISTING_PLAIN, reserved: LISTING_PLAIN, withdrawn: LISTING_PLAIN, sold: [] },
  actions: { sold: "sell" },
  closed: ["sold", "withdrawn"],
};
/** A listing no longer edited or deleted: sold (final) or withdrawn (reopened by a status change). */
export const CLOSED_LISTING_STATUSES: readonly ListingStatus[] = LISTING_MACHINE.closed!;
/** A listing the service refuses to delete: sold. */
export const LOCKED_LISTING_STATUSES: readonly ListingStatus[] = ["sold"];

export const RENTAL_STATUSES = defineEnum({
  reserved: { label: "Reserved", tone: "neutral" },
  active: { label: "Active", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
  overdue: { label: "Overdue", tone: "warning" },
});
export type RentalStatus = EnumValue<typeof RENTAL_STATUSES>;
/** A new rental's status. */
export const DEFAULT_RENTAL_STATUS: RentalStatus = "reserved";

const RENTAL_PLAIN = ["reserved", "active", "cancelled", "overdue"] as const;
/** Returning the vehicle takes the mileage and the final amount: only it reaches "completed", which is final. */
export const RENTAL_MACHINE: StatusMachine<RentalStatus> = {
  starts: RENTAL_PLAIN,
  moves: { reserved: RENTAL_PLAIN, active: RENTAL_PLAIN, cancelled: RENTAL_PLAIN, overdue: RENTAL_PLAIN, completed: [] },
  actions: { completed: "return" },
  closed: ["completed", "cancelled"],
};
/** A rental no longer edited or deleted: completed (final) or cancelled (reopened by a status change). */
export const CLOSED_RENTAL_STATUSES: readonly RentalStatus[] = RENTAL_MACHINE.closed!;
/** A rental the service refuses to delete: completed. */
export const LOCKED_RENTAL_STATUSES: readonly RentalStatus[] = ["completed"];
/** A rental that holds its vehicle: it blocks deleting the vehicle or the customer. */
export const OPEN_RENTAL_STATUSES: readonly RentalStatus[] = ["reserved", "active", "overdue"];
/** A rental whose vehicle is out now. */
export const ON_RENT_STATUSES: readonly RentalStatus[] = ["active", "overdue"];
/** A rental that gives its vehicle's dates back. */
export const FREEING_RENTAL_STATUSES: readonly string[] = ["cancelled"] satisfies RentalStatus[];

export const RENTAL_PAYMENT_STATUSES = defineEnum({
  unpaid: { label: "Unpaid" },
  deposit_paid: { label: "Deposit paid" },
  paid: { label: "Paid" },
  refunded: { label: "Refunded" },
});
export type RentalPaymentStatus = EnumValue<typeof RENTAL_PAYMENT_STATUSES>;
/** A new rental's payment status. */
export const DEFAULT_RENTAL_PAYMENT_STATUS: EnumValue<typeof RENTAL_PAYMENT_STATUSES> = "unpaid";

export const VEHICLE_OWNERSHIPS = defineEnum({
  customer: { label: "Customer-owned" },
  dealer_stock: { label: "Dealer stock" },
  rental_fleet: { label: "Rental fleet" },
});
export type VehicleOwnership = EnumValue<typeof VEHICLE_OWNERSHIPS>;

export const VEHICLE_FUEL_TYPES = defineEnum({
  petrol: { label: "Petrol" },
  diesel: { label: "Diesel" },
  hybrid: { label: "Hybrid" },
  electric: { label: "Electric" },
  lpg: { label: "LPG" },
  cng: { label: "CNG" },
  other: { label: "Other" },
});
export type VehicleFuelType = EnumValue<typeof VEHICLE_FUEL_TYPES>;

export const VEHICLE_TRANSMISSIONS = defineEnum({
  manual: { label: "Manual" },
  automatic: { label: "Automatic" },
  cvt: { label: "CVT" },
  dct: { label: "DCT" },
  other: { label: "Other" },
});
export type VehicleTransmission = EnumValue<typeof VEHICLE_TRANSMISSIONS>;
export const VEHICLE_BODY_TYPES = defineEnum({
  hatchback: { label: "Hatchback" },
  sedan: { label: "Sedan" },
  estate: { label: "Estate / wagon" },
  coupe: { label: "Coupe" },
  convertible: { label: "Convertible" },
  suv: { label: "SUV" },
  crossover: { label: "Crossover" },
  mpv: { label: "MPV" },
  pickup: { label: "Pickup" },
  van: { label: "Van" },
  minivan: { label: "Minivan" },
  truck: { label: "Truck" },
  bus: { label: "Bus" },
  motorcycle: { label: "Motorcycle" },
  other: { label: "Other" },
});
export const VEHICLE_DRIVE_TYPES = defineEnum({
  fwd: { label: "Front-wheel drive" },
  rwd: { label: "Rear-wheel drive" },
  awd: { label: "All-wheel drive" },
  "4wd": { label: "Four-wheel drive (4×4)" },
  other: { label: "Other" },
});

/** A vehicle's paint: a code stored on the record, its label a translation key. A colour typed by an agent or an import is kept as typed. */
export const VEHICLE_COLORS = defineEnum({
  black: { label: "Black" },
  white: { label: "White" },
  pearl_white: { label: "Pearl white" },
  silver: { label: "Silver" },
  light_grey: { label: "Light grey" },
  grey: { label: "Grey" },
  dark_grey: { label: "Dark grey" },
  anthracite: { label: "Anthracite" },
  champagne: { label: "Champagne" },
  beige: { label: "Beige" },
  cream: { label: "Cream" },
  gold: { label: "Gold" },
  bronze: { label: "Bronze" },
  brown: { label: "Brown" },
  maroon: { label: "Maroon" },
  red: { label: "Red" },
  dark_red: { label: "Dark red" },
  pink: { label: "Pink" },
  orange: { label: "Orange" },
  yellow: { label: "Yellow" },
  lime: { label: "Lime" },
  light_green: { label: "Light green" },
  green: { label: "Green" },
  dark_green: { label: "Dark green" },
  british_racing_green: { label: "British racing green" },
  turquoise: { label: "Turquoise" },
  light_blue: { label: "Light blue" },
  blue: { label: "Blue" },
  dark_blue: { label: "Dark blue" },
  navy: { label: "Navy" },
  purple: { label: "Purple" },
  magenta: { label: "Magenta" },
  other: { label: "Other" },
});

export type VehicleColor = EnumValue<typeof VEHICLE_COLORS>;


export const ACQUISITION_SOURCES = defineEnum({
  trade_in: { label: "Trade-in" },
  auction: { label: "Auction" },
  private: { label: "Private" },
  dealer: { label: "Dealer" },
  other: { label: "Other" },
});
export type VehicleAcquisitionSource = EnumValue<typeof ACQUISITION_SOURCES>;

export const CHECK_IN_ENTRY_TYPES = defineEnum({
  service: { label: "Service" },
  rental: { label: "Rental" },
  wash: { label: "Wash" },
  parking: { label: "Parking" },
  other: { label: "Other" },
});
export type CheckInEntryType = EnumValue<typeof CHECK_IN_ENTRY_TYPES>;

// The accent marks the status an order waits in for its delivery.
export const PURCHASE_ORDER_STATUSES = defineEnum({
  draft: { label: "Draft", tone: "neutral" },
  pending: { label: "Pending", tone: "neutral" },
  approved: { label: "Approved", tone: "neutral" },
  ordered: { label: "Ordered", tone: "info" },
  partial: { label: "Partial", tone: "warning" },
  received: { label: "Received", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
  closed: { label: "Closed", tone: "neutral" },
});
export type PurchaseOrderStatus = EnumValue<typeof PURCHASE_ORDER_STATUSES>;
/** A new purchase order's status, and what a stored blank reads as. */
export const DEFAULT_PURCHASE_ORDER_STATUS: PurchaseOrderStatus = "draft";

/** Receiving sets "partial" and "received" so quantities and status agree; cancelled and closed orders are final. */
export const PURCHASE_ORDER_MACHINE: StatusMachine<PurchaseOrderStatus> = {
  // An order placed before it was entered starts as ordered.
  starts: ["draft", "pending", "approved", "ordered"],
  moves: {
    // An order may be placed straight from draft or pending; one over the approval threshold still waits for its approval.
    draft: ["pending", "approved", "ordered", "cancelled"],
    pending: ["approved", "ordered", "draft", "cancelled"],
    approved: ["ordered", "cancelled"],
    ordered: ["cancelled"],
    partial: ["cancelled"],
    received: ["closed"],
    cancelled: [],
    closed: [],
  },
  actions: { partial: "receive", received: "receive" },
};
/** Statuses an order over the approval threshold may not enter before it is approved. */
export const APPROVAL_GATED_PURCHASE_ORDER_STATUSES: readonly PurchaseOrderStatus[] = ["ordered", "partial", "received", "closed"];
/** An order still waiting on its supplier: it can be received. */
export const RECEIVABLE_PURCHASE_ORDER_STATUSES: readonly PurchaseOrderStatus[] = ["approved", "ordered", "partial"];
/** An order that is done with: no edit, no approval. */
export const CLOSED_PURCHASE_ORDER_STATUSES: readonly PurchaseOrderStatus[] = ["received", "cancelled", "closed"];
/** An order placed and not yet fully received: the Active orders count and a supplier's open orders, in its list and on its page. */
export const ACTIVE_PURCHASE_ORDER_STATUSES: readonly PurchaseOrderStatus[] = ["pending", "approved", "ordered", "partial"];
/** An order with nothing received yet: safe operational drafts/orders that a supplier or item cascade-delete can remove without touching received stock or expenses. */
export const UNRECEIVED_PURCHASE_ORDER_STATUSES: readonly PurchaseOrderStatus[] = PURCHASE_ORDER_MACHINE.starts;

/**
 * What a purchase order is, fixed when it is created: an order of item lines,
 * or an expense (a bill with only an amount and a title, which never changes
 * stock). The labels are the Expenses tab's Type filter.
 */
export const PURCHASE_ORDER_KINDS = defineEnum({
  order: { label: "From orders" },
  expense: { label: "Manual" },
});
export type PurchaseOrderKind = EnumValue<typeof PURCHASE_ORDER_KINDS>;
/** A cancelled purchase order (of either kind) is void: the one status the Expenses tab, the accountant export and reports leave out. */
export const VOID_PURCHASE_ORDER_STATUS: PurchaseOrderStatus = "cancelled";
/** Does a purchase order count as spending? The Expenses tab, the accountant export and reports all ask this. */
export const isLiveExpense = (order: { status?: string | null }): boolean => order.status !== VOID_PURCHASE_ORDER_STATUS;

/** How much of an amount is paid: purchase orders, expenses and sales alike. */
export const PAYMENT_STATUSES = defineEnum({
  unpaid: { label: "Unpaid", tone: "danger" },
  partial: { label: "Partially paid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
});
export type PaymentStatus = EnumValue<typeof PAYMENT_STATUSES>;
/**
 * What a blank payment status reads as: a customer sale with none was paid at
 * the till; a purchase order or expense with none is still owed.
 */
export const DEFAULT_SALE_PAYMENT_STATUS: PaymentStatus = "paid";
export const DEFAULT_BILL_PAYMENT_STATUS: PaymentStatus = "unpaid";
/** The payment statuses that still owe money. */
export const OWING_PAYMENT_STATUSES: readonly PaymentStatus[] = ["unpaid", "partial"];

export const SUPPLIER_TYPES = defineEnum({
  manufacturer: { label: "Manufacturer" },
  distributor: { label: "Distributor" },
  wholesaler: { label: "Wholesaler" },
  retailer: { label: "Retailer" },
  service_provider: { label: "Service provider" },
  other: { label: "Other" },
});
export type SupplierType = EnumValue<typeof SUPPLIER_TYPES>;

/** `days` is how long after its date a bill is due; custom terms name none. */
export const SUPPLIER_PAYMENT_TERMS = defineEnum({
  immediate: { label: "Immediate", days: 0 },
  net_7: { label: "Net 7 days", days: 7 },
  net_15: { label: "Net 15 days", days: 15 },
  net_30: { label: "Net 30 days", days: 30 },
  net_45: { label: "Net 45 days", days: 45 },
  net_60: { label: "Net 60 days", days: 60 },
  net_90: { label: "Net 90 days", days: 90 },
  custom: { label: "Custom" },
});
export type SupplierPaymentTerms = EnumValue<typeof SUPPLIER_PAYMENT_TERMS>;

export const SUPPLIER_PAYMENT_METHODS = defineEnum({
  bank_transfer: { label: "Bank transfer" },
  cash: { label: "Cash" },
  check: { label: "Check" },
  credit_card: { label: "Credit card" },
  other: { label: "Other" },
});
export type SupplierPaymentMethod = EnumValue<typeof SUPPLIER_PAYMENT_METHODS>;

/** What a new supplier starts with. */
export const SUPPLIER_DEFAULTS = { type: "wholesaler", paymentTerms: "net_30", paymentMethod: "bank_transfer" } as const;

/** How a sale, invoice, quote or purchase order is paid: one vocabulary for all of them (a supplier's preferred method is SUPPLIER_PAYMENT_METHODS). */
export const PAYMENT_METHODS = defineEnum({
  cash: { label: "Cash" },
  card: { label: "Card" },
  transfer: { label: "Bank transfer" },
  other: { label: "Other" },
});
export type PaymentMethod = EnumValue<typeof PAYMENT_METHODS>;

// Sent is the status that waits on someone, so it alone takes the accent.
export const QUOTE_STATUSES = defineEnum({
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "info" },
  accepted: { label: "Accepted", tone: "success" },
  declined: { label: "Declined", tone: "danger" },
});
export type QuoteStatus = EnumValue<typeof QUOTE_STATUSES>;
/** A new quote's status. */
export const DEFAULT_QUOTE_STATUS: QuoteStatus = "draft";

/** A quote moves draft → sent → accepted/declined (or draft → accepted/declined); only accepting reaches "accepted". Accepted and declined are final. */
export const QUOTE_MACHINE: StatusMachine<QuoteStatus> = {
  starts: ["draft", "sent"],
  moves: { draft: ["sent", "declined"], sent: ["declined"], declined: [], accepted: [] },
  actions: { accepted: "accept" },
  closed: ["accepted", "declined"],
};
/** A quote that can still be edited and sent. */
export const EDITABLE_QUOTE_STATUSES: readonly QuoteStatus[] = ["draft", "sent"];
/** A quote the service refuses to delete: accepted (its sale exists). */
export const LOCKED_QUOTE_STATUSES: readonly QuoteStatus[] = ["accepted"];

export const DELIVERY_PURPOSES = defineEnum({
  sale: { label: "Sale" },
  return: { label: "Return" },
  storage: { label: "Storage" },
  internal_transfer: { label: "Internal transfer" },
});

/** A delivery note's way to its customer. */
export const DELIVERY_STATUSES = defineEnum({
  issued: { label: "Issued", tone: "neutral" },
  in_transit: { label: "In transit", tone: "neutral" },
  delivered: { label: "Delivered", tone: "success" },
});
export type DeliveryPurpose = EnumValue<typeof DELIVERY_PURPOSES>;
export type DeliveryStatus = EnumValue<typeof DELIVERY_STATUSES>;
/** A delivery note moves one step forward at a time; delivered is final. */
export const DELIVERY_MACHINE: StatusMachine<DeliveryStatus> = {
  starts: ["issued"],
  moves: { issued: ["in_transit"], in_transit: ["delivered"], delivered: [] },
  actions: {},
};
/** The one step after a delivery status, or null once delivered. */
export const nextDeliveryStatus = (status: DeliveryStatus): DeliveryStatus | null => DELIVERY_MACHINE.moves[status][0] ?? null;

/** Only VIP takes the accent; the other segments stay neutral. */
export const CUSTOMER_SEGMENTS = defineEnum({
  new: { label: "New", tone: "neutral" },
  regular: { label: "Regular", tone: "neutral" },
  vip: { label: "VIP", tone: "info" },
  inactive: { label: "Inactive", tone: "neutral" },
});
export type CustomerSegment = EnumValue<typeof CUSTOMER_SEGMENTS>;

export const CUSTOMER_TYPES = defineEnum({
  individual: { label: "Individual" },
  business: { label: "Business" },
});

/** How a customer prefers to be contacted. */
export const CONTACT_METHODS = defineEnum({
  email: { label: "Email" },
  phone: { label: "Phone" },
  sms: { label: "SMS" },
});
export type ContactMethod = EnumValue<typeof CONTACT_METHODS>;

/** What a new customer starts with (the country is the business's own). */
export const CUSTOMER_DEFAULTS = { customerType: "individual", customerSegment: "new", marketingConsent: false } as const;
/** A new customer's preferred contact when none is chosen, on every create path: phone when a phone is given, else email. */
export function defaultContactMethod(phone: string | null | undefined): ContactMethod {
  return phone?.trim() ? "phone" : "email";
}

export const LEAD_STAGES = defineEnum({
  new: { label: "New", tone: "neutral" },
  contacted: { label: "Contacted", tone: "neutral" },
  offer: { label: "Offer", tone: "neutral" },
  won: { label: "Won", tone: "success" },
  lost: { label: "Lost", tone: "danger" },
});
export type LeadStage = EnumValue<typeof LEAD_STAGES>;
const LEAD_PLAIN = ["new", "contacted", "offer", "lost"] as const;
/** Winning a lead makes (or links) its customer: only converting reaches "won". A won lead may still be moved back. */
export const LEAD_MACHINE: StatusMachine<LeadStage> = {
  starts: ["new"],
  moves: { new: LEAD_PLAIN, contacted: LEAD_PLAIN, offer: LEAD_PLAIN, lost: LEAD_PLAIN, won: LEAD_PLAIN },
  actions: { won: "convert" },
};
/** A lead that is decided: no follow-up is due on it. */
export const CLOSED_LEAD_STAGES: readonly LeadStage[] = ["won", "lost"];

/** Where a lead's follow-up stands: none on a closed lead, else unscheduled, due (on or before `today`, a business date) or upcoming. */
export type FollowUpState = "closed" | "unscheduled" | "due" | "upcoming";
export const followUpState = (lead: { stage: LeadStage; nextFollowUpAt?: string | null }, today: string): FollowUpState =>
  CLOSED_LEAD_STAGES.includes(lead.stage) ? "closed" : !lead.nextFollowUpAt ? "unscheduled" : lead.nextFollowUpAt <= today ? "due" : "upcoming";

export const LEAD_ACTIVITY_KINDS = defineEnum({
  note: { label: "Note" },
  call: { label: "Call" },
  email: { label: "Email" },
  meeting: { label: "Meeting" },
  stage_change: { label: "Stage change" },
});
export type LeadActivityKind = EnumValue<typeof LEAD_ACTIVITY_KINDS>;
/** The kinds a person logs by hand; stage changes are logged by moving the lead. */
/** Where a lead came from. */
export const LEAD_SOURCES = defineEnum({
  referral: { label: "Referral" },
  phone: { label: "Phone" },
  walk_in: { label: "Walk-in" },
  website: { label: "Website" },
  other: { label: "Other" },
});

export const LOGGED_LEAD_ACTIVITY_KINDS = ["note", "call", "email", "meeting"] as const satisfies readonly EnumValue<typeof LEAD_ACTIVITY_KINDS>[];
export type LoggedLeadActivityKind = (typeof LOGGED_LEAD_ACTIVITY_KINDS)[number];

/** How many days a stocked item goes without a count before a cycle count is due. */
export const COUNT_DUE_DAYS = 90;

/** What a catalog entry sells: a product, a service, or a bundle of other entries. */
export const CATALOG_ITEM_TYPES = defineEnum({
  product: { label: "Product" },
  service: { label: "Service" },
  bundle: { label: "Bundle" },
});
export type CatalogItemType = EnumValue<typeof CATALOG_ITEM_TYPES>;

// Shared active/inactive status across inventory items, catalog entries, suppliers, and appointment topics.
// The common status is neutral: the accent is not spent on every row.
export const ACTIVE_STATUSES = defineEnum({
  active: { label: "Active", tone: "neutral" },
  inactive: { label: "Inactive", tone: "neutral" },
});
export type ActiveStatus = EnumValue<typeof ACTIVE_STATUSES>;
/** A new active/inactive record's default status. */
export const DEFAULT_ACTIVE_STATUS: ActiveStatus = "active";

/** An item's or supplier's isActive column from its status; no status means active. */
export const isActiveStatus = (status: ActiveStatus | null | undefined) => status !== "inactive";

export const STOCK_MOVEMENT_TYPES = defineEnum({
  in: { label: "Stock in", tone: "neutral" },
  out: { label: "Stock out", tone: "neutral" },
  adjustment: { label: "Adjustment", tone: "neutral" },
  transfer_out: { label: "Transfer out", tone: "neutral" },
  transfer_in: { label: "Transfer in", tone: "neutral" },
  sale: { label: "Sale", tone: "neutral" },
  return: { label: "Return", tone: "neutral" },
  damaged: { label: "Damaged", tone: "danger" },
  expired: { label: "Expired", tone: "danger" },
  initial: { label: "Initial", tone: "neutral" },
});
export type StockMovementType = EnumValue<typeof STOCK_MOVEMENT_TYPES>;
/**
 * Which way each movement moves stock: in or out by its size whatever its
 * sign, or by its own sign (an adjustment, a transfer's two halves).
 */
export const STOCK_MOVEMENT_DIRECTION: Readonly<Record<StockMovementType, "in" | "out" | "signed">> = {
  in: "in",
  out: "out",
  adjustment: "signed",
  transfer_out: "signed",
  transfer_in: "signed",
  sale: "out",
  return: "in",
  damaged: "out",
  expired: "out",
  initial: "in",
};
/** The reasons a stock adjustment can give, in the order its list shows them. */
export const STOCK_ADJUSTMENT_REASONS = ["in", "out", "return", "damaged", "expired", "adjustment"] as const satisfies readonly StockMovementType[];

export const PERSONNEL_EMPLOYMENT_TYPES = defineEnum({
  full_time: { label: "Full-time" },
  part_time: { label: "Part-time" },
  seasonal: { label: "Seasonal" },
  contractor: { label: "Contractor" },
  temporary: { label: "Temporary" },
  intern: { label: "Intern" },
});
export type PersonnelEmploymentType = EnumValue<typeof PERSONNEL_EMPLOYMENT_TYPES>;

export const PERSONNEL_STATUSES = defineEnum({
  active: { label: "Active", tone: "neutral" },
  on_leave: { label: "On leave", tone: "warning" },
  offboarded: { label: "Offboarded", tone: "neutral" },
});
export type PersonnelStatus = EnumValue<typeof PERSONNEL_STATUSES>;
/** A new staff member's status. */
export const DEFAULT_PERSONNEL_STATUS: EnumValue<typeof PERSONNEL_STATUSES> = "active";

export const PERSONNEL_PAY_TYPES = defineEnum({
  salary: { label: "Salary" },
  hourly: { label: "Hourly" },
  contract: { label: "Contract" },
});
export type PersonnelPayType = EnumValue<typeof PERSONNEL_PAY_TYPES>;

/** A staff availability entry: time off, or working hours that replace the usual ones on its dates. */
export const STAFF_AVAILABILITY_KINDS = defineEnum({
  off: { label: "Closure" },
  hours: { label: "Special hours" },
});

/** How a calendar event, staff availability entry, recurring expense or recurring sale repeats. */
export const RECURRENCE_FREQUENCIES = defineEnum({
  daily: { label: "Daily" },
  weekly: { label: "Weekly" },
  monthly: { label: "Monthly" },
  yearly: { label: "Yearly" },
});

/** A location's kind. It is not a status, so its chip stays neutral. */
export const LOCATION_TYPES = defineEnum({
  warehouse: { label: "Warehouse" },
  store: { label: "Store" },
  office: { label: "Office" },
  garage: { label: "Garage" },
  site: { label: "Site" },
  other: { label: "Other" },
});
export type LocationType = EnumValue<typeof LOCATION_TYPES>;

/** The prefix of a location's automatic code, per type: a warehouse saved without a code becomes WHS-01, WHS-02, ... */
export const LOCATION_CODE_PREFIX = {
  warehouse: "WHS",
  store: "STR",
  office: "OFC",
  garage: "GRG",
  site: "SIT",
  other: "LOC",
} as const satisfies Record<LocationType, string>;

/** A location's automatic code: its type's prefix and a two-digit number. */
export const locationCode = (type: LocationType, number: number) => `${LOCATION_CODE_PREFIX[type]}-${String(number).padStart(2, "0")}`;

/** Where a booking came from: booked with the business itself, or through a platform. */
export const BOOKING_PLATFORMS = defineEnum({
  direct: { label: "Direct" },
  airbnb: { label: "Airbnb" },
  booking: { label: "Booking.com" },
  vrbo: { label: "VRBO" },
  other: { label: "Other" },
});
export type BookingPlatform = EnumValue<typeof BOOKING_PLATFORMS>;
/** A new booking's platform: the service stores it for a booking saved without one, and reads an older one stored without one as it. */
export const DEFAULT_BOOKING_PLATFORM: BookingPlatform = "direct";

/** A booking's status, set by the owner. A cancelled booking no longer holds its dates. */
export const BOOKING_STATUSES = defineEnum({
  confirmed: { label: "Confirmed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
  no_show: { label: "No show", tone: "warning" },
});
export type BookingStatus = EnumValue<typeof BOOKING_STATUSES>;
/** A new booking's status. */
export const DEFAULT_BOOKING_STATUS: BookingStatus = "confirmed";
/** A booking that no longer holds its dates. */
export const FREEING_BOOKING_STATUSES: readonly BookingStatus[] = ["cancelled"];

/**
 * How late an open sale is, by its overdueAge (./balances.ts): a sale is due 30
 * days after its date unless its invoice says otherwise, so an age of 31 is one
 * day overdue. Each bucket holds the ages from its `from` up to the next
 * bucket's. Every bucket past the first is overdue: the Receivables page
 * highlights them and Needs attention counts them.
 */
export const AGING_BUCKETS = [
  { id: "current", from: 0, label: "Current", overdue: false },
  { id: "d30", from: 31, label: "1–30 days overdue", overdue: true },
  { id: "d60", from: 61, label: "31–60 days overdue", overdue: true },
  { id: "d90", from: 91, label: "61+ days overdue", overdue: true },
] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number]["id"];
/** The overdue buckets: 31 days and more. */
export const OVERDUE_AGING_BUCKETS: readonly AgingBucket[] = AGING_BUCKETS.filter((bucket) => bucket.overdue).map((bucket) => bucket.id);

/** The bucket a sale `days` past its date falls in. */
export const agingBucketOf = (days: number): AgingBucket =>
  [...AGING_BUCKETS].reverse().find((bucket) => days >= bucket.from)?.id ?? "current";

/** The record a sale was made from (customer_sales.source_type); none for a sale entered by hand. */
export type SaleSourceType = "quote" | "repair_order" | "rental_agreement" | "vehicle_sales_listing";

/** What drafted a purchase order (purchase_orders.source_type); none for one the owner entered. */
export type OrderSourceType = "auto_replenishment";

/** What a stock movement came from (its reference_type), and so a tracked unit (its source_type). */
export const STOCK_REFERENCE_TYPES = defineEnum({
  manual: { label: "Manual" },
  purchase_order: { label: "Purchase order" },
  customer_sale: { label: "Customer sale" },
  repair_order: { label: "Repair order" },
  stock_count: { label: "Stock count" },
  import: { label: "Import" },
  transfer: { label: "Internal transfer" },
  reversal: { label: "History reversal" },
});
export type StockReferenceType = EnumValue<typeof STOCK_REFERENCE_TYPES>;

/**
 * Every stored source a record's note can word (lib/record-source.ts): the
 * three above, and the two a movement's source is read as (a sale's stock
 * coming back, an item's initial stock).
 */
export type RecordSourceType = SaleSourceType | OrderSourceType | StockReferenceType | "customer_sale_reversal" | "customer_return" | "initial_stock";

/** What an invoice record was issued from. */
export const INVOICE_SOURCE_TYPES = defineEnum({
  customer_sale: { label: "Customer sale" },
  vehicle_repair_order: { label: "Repair order" },
  vehicle_sale_listing: { label: "Vehicle sale" },
  vehicle_rental: { label: "Rental" },
  invoice_credit: { label: "Credit note" },
  sale_return: { label: "Return" },
  customer_sale_delivery: { label: "Delivery note" },
});
export type InvoiceSourceType = EnumValue<typeof INVOICE_SOURCE_TYPES>;

/** How a recorded fiscal document was issued outside the app. */
export const FISCAL_DOCUMENT_CHANNELS = defineEnum({
  authority_app: { label: "Tax authority app" },
  provider: { label: "Provider" },
  fiscal_device: { label: "Fiscal device" },
});
export type FiscalDocumentChannel = EnumValue<typeof FISCAL_DOCUMENT_CHANNELS>;

/** The document a sale is issued as: the owner's choice, else the customer's type picks it. */
export const DOCUMENT_ISSUE_KINDS = defineEnum({
  invoice: { label: "Invoice" },
  receipt: { label: "Receipt" },
});
export type DocumentIssueKind = EnumValue<typeof DOCUMENT_ISSUE_KINDS>;

/** How a report adds up its metric. */
export const REPORT_AGGREGATIONS = defineEnum({
  sum: { label: "Sum" },
  avg: { label: "Average" },
  min: { label: "Minimum" },
  max: { label: "Maximum" },
  count: { label: "Count" },
});
export type ReportAggregation = EnumValue<typeof REPORT_AGGREGATIONS>;

/** How a report draws its result. */
export const REPORT_CHART_TYPES = defineEnum({
  bar: { label: "Bar" },
  line: { label: "Line" },
  area: { label: "Area" },
  pie: { label: "Pie" },
  table: { label: "Table" },
});

/** How an inventory item tracks its units: by serial number or by lot. */
export const TRACKING_MODES = defineEnum({
  serial: { label: "Serial numbers" },
  lot: { label: "Lots / batches (expiry)" },
});
export type TrackingMode = EnumValue<typeof TRACKING_MODES>;

/** Where a tracked serial number is now. */
export const SERIAL_STATUSES = defineEnum({
  in_stock: { label: "In stock", tone: "neutral" },
  sold: { label: "Sold", tone: "neutral" },
  consumed: { label: "Consumed", tone: "neutral" },
  removed: { label: "Removed", tone: "danger" },
});
export type SerialStatus = EnumValue<typeof SERIAL_STATUSES>;

/** What a History entry did. */
export type ActivityAction = "create" | "update" | "delete" | "reverse";

/**
 * What a Needs attention item says, for the window to word in its language:
 * no text of its own. Each category carries its own facts in `meta`; the
 * service builds them (reminders.listReminders), the window and the
 * notification keys narrow on the category.
 */
/** An amount on a Needs attention item, in its record's currency (never the business's of today). */
type AttentionMoney = { amount: number; currency: string | null };
export type AttentionFacts = {
  entityId?: string;
  date?: string;
  /** The record's own name, when it has one (an item, a customer, a supplier, an expense, a lead): the window names the rest. */
  name?: string;
} & (
  | { category: "low_stock"; meta: { stock: number; min: number } }
  // No `overdue`: kept by a version up to 1.0.4, which listed late sales only.
  | ({ category: "receivable"; meta: { customerId: string; overdue?: boolean; /** Its date is the sale's own. */ noDueDate?: boolean } } & AttentionMoney)
  // No `meta`: the bill has no due date (or was kept by a version up to 1.0.4).
  | ({ category: "bill_due"; meta?: { overdue: boolean } } & AttentionMoney)
  | { category: "appointment"; meta: { appointmentType: AppointmentType } }
  // An expense, and a sale, that repeats.
  | ({ category: "recurring_due" | "recurring_sale"; meta: { overdue: boolean } } & AttentionMoney)
  | { category: "expiring_lot"; meta: { lotNumber: string; quantity: number; expired: boolean } }
  | { category: "follow_up" }
);
/** A Needs attention item's category. */
export type ReminderCategory = AttentionFacts["category"];

/** What wrote a notification: the window records toasts and updates; Needs attention is the service's own. */
export type NotificationSource = "toast" | "update" | "attention";
/** The sources the window records (notifications.record). */
export const RECORDED_NOTIFICATION_SOURCES = ["toast", "update"] as const satisfies readonly NotificationSource[];
/** How a notification reads. */
export const NOTIFICATION_KINDS = ["success", "error", "warning", "info"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
