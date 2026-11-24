// myDATA (ΑΑΔΕ e-books) transmission — compliance track P2.
//
// Builds InvoicesDoc XML from an invoice snapshot, sends it over the AADE
// ERP channel (SendInvoices / CancelInvoice), and parses the response. The
// adapter is deliberately dependency-free: XML is assembled by hand and the
// response is extracted with targeted regexes (AADE responses are small,
// well-formed machine-generated documents).
//
// Environments:
//   sandbox    → https://mydataapidev.aade.gr/            (AADE dev portal keys)
//   production → https://mydatapi.aade.gr/myDATA/         (live e-books!)
//   mock       → no HTTP; deterministic fake marks. ONLY reachable when the
//                worker env sets MYDATA_MOCK === "true" (test scripts). Never
//                selectable from org settings — we do not fake side-effects.

export interface MydataCredentials {
  aadeUserId: string;
  subscriptionKey: string;
  environment: "sandbox" | "production";
}

export interface MydataLine {
  netAmount: number;
  vatAmount: number;
  vatRate: number;
  /** Delivery notes (9.3): moved quantity per line. */
  quantity?: number;
}

export interface MydataInvoiceInput {
  issuerVatNumber: string;
  counterpartVatNumber?: string;
  counterpartCountry?: string; // alpha-2, default GR
  series: string;
  sequenceNumber: number;
  issueDate: string; // YYYY-MM-DD
  docType: string; // Α.1138/2020 code, e.g. "1.1"
  currency: string;
  lines: MydataLine[];
  totals: { netAmount: number; vatAmount: number; grossAmount: number };
  paymentMethod?: string; // cash | card | transfer | other
  /** Credit notes: MARK of the credited document (required for 5.1). */
  correlatedMark?: string;
  /** Delivery notes (9.3): transport header data. */
  movePurpose?: number; // 1 sale, 5 return, 6 storage, 8 between premises
  dispatchDate?: string; // YYYY-MM-DD
  dispatchTime?: string; // HH:MM:SS
  vehicleNumber?: string;
}

export interface MydataSendResult {
  ok: boolean;
  mark?: string;
  uid?: string;
  authCode?: string;
  qrUrl?: string;
  errors?: string[];
  rawResponse: string;
}

// ── VAT category mapping (myDATA codes 1-8) ─────────────────────────────────
// 1=24%, 2=13%, 3=6%, 4=17%, 5=9%, 6=4%, 7=0% (exempt), 8=records without VAT.
export function vatCategoryForRate(rate: number): number {
  const r = Math.round(rate * 100) / 100;
  if (r === 24) return 1;
  if (r === 13) return 2;
  if (r === 6) return 3;
  if (r === 17) return 4;
  if (r === 9) return 5;
  if (r === 4) return 6;
  if (r === 0) return 7;
  return 8;
}

// ── Income classifications (Ε3) — sensible SMB defaults per doc type ────────
// Wholesale documents (τιμολόγια) classify as E3_561_001, retail (ΑΛΠ/ΑΠΥ) as
// E3_561_003. Goods → category1_1 (πώληση εμπορευμάτων), services →
// category1_3 (παροχή υπηρεσιών). Credit notes inherit the credited family
// via their own doc type (5.1 carries the B2B classification, 11.4 retail).
const GOODS_DOC_TYPES = new Set(["1.1", "11.1"]);
const RETAIL_DOC_TYPES = new Set(["11.1", "11.2", "11.4"]);

export function incomeClassificationFor(docType: string): {
  category: string;
  type: string;
} {
  const category = GOODS_DOC_TYPES.has(docType) ? "category1_1" : "category1_3";
  const type = RETAIL_DOC_TYPES.has(docType) ? "E3_561_003" : "E3_561_001";
  return { category, type };
}

// myDATA payment method codes: 1=business account, 3=cash, 5=on credit, 7=POS.
export function paymentMethodCode(method?: string): number {
  switch (method) {
    case "cash":
      return 3;
    case "card":
      return 7;
    case "transfer":
      return 1;
    default:
      return 5;
  }
}

