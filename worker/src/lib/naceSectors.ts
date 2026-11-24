// Verbatim port of convex/lib/naceSectors.ts — AADE/NACE sector + item-type
// classifier. Keep in sync with the Convex original and the client classifier.
const NACE_SECTORS = [
  { code: "A", label: "ΤΟΜΕΑΣ Α — ΓΕΩΡΓΙΑ, ΔΑΣΟΚΟΜΙΑ ΚΑΙ ΑΛΙΕΙΑ", ranges: [[1, 3]] },
  { code: "B", label: "ΤΟΜΕΑΣ Β — ΟΡΥΧΕΙΑ ΚΑΙ ΛΑΤΟΜΕΙΑ", ranges: [[5, 9]] },
  { code: "C", label: "ΤΟΜΕΑΣ Γ — ΜΕΤΑΠΟΙΗΣΗ", ranges: [[10, 33]] },
  { code: "D", label: "ΤΟΜΕΑΣ Δ — ΠΑΡΟΧΗ ΗΛΕΚΤΡΙΚΟΥ ΡΕΥΜΑΤΟΣ, ΦΥΣΙΚΟΥ ΑΕΡΙΟΥ, ΑΤΜΟΥ ΚΑΙ ΚΛΙΜΑΤΙΣΜΟΥ", ranges: [[35, 35]] },
  { code: "E", label: "ΤΟΜΕΑΣ Ε — ΠΑΡΟΧΗ ΝΕΡΟΥ· ΕΠΕΞΕΡΓΑΣΙΑ ΛΥΜΑΤΩΝ ΚΑΙ ΔΙΑΧΕΙΡΙΣΗ ΑΠΟΒΛΗΤΩΝ", ranges: [[36, 39]] },
  { code: "F", label: "ΤΟΜΕΑΣ ΣΤ — ΚΑΤΑΣΚΕΥΕΣ", ranges: [[41, 43]] },
  { code: "G", label: "ΤΟΜΕΑΣ Ζ — ΧΟΝΔΡΙΚΟ ΚΑΙ ΛΙΑΝΙΚΟ ΕΜΠΟΡΙΟ· ΕΠΙΣΚΕΥΗ ΜΗΧΑΝΟΚΙΝΗΤΩΝ ΟΧΗΜΑΤΩΝ", ranges: [[45, 47]] },
  { code: "H", label: "ΤΟΜΕΑΣ Η — ΜΕΤΑΦΟΡΑ ΚΑΙ ΑΠΟΘΗΚΕΥΣΗ", ranges: [[49, 53]] },
  { code: "I", label: "ΤΟΜΕΑΣ Θ — ΔΙΑΜΟΝΗ ΚΑΙ ΥΠΗΡΕΣΙΕΣ ΕΣΤΙΑΣΗΣ", ranges: [[55, 56]] },
  { code: "J", label: "ΤΟΜΕΑΣ Ι — ΠΛΗΡΟΦΟΡΙΕΣ ΚΑΙ ΕΠΙΚΟΙΝΩΝΙΕΣ", ranges: [[58, 63]] },
  { code: "K", label: "ΤΟΜΕΑΣ Κ — ΧΡΗΜΑΤΟΠΙΣΤΩΤΙΚΕΣ ΚΑΙ ΑΣΦΑΛΙΣΤΙΚΕΣ ΔΡΑΣΤΗΡΙΟΤΗΤΕΣ", ranges: [[64, 66]] },
  { code: "L", label: "ΤΟΜΕΑΣ Λ — ΔΙΑΧΕΙΡΙΣΗ ΑΚΙΝΗΤΗΣ ΠΕΡΙΟΥΣΙΑΣ", ranges: [[68, 68]] },
  { code: "M", label: "ΤΟΜΕΑΣ Μ — ΕΠΑΓΓΕΛΜΑΤΙΚΕΣ, ΕΠΙΣΤΗΜΟΝΙΚΕΣ ΚΑΙ ΤΕΧΝΙΚΕΣ ΔΡΑΣΤΗΡΙΟΤΗΤΕΣ", ranges: [[69, 75]] },
  { code: "N", label: "ΤΟΜΕΑΣ Ν — ΔΙΟΙΚΗΤΙΚΕΣ ΚΑΙ ΥΠΟΣΤΗΡΙΚΤΙΚΕΣ ΔΡΑΣΤΗΡΙΟΤΗΤΕΣ", ranges: [[77, 82]] },
  { code: "O", label: "ΤΟΜΕΑΣ Ξ — ΔΗΜΟΣΙΑ ΔΙΟΙΚΗΣΗ ΚΑΙ ΑΜΥΝΑ· ΥΠΟΧΡΕΩΤΙΚΗ ΚΟΙΝΩΝΙΚΗ ΑΣΦΑΛΙΣΗ", ranges: [[84, 84]] },
  { code: "P", label: "ΤΟΜΕΑΣ Ο — ΕΚΠΑΙΔΕΥΣΗ", ranges: [[85, 85]] },
  { code: "Q", label: "ΤΟΜΕΑΣ Π — ΔΡΑΣΤΗΡΙΟΤΗΤΕΣ ΥΓΕΙΑΣ ΚΑΙ ΚΟΙΝΩΝΙΚΗΣ ΜΕΡΙΜΝΑΣ", ranges: [[86, 88]] },
  { code: "R", label: "ΤΟΜΕΑΣ Ρ — ΤΕΧΝΕΣ, ΔΙΑΣΚΕΔΑΣΗ ΚΑΙ ΨΥΧΑΓΩΓΙΑ", ranges: [[90, 93]] },
  { code: "S", label: "ΤΟΜΕΑΣ Σ — ΑΛΛΕΣ ΔΡΑΣΤΗΡΙΟΤΗΤΕΣ ΠΑΡΟΧΗΣ ΥΠΗΡΕΣΙΩΝ", ranges: [[94, 96]] },
  { code: "T", label: "ΤΟΜΕΑΣ Τ — ΔΡΑΣΤΗΡΙΟΤΗΤΕΣ ΝΟΙΚΟΚΥΡΙΩΝ", ranges: [[97, 98]] },
  { code: "U", label: "ΤΟΜΕΑΣ Φ — ΔΡΑΣΤΗΡΙΟΤΗΤΕΣ ΕΤΕΡΟΔΙΚΩΝ ΟΡΓΑΝΙΣΜΩΝ ΚΑΙ ΦΟΡΕΩΝ", ranges: [[99, 99]] },
] as const;

