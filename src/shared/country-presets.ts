// Country presets are data (data/country-presets.json). This module only reads
// that shape: it holds no country-specific rules.

export type TaxIdChecksum = {
  algorithm: "weighted-mod";
  weights: number[];
  modulus: number;
};

export type TaxIdDefinition = {
  prefix: string;
  format: string;
  checksum: TaxIdChecksum | null;
};

// "weighted-mod": the digit after the weighted ones equals
// (sum of digit × weight) mod modulus, then mod 10.
function checksumHolds(checksum: TaxIdChecksum, id: string) {
  const digits = [...id].map(Number);
  if (digits.length !== checksum.weights.length + 1 || digits.some(Number.isNaN)) return false;
  const sum = checksum.weights.reduce((total, weight, i) => total + weight * digits[i], 0);
  return (sum % checksum.modulus) % 10 === digits[checksum.weights.length];
}

/** True when `value` matches the tax-ID format (and checksum, if any). Callers only warn on false. */
export function checkTaxId(taxId: TaxIdDefinition, value: string): boolean {
  let id = value.replace(/[\s./-]/g, "").toUpperCase();
  if (taxId.prefix && id.startsWith(taxId.prefix)) id = id.slice(taxId.prefix.length);
  if (!new RegExp(taxId.format).test(id)) return false;
  return !taxId.checksum || checksumHolds(taxId.checksum, id);
}
