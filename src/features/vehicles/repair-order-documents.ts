// The papers a repair order prints as (see printed-document.ts), in the chosen document language
// and the business's format, always under the order's own code.
import { quoteDocument } from "@/features/quotes/quote-document";
import type { RpcResult } from "@/lib/rpc-api";
import { joined, presentRows, type DocumentParty, type SheetDocument } from "@/lib/printed-document";
import type { DocumentNotice, IssuerProfile } from "@/shared/business-documents";
import { customerDisplayName } from "@/shared/customer-name";
import { formatDocumentDate, formatDocumentNumber } from "@/shared/document-format";
import { documentWording, lineName, type DocumentWording } from "@/shared/document-wording";
import { fileName } from "@/shared/file-name";
import type { Language } from "@/shared/i18n-core";
import { formatPhoneDisplayValue } from "@/shared/phone";
import { roundMoney } from "@/shared/rounding";
import { orderLineDiscounts } from "@/shared/sale-lines";
import { vehicleHeadline } from "@/shared/vehicle-label";
import type { JobHoursRecord, RepairOrderRecord, VehicleRecord } from "./vehicles-storage";

type Line = RepairOrderRecord["items"][number];

export interface RepairPaper {
  order: RepairOrderRecord;
  vehicle: VehicleRecord | undefined;
  customer: RpcResult<"customers.getCustomer"> | undefined;
  language: Language;
  /** Business.documentLocale */
  locale: string;
}

function vehicleParty({ order, vehicle, language, locale }: RepairPaper): DocumentParty {
  const { source, repair } = documentWording(language);
  return {
    title: source.vehicle,
    name: joined([vehicleHeadline(vehicle)]) || vehicle?.licensePlate || "—",
    lines: [],
    details: presentRows([
      [source.plate, vehicle?.licensePlate],
      [source.vin, vehicle?.vin],
      [repair.mileage, order.mileageAtService != null && formatDocumentNumber(order.mileageAtService, locale)],
    ]),
  };
}

/** A line's name, and its notes where they are not already the name. */
const lineWords = ({ description, notes }: Line, wording: DocumentWording) => ({
  name: lineName([description, notes], wording, "repair_order"),
  notes: description?.trim() ? (notes ?? undefined) : undefined,
});

/**
 * The order as the estimate its customer accepts: a quote under its own name, with the vehicle beside
 * the customer and a line to sign on. It is made out `today`, from the order as it is saved now.
 */
export function repairEstimate(
  paper: RepairPaper,
  { profile, notice, today }: { profile: IssuerProfile | null | undefined; notice: DocumentNotice; today: string },
): SheetDocument {
  const { order, customer, language, locale } = paper;
  const wording = documentWording(language);
  const { currency } = order;
  // Each line's total is after its share of the order's discount, so its discount says that too.
  const discounts = orderLineDiscounts(order.items, order.discountAmount, currency);
  const sheet = quoteDocument(
    {
      id: order.publicId,
      language,
      issueDate: today,
      currency,
      customerName: customer ? customerDisplayName(customer) : undefined,
      customerEmail: customer?.email ?? undefined,
      notes: order.notes ?? undefined,
      notice,
      subtotal: order.subtotalAmount ?? 0,
      discountAmount: roundMoney(discounts.reduce((sum, discount) => sum + discount, 0), currency),
      vatAmount: order.vatAmount ?? 0,
      total: order.totalAmount ?? 0,
      items: order.items.map((item, index) => ({
        ...lineWords(item, wording),
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountAmount: discounts[index]!,
        lineTotal: item.lineTotal,
        taxes: item.taxes ?? [],
      })),
    },
    profile,
    null,
    locale,
    { title: wording.repair.estimate, body: wording.repair.body },
  );
  return { ...sheet, parties: [...sheet.parties, vehicleParty(paper)], details: [[wording.repair.accepted, "_".repeat(40)]] };
}

/**
 * The order as the workshop's own job card: what is wrong and what to do, with a blank column to
 * write the hours in and the ones already recorded under it, and no price anywhere. It is no business document: no issuer, no notice, and its email
 * draft is addressed to nobody.
 */
export function jobCard(
  paper: RepairPaper,
  { technician, location, hours }: { technician?: string; location?: string; hours: ReadonlyArray<Pick<JobHoursRecord, "personName" | "date" | "hours" | "notes">> },
): SheetDocument {
  const { order, customer, language, locale } = paper;
  const wording = documentWording(language);
  const { labels, source, template, jobCard: card } = wording;
  const title = `${card.title} ${order.publicId}`;
  // Rows of the table, not the foot: they are read before the work is done.
  const texts = presentRows([
    [card.complaint, order.complaint],
    [card.diagnosis, order.diagnosis],
    [card.recommendation, order.recommendation],
  ]);
  return {
    layout: "sheet",
    title,
    notice: "",
    facts: presentRows([[card.opened, order.openedAt && formatDocumentDate(order.openedAt, locale)]]),
    parties: [
      { title: labels.customer, name: customer ? customerDisplayName(customer) : source.walkInCustomer, lines: customer?.phone ? [formatPhoneDisplayValue(customer.phone) || customer.phone] : [], details: [] },
      vehicleParty(paper),
    ],
    // On two lines: the column is no wider than an amount.
    columns: { item: template.item, quantity: template.qty, amounts: [card.hoursWorked.replace(" ", "\n")] },
    lines: [
      ...texts.map(([name, text]) => ({ name, notes: [text] })),
      ...order.items.map((item) => {
        const { name, notes } = lineWords(item, wording);
        return { name, notes: notes ? [notes] : [], quantity: formatDocumentNumber(item.quantity, locale), amounts: [""] };
      }),
      ...hours.map((one) => ({
        name: one.personName || "—",
        notes: [joined([formatDocumentDate(one.date, locale), one.notes], " · ")],
        quantity: "",
        amounts: [formatDocumentNumber(one.hours, locale)],
      })),
    ],
    details: presentRows([
      [card.technician, technician],
      [wording.appointment.location, location],
    ]),
    notes: order.notes?.trim() || undefined,
    totals: [],
    fileName: fileName(title, "pdf"),
    to: "",
    subject: title,
    body: "",
  };
}
