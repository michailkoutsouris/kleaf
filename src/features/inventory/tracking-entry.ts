// The serial numbers a stock dialog takes as text, read one way everywhere.

/** Serial numbers, one per line or separated by commas or semicolons. */
export function parseSerials(text: string): string[] {
  return text.split(/[\n,;]+/).map((serial) => serial.trim()).filter(Boolean);
}