// ── XML assembly ────────────────────────────────────────────────────────────

const esc = (v: string) =>
  v
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const money = (v: number) => (Math.round(v * 100) / 100).toFixed(2);

/** Retail documents (11.x) carry no counterpart; B2B documents require one. */
const isRetailDocType = (docType: string) => docType.startsWith("11.");

/** Transport documents (9.3) — quantity lines, no VAT/classifications. */
const isDeliveryDocType = (docType: string) => docType === "9.3";

export function buildInvoicesDocXml(input: MydataInvoiceInput): string {
  const cls = incomeClassificationFor(input.docType);
  const delivery = isDeliveryDocType(input.docType);
  const lines = input.lines
    .map((line, index) => {
      if (delivery) {
        // 9.3: moved quantity, zero value, vatCategory 8 (without VAT),
        // no income classification (non-accounting document).
        return `<invoiceDetails>
<lineNumber>${index + 1}</lineNumber>
<quantity>${Math.max(1, Number(line.quantity ?? 1))}</quantity>
<measurementUnit>1</measurementUnit>
<netValue>0.00</netValue>
<vatCategory>8</vatCategory>
<vatAmount>0.00</vatAmount>
</invoiceDetails>`;
      }
      const vatCategory = vatCategoryForRate(line.vatRate);
      return `<invoiceDetails>
<lineNumber>${index + 1}</lineNumber>
<netValue>${money(line.netAmount)}</netValue>
<vatCategory>${vatCategory}</vatCategory>
<vatAmount>${money(line.vatAmount)}</vatAmount>${
        vatCategory === 7
          ? "\n<vatExemptionCategory>1</vatExemptionCategory>"
          : ""
      }
<incomeClassification>
<icls:classificationType>${cls.type}</icls:classificationType>
<icls:classificationCategory>${cls.category}</icls:classificationCategory>
<icls:amount>${money(line.netAmount)}</icls:amount>
</incomeClassification>
</invoiceDetails>`;
    })
    .join("\n");

  const counterpart =
    !isRetailDocType(input.docType) && input.counterpartVatNumber
      ? `<counterpart>
<vatNumber>${esc(input.counterpartVatNumber)}</vatNumber>
<country>${esc(input.counterpartCountry || "GR")}</country>
<branch>0</branch>
</counterpart>`
      : "";

  const correlated = input.correlatedMark
    ? `<correlatedInvoices>${esc(input.correlatedMark)}</correlatedInvoices>`
    : "";

  // 9.3 transport header extras (issue-before-movement data).
  const deliveryHeader = delivery
    ? [
        input.vehicleNumber ? `<vehicleNumber>${esc(input.vehicleNumber)}</vehicleNumber>` : "",
        `<movePurpose>${input.movePurpose ?? 1}</movePurpose>`,
        input.dispatchDate ? `<dispatchDate>${esc(input.dispatchDate)}</dispatchDate>` : "",
        input.dispatchTime ? `<dispatchTime>${esc(input.dispatchTime)}</dispatchTime>` : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  const payments = delivery
    ? ""
    : `<paymentMethods>
<paymentMethodDetails>
<type>${paymentMethodCode(input.paymentMethod)}</type>
<amount>${money(input.totals.grossAmount)}</amount>
</paymentMethodDetails>
</paymentMethods>`;

  const summaryClassification = delivery
    ? ""
    : `<incomeClassification>
<icls:classificationType>${cls.type}</icls:classificationType>
<icls:classificationCategory>${cls.category}</icls:classificationCategory>
<icls:amount>${money(input.totals.netAmount)}</icls:amount>
</incomeClassification>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<InvoicesDoc xmlns="http://www.aade.gr/myDATA/invoice/v1.0" xmlns:icls="https://www.aade.gr/myDATA/incomeClassificaton/v1.0">
<invoice>
<issuer>
<vatNumber>${esc(input.issuerVatNumber)}</vatNumber>
<country>GR</country>
<branch>0</branch>
</issuer>
${counterpart}
<invoiceHeader>
<series>${esc(input.series)}</series>
<aa>${input.sequenceNumber}</aa>
<issueDate>${esc(input.issueDate)}</issueDate>
<invoiceType>${esc(input.docType)}</invoiceType>
<currency>${esc(input.currency || "EUR")}</currency>
${deliveryHeader}
${correlated}
</invoiceHeader>
${payments}
${lines}
<invoiceSummary>
<totalNetValue>${money(input.totals.netAmount)}</totalNetValue>
<totalVatAmount>${money(input.totals.vatAmount)}</totalVatAmount>
<totalWithheldAmount>0.00</totalWithheldAmount>
<totalFeesAmount>0.00</totalFeesAmount>
<totalStampDutyAmount>0.00</totalStampDutyAmount>
<totalOtherTaxesAmount>0.00</totalOtherTaxesAmount>
<totalDeductionsAmount>0.00</totalDeductionsAmount>
<totalGrossValue>${money(input.totals.grossAmount)}</totalGrossValue>
${summaryClassification}
</invoiceSummary>
</invoice>
</InvoicesDoc>`;
}

// ── Response parsing ────────────────────────────────────────────────────────

const extract = (xml: string, tag: string): string | undefined => {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i").exec(xml);
  return match?.[1]?.trim() || undefined;
};

const extractAll = (xml: string, tag: string): string[] => {
  const out: string[] = [];
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "gi");
  for (let m = re.exec(xml); m; m = re.exec(xml)) out.push(m[1].trim());
  return out;
};

