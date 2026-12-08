// The text a stock dialog takes for tracked units, read one way everywhere.

/** Serial numbers, one per line or separated by commas or semicolons. */
export function parseSerials(text: string): string[] {
  return text.split(/[\n,;]+/).map((serial) => serial.trim()).filter(Boolean);
}

/**
 * Lots, one per line (or semicolon): "LOT-A x 5", "LOT-A × 5" or "LOT-A 5".
 * A comma is a decimal comma ("LOT-A 1,5"), never a separator. A lot with no
 * quantity takes `fallbackQuantity` (the whole line's).
 */
export function parseLots(text: string, fallbackQuantity: number): Array<{ lotNumber: string; quantity: number }> {
  return text
    .split(/[\n;]+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^(.+?)[\s×x]+([\d.,]+)$/i);
      return match
        ? { lotNumber: match[1].trim(), quantity: Number(match[2].replace(",", ".")) }
        : { lotNumber: line, quantity: fallbackQuantity };
    });
}
