import { defineVocabulary } from "@/lib/vocabulary";

/** The NACE Rev. 2 sections, by their official names (Greek: the ΚΑΔ sections). */
export const NACE_SECTOR = defineVocabulary({
  A: { label: "Section A — Agriculture, forestry and fishing" },
  B: { label: "Section B — Mining and quarrying" },
  C: { label: "Section C — Manufacturing" },
  D: { label: "Section D — Electricity, gas, steam and air conditioning supply" },
  E: { label: "Section E — Water supply; sewerage, waste management and remediation activities" },
  F: { label: "Section F — Construction" },
  G: { label: "Section G — Wholesale and retail trade; repair of motor vehicles and motorcycles" },
  H: { label: "Section H — Transportation and storage" },
  I: { label: "Section I — Accommodation and food service activities" },
  J: { label: "Section J — Information and communication" },
  K: { label: "Section K — Financial and insurance activities" },
  L: { label: "Section L — Real estate activities" },
  M: { label: "Section M — Professional, scientific and technical activities" },
  N: { label: "Section N — Administrative and support service activities" },
  O: { label: "Section O — Public administration and defence; compulsory social security" },
  P: { label: "Section P — Education" },
  Q: { label: "Section Q — Human health and social work activities" },
  R: { label: "Section R — Arts, entertainment and recreation" },
  S: { label: "Section S — Other service activities" },
  T: { label: "Section T — Activities of households as employers" },
  U: { label: "Section U — Activities of extraterritorial organisations and bodies" },
});