const sectorMap = new Map<string, (typeof NACE_SECTORS)[number]>(
  NACE_SECTORS.map((sector) => [sector.code, sector]),
);

const SERVICE_DIVISION_RANGES = [
  [49, 53], [55, 56], [58, 66], [68, 75], [77, 82],
  [84, 85], [86, 88], [90, 96], [97, 99],
] as const;

function getDivisionFromCategoryCode(categoryCode = "") {
  const normalized = categoryCode.toString().slice(0, 2);
  const division = parseInt(normalized, 10);
  return Number.isNaN(division) ? null : division;
}

export function getSectorByCode(sectorCode = "") {
  if (typeof sectorCode !== "string") return null;
  return sectorMap.get(sectorCode.trim().toUpperCase()) ?? null;
}

export function getSectorByCategoryCode(categoryCode: string | undefined) {
  const division = getDivisionFromCategoryCode(categoryCode);
  if (division === null) return null;
  return (
    NACE_SECTORS.find((s) => s.ranges.some(([a, b]) => division >= a && division <= b)) ?? null
  );
}

export function normalizeSectorCode(sectorCode: string | undefined) {
  const sector = getSectorByCode(sectorCode);
  return sector ? sector.code : null;
}

export function inferItemTypeByCategoryCode(categoryCode: string | undefined) {
  const division = getDivisionFromCategoryCode(categoryCode);
  if (division === null) return "product";
  const isService = SERVICE_DIVISION_RANGES.some(([a, b]) => division >= a && division <= b);
  return isService ? "service" : "product";
}
