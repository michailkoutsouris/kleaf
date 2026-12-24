// An item's label as a printed document (see printed-document.ts): its name,
// what it sells for and its barcode, for a label printer.
import { LABEL } from "@/components/documents/paper";
import { code128 } from "@/lib/code128";
import { joined, type LabelsDocument } from "@/lib/printed-document";
import { fileName } from "@/shared/file-name";
import type { InventoryItem } from "./inventory-storage";

/** The most labels one print makes. */
export const LABEL_COPIES_MAX = 500;

/** The clear space a scanner needs on each side of the bars, in their modules. */
const QUIET_ZONE = 10;

const widthOf = (bars: number[]) => bars.reduce((sum, width) => sum + width, 0);

/** Why a label of `barcode` cannot be printed, as a text to translate; null when it can. */
export function labelProblem(barcode: string | null | undefined): string | null {
  if (!barcode) return "This item has no barcode yet. Edit the item to add or make one.";
  const bars = code128(barcode);
  if (!bars) return "This barcode has characters that bars cannot hold: use digits, Latin letters and signs.";
  return widthOf(bars) + 2 * QUIET_ZONE > LABEL.bars.width ? "This barcode is too long for a 50 mm label." : null;
}

/** The bars in the middle of the label, each a box from top to bottom. */
function barsPath(barcode: string) {
  const bars = code128(barcode) ?? [];
  let x = (LABEL.bars.width - widthOf(bars)) / 2;
  return bars
    .map((width, at) => {
      const box = at % 2 === 0 ? `M${x} 0h${width}v${LABEL.bars.height}h-${width}z` : "";
      x += width;
      return box;
    })
    .join("");
}

/** The labels of an item whose barcode has no `labelProblem`. */
export const labelDocument = ({ name, barcode }: Pick<InventoryItem, "name" | "barcode">, { price, copies }: { price?: string; copies: number }): LabelsDocument => ({
  layout: "labels",
  title: name,
  name,
  price,
  bars: barsPath(barcode ?? ""),
  code: barcode ?? "",
  copies,
  fileName: fileName(joined([name, barcode]), "pdf"),
  // A label is stuck on goods, never mailed.
  to: "",
  subject: "",
  body: "",
});