export function parseSendResponse(xml: string): MydataSendResult {
  const statusCode = extract(xml, "statusCode");
  if (statusCode?.toLowerCase() === "success") {
    return {
      ok: true,
      mark: extract(xml, "invoiceMark"),
      uid: extract(xml, "invoiceUid"),
      authCode: extract(xml, "authenticationCode"),
      qrUrl: extract(xml, "qrUrl"),
      rawResponse: xml,
    };
  }
  const messages = extractAll(xml, "message");
  return {
    ok: false,
    errors: messages.length ? messages : [statusCode || "Transmission failed"],
    rawResponse: xml,
  };
}

export function parseCancelResponse(xml: string): MydataSendResult {
  const statusCode = extract(xml, "statusCode");
  if (statusCode?.toLowerCase() === "success") {
    return { ok: true, mark: extract(xml, "cancellationMark"), rawResponse: xml };
  }
  const messages = extractAll(xml, "message");
  return {
    ok: false,
    errors: messages.length ? messages : [statusCode || "Cancellation failed"],
    rawResponse: xml,
  };
}

// ── Transport ───────────────────────────────────────────────────────────────

const BASE_URLS: Record<MydataCredentials["environment"], string> = {
  sandbox: "https://mydataapidev.aade.gr",
  production: "https://mydatapi.aade.gr/myDATA",
};

interface MydataEnv {
  MYDATA_MOCK?: string;
}

let mockCounter = 0;

/** POST SendInvoices. In mock mode (tests only) returns deterministic marks. */
export async function sendInvoiceToAade(
  env: MydataEnv,
  creds: MydataCredentials,
  xml: string,
): Promise<MydataSendResult> {
  if (env.MYDATA_MOCK === "true") {
    mockCounter += 1;
    const mark = String(400001900000000 + mockCounter);
    return {
      ok: true,
      mark,
      uid: `MOCKUID${String(mockCounter).padStart(8, "0")}`,
      qrUrl: `https://mydata-mock.invalid/qr/${mark}`,
      rawResponse: "<mock/>",
    };
  }
  const response = await fetch(`${BASE_URLS[creds.environment]}/SendInvoices`, {
    method: "POST",
    headers: {
      "aade-user-id": creds.aadeUserId,
      "ocp-apim-subscription-key": creds.subscriptionKey,
      "Content-Type": "application/xml",
    },
    body: xml,
  });
  const body = await response.text();
  if (!response.ok) {
    return {
      ok: false,
      errors: [`AADE HTTP ${response.status}: ${body.slice(0, 500)}`],
      rawResponse: body,
    };
  }
  return parseSendResponse(body);
}

