// The NACE Rev. 2 sections (the Greek ΚΑΔ sections): each one's name, a
// translation key, and the class-code divisions it covers. The item type is
// the owner's choice: no classification code decides it.
export const NACE_SECTIONS = {
  A: { label: "Section A — Agriculture, forestry and fishing", divisions: [[1, 3]] },
  B: { label: "Section B — Mining and quarrying", divisions: [[5, 9]] },
  C: { label: "Section C — Manufacturing", divisions: [[10, 33]] },
  D: { label: "Section D — Electricity, gas, steam and air conditioning supply", divisions: [[35, 35]] },
  E: { label: "Section E — Water supply; sewerage, waste management and remediation activities", divisions: [[36, 39]] },
  F: { label: "Section F — Construction", divisions: [[41, 43]] },
  G: { label: "Section G — Wholesale and retail trade; repair of motor vehicles and motorcycles", divisions: [[45, 47]] },
  H: { label: "Section H — Transportation and storage", divisions: [[49, 53]] },
  I: { label: "Section I — Accommodation and food service activities", divisions: [[55, 56]] },
  J: { label: "Section J — Information and communication", divisions: [[58, 63]] },
  K: { label: "Section K — Financial and insurance activities", divisions: [[64, 66]] },
  L: { label: "Section L — Real estate activities", divisions: [[68, 68]] },
  M: { label: "Section M — Professional, scientific and technical activities", divisions: [[69, 75]] },
  N: { label: "Section N — Administrative and support service activities", divisions: [[77, 82]] },
  O: { label: "Section O — Public administration and defence; compulsory social security", divisions: [[84, 84]] },
  P: { label: "Section P — Education", divisions: [[85, 85]] },
  Q: { label: "Section Q — Human health and social work activities", divisions: [[86, 88]] },
  R: { label: "Section R — Arts, entertainment and recreation", divisions: [[90, 93]] },
  S: { label: "Section S — Other service activities", divisions: [[94, 96]] },
  T: { label: "Section T — Activities of households as employers", divisions: [[97, 98]] },
  U: { label: "Section U — Activities of extraterritorial organisations and bodies", divisions: [[99, 99]] },
} as const satisfies Record<string, { label: string; divisions: readonly (readonly [number, number])[] }>;

export type NaceSection = keyof typeof NACE_SECTIONS;

const isSection = (code: string): code is NaceSection => Object.prototype.hasOwnProperty.call(NACE_SECTIONS, code);

/** A section code as typed ("c", " C ") as its letter, or null for none. */
export function normalizeNaceSection(code: string | null | undefined): NaceSection | null {
  const letter = typeof code === "string" ? code.trim().toUpperCase() : "";
  return isSection(letter) ? letter : null;
}

/** The section a class code ("45.20") belongs to, by its two-digit division; null when none does. */
export function naceSectionOf(categoryCode: string | null | undefined): NaceSection | null {
  const division = Number.parseInt(String(categoryCode ?? "").slice(0, 2), 10);
  if (Number.isNaN(division)) return null;
  const found = Object.entries(NACE_SECTIONS).find(([, { divisions }]) =>
    divisions.some(([first, last]) => division >= first && division <= last),
  );
  return found ? (found[0] as NaceSection) : null;
}
