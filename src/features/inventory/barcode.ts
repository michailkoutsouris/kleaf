import { searchKey } from "@/shared/search";

// Some scanners drop, or add, the leading 0 of a 12 or 13 digit code.
const barcodeKey = (code: string) => searchKey(code).replace(/^0+(?=\d+$)/, "");

/** Whether `scanned` is the barcode `barcode`, as scanners read one. */
export const sameBarcode = (barcode: string | null | undefined, scanned: string) => Boolean(barcode) && barcodeKey(barcode!) === barcodeKey(scanned);

/**
 * A barcode of the business's own: 12 digits starting with 2, which no maker's
 * goods carry. Digits alone, so a scanner types them right in any language.
 */
export const makeBarcode = () => `2${Array.from(crypto.getRandomValues(new Uint8Array(11)), (byte) => byte % 10).join("")}`;