/** POST CancelInvoice?mark=… */
export async function cancelInvoiceAtAade(
  env: MydataEnv,
  creds: MydataCredentials,
  mark: string,
): Promise<MydataSendResult> {
  if (env.MYDATA_MOCK === "true") {
    mockCounter += 1;
    return {
      ok: true,
      mark: String(400001900000000 + mockCounter),
      rawResponse: "<mock/>",
    };
  }
  const url = `${BASE_URLS[creds.environment]}/CancelInvoice?mark=${encodeURIComponent(mark)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "aade-user-id": creds.aadeUserId,
      "ocp-apim-subscription-key": creds.subscriptionKey,
    },
  });
  const body = await response.text();
  if (!response.ok) {
    return {
      ok: false,
      errors: [`AADE HTTP ${response.status}: ${body.slice(0, 500)}`],
      rawResponse: body,
    };
  }
  return parseCancelResponse(body);
}

/** Mask a stored subscription key for client display: "••••1a2b". */
export function maskSecret(value: string): string {
  return value.length <= 4 ? "••••" : `••••${value.slice(-4)}`;
}

// ── Ψηφιακό πελατολόγιο (AADE digital client registry) ─────────────────────
// Same aade-user-id / subscription-key headers as myDATA. The endpoint path
// below follows the published AADE digital-clientele REST spec family;
// VERIFY it against the current spec revision before first live use — a
// mismatch fails cleanly (HTTP error captured on the entry, nothing faked).
const DCL_SEND_PATH = "/SendClientRegistrations";

export interface DclEntryInput {
  issuerVatNumber: string;
  vehiclePlate: string;
  entryType: string; // service | rental | wash | parking | other
  enteredAtIso: string; // YYYY-MM-DDTHH:mm:ss
  exitedAtIso?: string;
  customerVatNumber?: string;
  notes?: string;
}

export interface DclSendResult {
  ok: boolean;
  dclId?: string;
  errors?: string[];
  rawResponse: string;
}

/** POST one client-registry entry to AADE. Mock mode (tests) is offline. */
export async function sendClientRegistryEntry(
  env: MydataEnv,
  creds: MydataCredentials,
  entry: DclEntryInput,
): Promise<DclSendResult> {
  if (env.MYDATA_MOCK === "true") {
    mockCounter += 1;
    return {
      ok: true,
      dclId: `DCL${String(mockCounter).padStart(10, "0")}`,
      rawResponse: "<mock/>",
    };
  }
  const response = await fetch(`${BASE_URLS[creds.environment]}${DCL_SEND_PATH}`, {
    method: "POST",
    headers: {
      "aade-user-id": creds.aadeUserId,
      "ocp-apim-subscription-key": creds.subscriptionKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      issuerVatNumber: entry.issuerVatNumber,
      vehicleRegistrationNumber: entry.vehiclePlate,
      serviceType: entry.entryType,
      entryDateTime: entry.enteredAtIso,
      exitDateTime: entry.exitedAtIso,
      customerVatNumber: entry.customerVatNumber,
      comments: entry.notes,
    }),
  });
  const body = await response.text();
  if (!response.ok) {
    return {
      ok: false,
      errors: [`AADE HTTP ${response.status}: ${body.slice(0, 500)}`],
      rawResponse: body,
    };
  }
  // Success extraction is tolerant across JSON/XML response shapes.
  const idMatch =
    /"(?:registrationId|dclId|id)"\s*:\s*"?([A-Za-z0-9-]+)"?/.exec(body) ??
    /<(?:registrationId|dclId)>([^<]+)</.exec(body);
  return { ok: true, dclId: idMatch?.[1], rawResponse: body };
}
