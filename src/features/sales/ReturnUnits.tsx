import { Code } from "@/components/ui/figure";
import { Field, FieldLabel } from "@/components/ui/field";
import { NumberInput } from "@/components/ui/input";
import { CheckboxRow, toggleId } from "@/components/ui/list";
import { LotRows, lotsFromRows, SerialsField, type LotDraft } from "@/features/inventory/LotRows";
import { parseSerials } from "@/features/inventory/tracking-entry";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { QUANTITY_INPUT, roundQuantity } from "@/shared/rounding";
import { stockComingBack } from "@/shared/sale-returns";
import type { ReturnOptions } from "./sales-storage";

type ReturnableLine = ReturnOptions["lines"][number];
/** A tracked stock item of a line a person must name units of, and how many. */
type UnitChoice = {
  stock: ReturnableLine["stock"][number];
  quantity: number;
  /** Units the return already takes on another line: a repair order's lines share what it took of one part. */
  elsewhere: ReadonlyArray<ReturnType<typeof chosenUnits>>;
};

/** The units entered for one stock item: chosen out of the ones sold, or typed where kleaf does not know which those were. */
export interface UnitEntry {
  serials: string[];
  lots: Record<string, string>;
  typedSerials: string;
  typedLots: LotDraft[];
}
export const NO_UNITS: UnitEntry = { serials: [], lots: {}, typedSerials: "", typedLots: [] };

const totalOf = (lots: ReadonlyArray<{ quantity: number }>) => roundQuantity(lots.reduce((sum, lot) => sum + lot.quantity, 0));

/** What is left of a lot for this line, once the return's other lines took theirs. */
const leftOfLot = ({ elsewhere }: UnitChoice, lot: { lotNumber: string; quantity: number }) =>
  roundQuantity(lot.quantity - totalOf(elsewhere.flatMap((one) => one.lots.filter(({ lotNumber }) => lotNumber === lot.lotNumber))));
const isElsewhere = ({ elsewhere }: UnitChoice, serial: string) => elsewhere.some(({ serials }) => serials.includes(serial));

/** What must be chosen for `quantity` more of a line: nothing where all the units left come back, or all are of one lot. */
export function unitChoices(line: ReturnableLine, quantity: number, elsewhere: (itemId: string) => UnitChoice["elsewhere"] = () => []): UnitChoice[] {
  const back = roundQuantity(line.returned.reduce((sum, part) => sum + part.quantity, 0) + quantity);
  return line.stock.flatMap((stock) => {
    const comes = quantity > 0 && stock.trackingMode ? stockComingBack(stock, line.quantity, back) : 0;
    const open = !stock.known || (stock.trackingMode === "serial" ? stock.serials.length > comes : stock.lots.length > 1 && totalOf(stock.lots) > comes);
    return comes > 0 && open ? [{ stock, quantity: comes, elsewhere: stock.part ? elsewhere(stock.itemId) : [] }] : [];
  });
}

/** The units of one choice, as a return sends them: by their stock item, since two of a line can share a number. */
export function chosenUnits({ stock }: Pick<UnitChoice, "stock">, entry: UnitEntry): { itemId: string; serials: string[]; lots: Array<{ lotNumber: string; quantity: number }> } {
  const { itemId } = stock;
  if (stock.trackingMode === "serial") return { itemId, serials: stock.known ? entry.serials : parseSerials(entry.typedSerials), lots: [] };
  const lots = stock.known
    ? Object.entries(entry.lots).flatMap(([lotNumber, typed]) => (Number(typed) > 0 ? [{ lotNumber, quantity: roundQuantity(Number(typed)) }] : []))
    : lotsFromRows(entry.typedLots);
  return { itemId, serials: [], lots: lots.map(({ lotNumber, quantity }) => ({ lotNumber, quantity })) };
}

/** Whether as many units are chosen as come back. */
export function isChosen(choice: UnitChoice, entry: UnitEntry): boolean {
  const { serials, lots } = chosenUnits(choice, entry);
  if (choice.stock.known && (serials.some((serial) => isElsewhere(choice, serial)) || choice.stock.lots.some((lot) => totalOf(lots.filter(({ lotNumber }) => lotNumber === lot.lotNumber)) > leftOfLot(choice, lot)))) return false;
  return choice.stock.trackingMode === "serial" ? serials.length === choice.quantity : totalOf(lots) === choice.quantity;
}

/** The units of one tracked stock item that came back: ticked, counted by lot, or typed. */
export function ReturnUnits({ id, choice, entry, onChange }: { id: string; choice: UnitChoice; entry: UnitEntry; onChange: (entry: UnitEntry) => void }) {
  const { stock, quantity } = choice;
  const label = t("Units of {{item}} that came back: {{quantity}}", { item: stock.name, quantity: formatNumber(quantity) });
  if (!stock.known) {
    return (
      <div role="group" aria-label={label} className="grid gap-2">
        <p className="text-xs text-muted-foreground">{label}</p>
        {stock.trackingMode === "serial" ? (
          <SerialsField id={`${id}-serials`} value={entry.typedSerials} onChange={(typedSerials) => onChange({ ...entry, typedSerials })} required />
        ) : (
          <LotRows id={`${id}-lots`} rows={entry.typedLots} onChange={(typedLots) => onChange({ ...entry, typedLots })} newQuantity={String(quantity)} required />
        )}
      </div>
    );
  }
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-2">
      <p className="col-span-2 text-xs text-muted-foreground">{label}</p>
      {stock.trackingMode === "serial"
        ? stock.serials.map((serial) => (
            <CheckboxRow key={serial} checked={entry.serials.includes(serial)} disabled={isElsewhere(choice, serial) && !entry.serials.includes(serial)} onCheckedChange={(on) => onChange({ ...entry, serials: toggleId(entry.serials, serial, on) })}>
              <Code>{serial}</Code>
            </CheckboxRow>
          ))
        : stock.lots.map((lot) => (
            <Field key={lot.lotNumber}>
              <FieldLabel htmlFor={`${id}-lot-${lot.lotNumber}`}>{t("Lot {{lot}}, {{quantity}} left", { lot: lot.lotNumber, quantity: formatNumber(leftOfLot(choice, lot)) })}</FieldLabel>
              <NumberInput
                id={`${id}-lot-${lot.lotNumber}`}
                {...QUANTITY_INPUT}
                min={0}
                max={leftOfLot(choice, lot)}
                value={entry.lots[lot.lotNumber] ?? ""}
                placeholder="0"
                onChange={(event) => onChange({ ...entry, lots: { ...entry.lots, [lot.lotNumber]: event.target.value } })}
              />
            </Field>
          ))}
    </div>
  );
}
