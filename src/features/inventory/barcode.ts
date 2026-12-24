import { searchKey } from "@/shared/search";

// Some scanners drop, or add, the leading 0 of a 12 or 13 digit code.
const barcodeKey = (code: string) => searchKey(code).replace(/^0+(?=\d+$)/, "");

/** Whether `scanned` is the barcode `barcode`, as scanners read one. */
export const sameBarcode = (barcode: string | null | undefined, scanned: string) => Boolean(barcode) && barcodeKey(barcode!) === barcodeKey(scanned);
