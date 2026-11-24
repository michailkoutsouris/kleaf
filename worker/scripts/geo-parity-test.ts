// Parity check: worker geo.ts vs the canonical src/shared/{country,phone}.ts.
//   bun scripts/geo-parity-test.ts
import { normalizeCountryToAlpha3 as workerCountry, normalizePhoneToE164 as workerPhone } from "../src/lib/geo";
import { normalizeCountryToAlpha3 as sharedCountry } from "../../src/shared/country";
import { normalizePhoneToE164 as sharedPhone } from "../../src/shared/phone";

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// ── country: must be 100% identical ────────────────────────────────────────
const countryInputs = [
  "GR", "gr", "GRC", "grc", "Greece", "Ελλάδα", "ελλαδα",
  "DE", "DEU", "Germany", "Γερμανία",
  "US", "USA", "usa", "United States", "United States of America",
  "GB", "uk", "UK", "United Kingdom", "England",
  "FR", "France", "IT", "Italy", "CY", "Cyprus", "ES", "Spain",
  "Czech Republic", "CZ", "Russia", "RU", "South Korea", "KR", "UAE", "AE",
  "Netherlands", "NL", "Türkiye", "Turkey", "TR",
  "300", "276", // ISO numeric (GR, DE)
  "zzz", "", "   ", "NotACountry", null, undefined,
];
let countryMismatch = 0;
for (const input of countryInputs) {
  const w = workerCountry(input as never);
  const s = sharedCountry(input as never);
  const match = w === s;
  if (!match) { countryMismatch++; console.log(`  country MISMATCH ${JSON.stringify(input)}: worker=${w} shared=${s}`); }
}
check(`country parity (${countryInputs.length} inputs, exact)`, countryMismatch === 0, `${countryMismatch} mismatches`);

// ── phone: valid inputs must match; invalid may differ (worker is lenient) ──
const phoneCases: Array<{ input: string; ctx?: Record<string, string> }> = [
  { input: "+306941234567" },
  { input: "+30 694 123 4567" },
  { input: "6941234567", ctx: { country: "GR" } },
  { input: "00306941234567" },
  { input: "+14155552671" },
  { input: "+1 415 555 2671" },
  { input: "4155552671", ctx: { country: "US" } },
  { input: "+442079460000" },
  { input: "2079460000", ctx: { country: "GB" } },
  { input: "+49 30 123456", ctx: { country: "DE" } },
  { input: "+33612345678" },
];
let validMatch = 0, validTotal = 0;
for (const { input, ctx } of phoneCases) {
  const s = sharedPhone(input, ctx);
  const w = workerPhone(input, ctx);
  if (s !== undefined) {
    validTotal++;
    if (w === s) validMatch++;
    else console.log(`  phone MISMATCH ${JSON.stringify(input)} ctx=${JSON.stringify(ctx)}: worker=${w} shared=${s}`);
  }
}
check(`phone parity on valid inputs (${validTotal})`, validMatch === validTotal, `${validMatch}/${validTotal}`);

// prefix-only / empty must be dropped by both
for (const input of ["+30", "+", "", "  ", "00"]) {
  const w = workerPhone(input);
  const s = sharedPhone(input);
  check(`phone drops ${JSON.stringify(input)} (worker=${w}, shared=${s})`, w === undefined && s === undefined);
}

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
