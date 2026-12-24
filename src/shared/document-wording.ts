// A business document's fixed wording in each language it can be issued in:
// the interface's six (spec stories 80 and 120). The local service snapshots
// the labels into each document as it is issued, and the PDF, print, email
// draft, reminder and appointment letter templates read the rest from here, so no template
// hard-codes a language. The document title comes from the business file's
// document titles (business-documents.ts), not from here. A translator edits
// the language's block; every block has the same keys.

import { FALLBACK_LANGUAGE, isLanguage, type Language } from "./i18n-core";
import type { PaymentMethod, SaleSourceType } from "./vocabularies";
import { currencyDecimals } from "./currency";
import { numberWords } from "./number-words";
import { findUnit, type UnitCode } from "./units";

/** The units a document words; the rest are symbols every language writes alike. */
type WordUnits = Record<Exclude<UnitCode, "kg" | "g" | "l" | "ml" | "m" | "cm">, readonly [one: string, other: string]>;

/** The minor unit's name by currency code; `default` for the rest (shortcut: one generic name per language, add a currency when its minor unit reads wrong). */
type MinorUnits = { default: string } & Record<string, string>;

/**
 * A document's language: `value` when it is a document language, else
 * `fallback` (the window passes the interface language, which is the
 * computer's when it ships), else English.
 */
export const documentLanguage = (value: unknown, fallback?: unknown): Language =>
  isLanguage(value) ? value : isLanguage(fallback) ? fallback : FALLBACK_LANGUAGE;

const en = {
  // The labels each document snapshots as it is issued.
  labels: {
    issueDate: "Issue date",
    dueDate: "Due date",
    issuer: "Issuer",
    customer: "Customer",
    contactName: "Contact",
    taxId: "VAT / Tax ID",
    taxOffice: "Tax office",
    profession: "Profession",
    quantity: "Qty",
    unitPrice: "Unit price",
    discount: "Discount",
    vatRate: "VAT",
    subtotal: "Net subtotal",
    totalVat: "VAT total",
    grandTotal: "Amount due",
    paymentMethod: "Payment method",
    currency: "Currency",
  },
  paymentMethods: { cash: "Cash", card: "Card", transfer: "Bank transfer", other: "Other" } satisfies Record<PaymentMethod, string>,
  // What a document says about its source record.
  source: {
    saleId: "Sale ID",
    quoteId: "Quote ID",
    repairOrderId: "Repair order ID",
    vehicle: "Vehicle",
    vin: "VIN",
    plate: "Plate",
    listingId: "Listing ID",
    rentalId: "Rental ID",
    rentalPeriod: "Rental period",
    pickupMileage: "Pickup mileage",
    returnMileage: "Return mileage",
    creditsDocument: "Credits document",
    walkInCustomer: "Walk-in customer",
    repairWork: "Repair work",
    rental: "Rental",
  },
  // The PDF and print templates.
  template: {
    serialNumber: "Serial Number",
    billedBy: "Billed By",
    billedTo: "Billed To",
    item: "Item",
    qty: "Qty",
    price: "Price",
    total: "Total",
    cancelled: "CANCELLED",
    beneficiary: "Beneficiary",
    paymentReference: "Payment reference",
    totalInWords: "Invoice Total (in words)",
    validUntil: "Valid until",
  },
  // A delivery note's transport facts.
  delivery: {
    vehiclePlate: "Vehicle plate",
    movementPurpose: "Movement purpose",
    dispatchDate: "Dispatch date",
    loadingAddress: "Loading address",
    unloadingAddress: "Unloading address",
    purposes: { sale: "Sale", return: "Return", storage: "Storage", internal_transfer: "Internal transfer" },
  },
  // The total-in-words line: "<whole> <currency> <and> <minor> <minor unit>".
  amountWords: { and: "and", minorUnits: { default: "cents", GBP: "pence" } as MinorUnits },
  // A worded unit, [one, other] by the language's plural rule; a symbol (kg, l, m) prints as itself.
  units: { pcs: ["piece", "pieces"], box: ["box", "boxes"], pack: ["pack", "packs"], set: ["set", "sets"], hour: ["hour", "hours"], day: ["day", "days"], night: ["night", "nights"], service: ["service", "services"], session: ["session", "sessions"], guest: ["guest", "guests"], vehicle: ["vehicle", "vehicles"] } as WordUnits,
  email: {
    greeting: (name: string) => `Hello ${name},`,
    body: (customer: string | undefined, document: string, issuer: string) =>
      `Dear ${customer || "customer"},\n\nPlease find attached ${document}.\n\n${issuer}`,
    quote: (number: string, total: string, validUntil: string | null) =>
      validUntil
        ? `Please find attached our quote ${number} for ${total}, valid until ${validUntil}.`
        : `Please find attached our quote ${number} for ${total}.`,
  },
  reminder: {
    subject: (amount: string) => `Payment reminder: ${amount} outstanding`,
    body: (name: string, amount: string) =>
      `Dear ${name},\n\nOur records show an outstanding balance of ${amount}. We would appreciate settlement at your earliest convenience.\n\nThank you.`,
  },
  // A customer's statement: their sales, returns and payments between two days.
  statement: {
    title: "Statement of account",
    from: "From",
    to: "To",
    date: "Date",
    description: "Description",
    charged: "Charged",
    credited: "Credited",
    balance: "Balance",
    opening: "Opening balance",
    due: "Amount due",
    balanceOn: (date: string) => `Balance on ${date}`,
    inFavour: "In your favour",
    amountInFavour: (amount: string) => `${amount} in your favour`,
    kinds: { sale: "Sale", return: "Return", payment: "Payment", refund: "Paid back" },
    dueOn: (date: string) => `due ${date}`,
    body: (from: string, to: string, balance: string) =>
      `Please find attached your statement of account from ${from} to ${to}. The balance on ${to} is ${balance}.`,
  },
  // The appointment confirmation letter (the greeting is email.greeting).
  appointment: {
    title: "Appointment confirmation",
    confirmed: "Your appointment is confirmed.",
    topic: "Appointment topic",
    date: "Date",
    time: "Time",
    staff: "Staff member",
    location: "Location",
  },
  // A repair order as the estimate its customer accepts.
  repair: {
    estimate: "Repair estimate",
    mileage: "Mileage",
    accepted: "Accepted, date and signature",
    body: (code: string, total: string) => `Please find attached our repair estimate ${code} for ${total}.`,
  },
  // The same order on the workshop's own paper.
  jobCard: {
    title: "Job card",
    opened: "Opened",
    complaint: "Complaint",
    diagnosis: "Diagnosis",
    recommendation: "Recommendation",
    technician: "Technician",
    hoursWorked: "Hours worked",
  },
};

export type DocumentWording = typeof en;

const el: DocumentWording = {
  labels: {
    issueDate: "Ημερομηνία έκδοσης",
    dueDate: "Ημερομηνία λήξης",
    issuer: "Εκδότης",
    customer: "Πελάτης",
    contactName: "Επαφή",
    taxId: "ΑΦΜ",
    taxOffice: "ΔΟΥ",
    profession: "Επάγγελμα",
    quantity: "Ποσ.",
    unitPrice: "Τιμή μον.",
    discount: "Έκπτωση",
    vatRate: "ΦΠΑ",
    subtotal: "Καθαρή αξία",
    totalVat: "Σύνολο ΦΠΑ",
    grandTotal: "Πληρωτέο",
    paymentMethod: "Τρόπος πληρωμής",
    currency: "Νόμισμα",
  },
  paymentMethods: { cash: "Μετρητά", card: "Κάρτα", transfer: "Τραπεζική μεταφορά", other: "Άλλο" },
  source: {
    saleId: "Αρ. πώλησης",
    quoteId: "Αρ. προσφοράς",
    repairOrderId: "Αρ. εντολής",
    vehicle: "Όχημα",
    vin: "VIN",
    plate: "Πινακίδα",
    listingId: "Αρ. καταχώρισης",
    rentalId: "Αρ. μίσθωσης",
    rentalPeriod: "Περίοδος μίσθωσης",
    pickupMileage: "Χλμ. παραλαβής",
    returnMileage: "Χλμ. επιστροφής",
    creditsDocument: "Πιστώνει παραστατικό",
    walkInCustomer: "Πελάτης λιανικής",
    repairWork: "Εργασία επισκευής",
    rental: "Μίσθωση",
  },
  template: {
    serialNumber: "Σειριακός αριθμός",
    billedBy: "Εκδότης",
    billedTo: "Πελάτης",
    item: "Περιγραφή",
    qty: "Ποσ.",
    price: "Τιμή μον.",
    total: "Σύνολο",
    cancelled: "ΑΚΥΡΩΜΕΝΟ",
    beneficiary: "Δικαιούχος",
    paymentReference: "Κωδικός πληρωμής",
    totalInWords: "Σύνολο παραστατικού (ολογράφως)",
    validUntil: "Ισχύει έως",
  },
  delivery: {
    vehiclePlate: "Αρ. οχήματος",
    movementPurpose: "Σκοπός διακίνησης",
    dispatchDate: "Ημ/νία αποστολής",
    loadingAddress: "Τόπος φόρτωσης",
    unloadingAddress: "Τόπος παράδοσης",
    purposes: { sale: "Πώληση", return: "Επιστροφή", storage: "Φύλαξη", internal_transfer: "Ενδοδιακίνηση" },
  },
  amountWords: { and: "και", minorUnits: { default: "λεπτά" } },
  units: { pcs: ["τεμάχιο", "τεμάχια"], box: ["κουτί", "κουτιά"], pack: ["πακέτο", "πακέτα"], set: ["σετ", "σετ"], hour: ["ώρα", "ώρες"], day: ["ημέρα", "ημέρες"], night: ["διανυκτέρευση", "διανυκτερεύσεις"], service: ["υπηρεσία", "υπηρεσίες"], session: ["συνεδρία", "συνεδρίες"], guest: ["άτομο", "άτομα"], vehicle: ["όχημα", "οχήματα"] },
  email: {
    greeting: (name) => `Αγαπητέ/ή ${name},`,
    body: (customer, document, issuer) => `Αγαπητέ/ή ${customer || "πελάτη"},\n\nΕπισυνάπτεται ${document}.\n\n${issuer}`,
    quote: (number, total, validUntil) =>
      validUntil
        ? `Σας επισυνάπτουμε την προσφορά μας ${number} ύψους ${total}, με ισχύ έως ${validUntil}.`
        : `Σας επισυνάπτουμε την προσφορά μας ${number} ύψους ${total}.`,
  },
  reminder: {
    subject: (amount) => `Υπενθύμιση πληρωμής: υπόλοιπο ${amount}`,
    body: (name, amount) =>
      `Αγαπητέ/ή ${name},\n\nΑπό τα στοιχεία μας προκύπτει ανεξόφλητο υπόλοιπο ${amount}. Παρακαλούμε για την τακτοποίησή του.\n\nΕυχαριστούμε.`,
  },
  // The appointment confirmation letter (the greeting is email.greeting).
  statement: {
    title: "Κίνηση λογαριασμού",
    from: "Από",
    to: "Έως",
    date: "Ημερομηνία",
    description: "Περιγραφή",
    charged: "Χρέωση",
    credited: "Πίστωση",
    balance: "Υπόλοιπο",
    opening: "Προηγούμενο υπόλοιπο",
    due: "Οφειλόμενο ποσό",
    balanceOn: (date: string) => `Υπόλοιπο στις ${date}`,
    inFavour: "Υπέρ σας",
    amountInFavour: (amount: string) => `${amount} υπέρ σας`,
    kinds: { sale: "Πώληση", return: "Επιστροφή", payment: "Πληρωμή", refund: "Επιστροφή χρημάτων" },
    dueOn: (date: string) => `λήξη ${date}`,
    body: (from: string, to: string, balance: string) =>
      `Θα βρείτε συνημμένη την κίνηση του λογαριασμού σας από ${from} έως ${to}. Το υπόλοιπο στις ${to} είναι ${balance}.`,
  },
  appointment: {
    title: "Επιβεβαίωση ραντεβού",
    confirmed: "Το ραντεβού σας επιβεβαιώθηκε.",
    topic: "Θέμα ραντεβού",
    date: "Ημερομηνία",
    time: "Ώρα",
    staff: "Εργαζόμενος",
    location: "Τοποθεσία",
  },
  repair: {
    estimate: "Εκτίμηση επισκευής",
    mileage: "Χιλιόμετρα",
    accepted: "Αποδοχή, ημερομηνία και υπογραφή",
    body: (code, total) => `Σας επισυνάπτουμε την εκτίμηση επισκευής ${code} ύψους ${total}.`,
  },
  jobCard: {
    title: "Κάρτα εργασίας",
    opened: "Άνοιγμα",
    complaint: "Παρατήρηση πελάτη",
    diagnosis: "Διάγνωση",
    recommendation: "Προτάσεις",
    technician: "Τεχνικός",
    hoursWorked: "Ώρες εργασίας",
  },
};

const de: DocumentWording = {
  labels: {
    issueDate: "Ausstellungsdatum",
    dueDate: "Fälligkeitsdatum",
    issuer: "Aussteller",
    customer: "Kunde",
    contactName: "Ansprechpartner",
    taxId: "USt-IdNr. / Steuernr.",
    taxOffice: "Finanzamt",
    profession: "Tätigkeit",
    quantity: "Menge",
    unitPrice: "Einzelpreis",
    discount: "Rabatt",
    vatRate: "USt.",
    subtotal: "Zwischensumme netto",
    totalVat: "USt. gesamt",
    grandTotal: "Zu zahlen",
    paymentMethod: "Zahlungsart",
    currency: "Währung",
  },
  paymentMethods: { cash: "Bar", card: "Karte", transfer: "Überweisung", other: "Sonstige" },
  source: {
    saleId: "Verkaufs-Nr.",
    quoteId: "Angebots-Nr.",
    repairOrderId: "Werkstattauftrag-Nr.",
    vehicle: "Fahrzeug",
    vin: "FIN",
    plate: "Kennzeichen",
    listingId: "Inserats-Nr.",
    rentalId: "Miet-Nr.",
    rentalPeriod: "Mietzeitraum",
    pickupMileage: "Km-Stand bei Abholung",
    returnMileage: "Km-Stand bei Rückgabe",
    creditsDocument: "Gutschrift zu Beleg",
    walkInCustomer: "Laufkunde",
    repairWork: "Reparaturarbeiten",
    rental: "Vermietung",
  },
  template: {
    serialNumber: "Seriennummer",
    billedBy: "Rechnungssteller",
    billedTo: "Rechnungsempfänger",
    item: "Position",
    qty: "Menge",
    price: "Preis",
    total: "Gesamt",
    cancelled: "STORNIERT",
    beneficiary: "Begünstigter",
    paymentReference: "Zahlungsreferenz",
    totalInWords: "Gesamtbetrag (in Worten)",
    validUntil: "Gültig bis",
  },
  delivery: {
    vehiclePlate: "Fahrzeugkennzeichen",
    movementPurpose: "Zweck der Beförderung",
    dispatchDate: "Versanddatum",
    loadingAddress: "Ladeort",
    unloadingAddress: "Entladeort",
    purposes: { sale: "Verkauf", return: "Rücksendung", storage: "Lagerung", internal_transfer: "Interne Umlagerung" },
  },
  amountWords: { and: "und", minorUnits: { default: "Cent" } },
  units: { pcs: ["Stück", "Stück"], box: ["Karton", "Kartons"], pack: ["Packung", "Packungen"], set: ["Set", "Sets"], hour: ["Stunde", "Stunden"], day: ["Tag", "Tage"], night: ["Nacht", "Nächte"], service: ["Leistung", "Leistungen"], session: ["Sitzung", "Sitzungen"], guest: ["Gast", "Gäste"], vehicle: ["Fahrzeug", "Fahrzeuge"] },
  email: {
    greeting: (name) => `Guten Tag ${name},`,
    body: (customer, document, issuer) =>
      `${customer ? `Guten Tag ${customer}` : "Guten Tag"},\n\nanbei erhalten Sie ${document}.\n\n${issuer}`,
    quote: (number, total, validUntil) =>
      validUntil
        ? `Anbei erhalten Sie unser Angebot ${number} über ${total}, gültig bis ${validUntil}.`
        : `Anbei erhalten Sie unser Angebot ${number} über ${total}.`,
  },
  reminder: {
    subject: (amount) => `Zahlungserinnerung: ${amount} offen`,
    body: (name, amount) =>
      `Guten Tag ${name},\n\nlaut unseren Unterlagen ist ein Betrag von ${amount} offen. Wir bitten um baldige Begleichung.\n\nVielen Dank.`,
  },
  // The appointment confirmation letter (the greeting is email.greeting).
  statement: {
    title: "Kontoauszug",
    from: "Von",
    to: "Bis",
    date: "Datum",
    description: "Beschreibung",
    charged: "Belastung",
    credited: "Gutschrift",
    balance: "Saldo",
    opening: "Anfangssaldo",
    due: "Offener Betrag",
    balanceOn: (date: string) => `Saldo am ${date}`,
    inFavour: "Zu Ihren Gunsten",
    amountInFavour: (amount: string) => `${amount} zu Ihren Gunsten`,
    kinds: { sale: "Verkauf", return: "Retoure", payment: "Zahlung", refund: "Erstattung" },
    dueOn: (date: string) => `fällig ${date}`,
    body: (from: string, to: string, balance: string) =>
      `anbei erhalten Sie Ihren Kontoauszug vom ${from} bis ${to}. Der Saldo am ${to} beträgt ${balance}.`,
  },
  appointment: {
    title: "Terminbestätigung",
    confirmed: "Ihr Termin ist bestätigt.",
    topic: "Terminleistung",
    date: "Datum",
    time: "Uhrzeit",
    staff: "Mitarbeiter",
    location: "Standort",
  },
  repair: {
    estimate: "Kostenvoranschlag",
    mileage: "Kilometerstand",
    accepted: "Angenommen, Datum und Unterschrift",
    body: (code, total) => `Anbei erhalten Sie unseren Kostenvoranschlag ${code} über ${total}.`,
  },
  jobCard: {
    title: "Arbeitskarte",
    opened: "Eröffnet",
    complaint: "Beanstandung",
    diagnosis: "Diagnose",
    recommendation: "Empfehlung",
    technician: "Techniker",
    hoursWorked: "Geleistete Stunden",
  },
};

const fr: DocumentWording = {
  labels: {
    issueDate: "Date d'émission",
    dueDate: "Date d'échéance",
    issuer: "Émetteur",
    customer: "Client",
    contactName: "Contact",
    taxId: "N° TVA / identifiant fiscal",
    taxOffice: "Service des impôts",
    profession: "Activité",
    quantity: "Qté",
    unitPrice: "Prix unitaire",
    discount: "Remise",
    vatRate: "TVA",
    subtotal: "Sous-total HT",
    totalVat: "Total TVA",
    grandTotal: "Montant à payer",
    paymentMethod: "Mode de paiement",
    currency: "Devise",
  },
  paymentMethods: { cash: "Espèces", card: "Carte", transfer: "Virement", other: "Autre" },
  source: {
    saleId: "N° de vente",
    quoteId: "N° de devis",
    repairOrderId: "N° d'ordre de réparation",
    vehicle: "Véhicule",
    vin: "VIN",
    plate: "Immatriculation",
    listingId: "N° d'annonce",
    rentalId: "N° de location",
    rentalPeriod: "Période de location",
    pickupMileage: "Kilométrage au départ",
    returnMileage: "Kilométrage au retour",
    creditsDocument: "Avoir sur le document",
    walkInCustomer: "Client de passage",
    repairWork: "Travaux de réparation",
    rental: "Location",
  },
  template: {
    serialNumber: "Numéro de série",
    billedBy: "Émis par",
    billedTo: "Facturé à",
    item: "Article",
    qty: "Qté",
    price: "Prix",
    total: "Total",
    cancelled: "ANNULÉ",
    beneficiary: "Bénéficiaire",
    paymentReference: "Référence de paiement",
    totalInWords: "Total (en lettres)",
    validUntil: "Valable jusqu'au",
  },
  delivery: {
    vehiclePlate: "Immatriculation du véhicule",
    movementPurpose: "Motif du transport",
    dispatchDate: "Date d'expédition",
    loadingAddress: "Lieu de chargement",
    unloadingAddress: "Lieu de livraison",
    purposes: { sale: "Vente", return: "Retour", storage: "Stockage", internal_transfer: "Transfert interne" },
  },
  amountWords: { and: "et", minorUnits: { default: "centimes" } },
  units: { pcs: ["pièce", "pièces"], box: ["boîte", "boîtes"], pack: ["paquet", "paquets"], set: ["lot", "lots"], hour: ["heure", "heures"], day: ["jour", "jours"], night: ["nuit", "nuits"], service: ["prestation", "prestations"], session: ["séance", "séances"], guest: ["personne", "personnes"], vehicle: ["véhicule", "véhicules"] },
  email: {
    greeting: (name) => `Bonjour ${name},`,
    body: (customer, document, issuer) =>
      `${customer ? `Bonjour ${customer}` : "Bonjour"},\n\nVeuillez trouver ci-joint ${document}.\n\n${issuer}`,
    quote: (number, total, validUntil) =>
      validUntil
        ? `Veuillez trouver ci-joint notre devis ${number} d'un montant de ${total}, valable jusqu'au ${validUntil}.`
        : `Veuillez trouver ci-joint notre devis ${number} d'un montant de ${total}.`,
  },
  reminder: {
    subject: (amount) => `Rappel de paiement : ${amount} restant dû`,
    body: (name, amount) =>
      `Bonjour ${name},\n\nSelon nos dossiers, un solde de ${amount} reste à régler. Nous vous remercions de bien vouloir procéder au règlement dans les meilleurs délais.\n\nMerci.`,
  },
  // The appointment confirmation letter (the greeting is email.greeting).
  statement: {
    title: "Relevé de compte",
    from: "Du",
    to: "Au",
    date: "Date",
    description: "Description",
    charged: "Débit",
    credited: "Crédit",
    balance: "Solde",
    opening: "Solde initial",
    due: "Montant dû",
    balanceOn: (date: string) => `Solde au ${date}`,
    inFavour: "En votre faveur",
    amountInFavour: (amount: string) => `${amount} en votre faveur`,
    kinds: { sale: "Vente", return: "Retour", payment: "Paiement", refund: "Remboursement" },
    dueOn: (date: string) => `échéance ${date}`,
    body: (from: string, to: string, balance: string) =>
      `Veuillez trouver ci-joint votre relevé de compte du ${from} au ${to}. Le solde au ${to} est de ${balance}.`,
  },
  appointment: {
    title: "Confirmation de rendez-vous",
    confirmed: "Votre rendez-vous est confirmé.",
    topic: "Prestation de rendez-vous",
    date: "Date",
    time: "Heure",
    staff: "Membre du personnel",
    location: "Emplacement",
  },
  repair: {
    estimate: "Devis de réparation",
    mileage: "Kilométrage",
    accepted: "Bon pour accord, date et signature",
    body: (code, total) => `Veuillez trouver ci-joint notre devis de réparation ${code} d'un montant de ${total}.`,
  },
  jobCard: {
    title: "Fiche d'atelier",
    opened: "Ouvert le",
    complaint: "Problème signalé",
    diagnosis: "Diagnostic",
    recommendation: "Recommandation",
    technician: "Technicien",
    hoursWorked: "Heures travaillées",
  },
};

const es: DocumentWording = {
  labels: {
    issueDate: "Fecha de emisión",
    dueDate: "Fecha de vencimiento",
    issuer: "Emisor",
    customer: "Cliente",
    contactName: "Contacto",
    taxId: "NIF / IVA",
    taxOffice: "Delegación de Hacienda",
    profession: "Actividad",
    quantity: "Cant.",
    unitPrice: "Precio unitario",
    discount: "Descuento",
    vatRate: "IVA",
    subtotal: "Subtotal",
    totalVat: "Total IVA",
    grandTotal: "Importe a pagar",
    paymentMethod: "Forma de pago",
    currency: "Moneda",
  },
  paymentMethods: { cash: "Efectivo", card: "Tarjeta", transfer: "Transferencia", other: "Otro" },
  source: {
    saleId: "N.º de venta",
    quoteId: "N.º de presupuesto",
    repairOrderId: "N.º de orden de reparación",
    vehicle: "Vehículo",
    vin: "VIN",
    plate: "Matrícula",
    listingId: "N.º de anuncio",
    rentalId: "N.º de alquiler",
    rentalPeriod: "Periodo de alquiler",
    pickupMileage: "Kilometraje de recogida",
    returnMileage: "Kilometraje de devolución",
    creditsDocument: "Rectifica el documento",
    walkInCustomer: "Cliente ocasional",
    repairWork: "Trabajo de reparación",
    rental: "Alquiler",
  },
  template: {
    serialNumber: "Número de serie",
    billedBy: "Emitido por",
    billedTo: "Facturado a",
    item: "Concepto",
    qty: "Cant.",
    price: "Precio",
    total: "Total",
    cancelled: "ANULADO",
    beneficiary: "Beneficiario",
    paymentReference: "Referencia de pago",
    totalInWords: "Total (en letras)",
    validUntil: "Válido hasta",
  },
  delivery: {
    vehiclePlate: "Matrícula del vehículo",
    movementPurpose: "Motivo del traslado",
    dispatchDate: "Fecha de envío",
    loadingAddress: "Lugar de carga",
    unloadingAddress: "Lugar de entrega",
    purposes: { sale: "Venta", return: "Devolución", storage: "Almacenamiento", internal_transfer: "Traslado interno" },
  },
  amountWords: { and: "con", minorUnits: { default: "céntimos" } },
  units: { pcs: ["unidad", "unidades"], box: ["caja", "cajas"], pack: ["paquete", "paquetes"], set: ["juego", "juegos"], hour: ["hora", "horas"], day: ["día", "días"], night: ["noche", "noches"], service: ["servicio", "servicios"], session: ["sesión", "sesiones"], guest: ["huésped", "huéspedes"], vehicle: ["vehículo", "vehículos"] },
  email: {
    greeting: (name) => `Estimado/a ${name}:`,
    body: (customer, document, issuer) => `Estimado/a ${customer || "cliente"}:\n\nAdjuntamos ${document}.\n\n${issuer}`,
    quote: (number, total, validUntil) =>
      validUntil
        ? `Adjuntamos nuestro presupuesto ${number} por ${total}, válido hasta el ${validUntil}.`
        : `Adjuntamos nuestro presupuesto ${number} por ${total}.`,
  },
  reminder: {
    subject: (amount) => `Recordatorio de pago: ${amount} pendiente`,
    body: (name, amount) =>
      `Estimado/a ${name}:\n\nSegún nuestros registros, tiene un saldo pendiente de ${amount}. Le agradeceríamos que lo abonara a la mayor brevedad.\n\nGracias.`,
  },
  // The appointment confirmation letter (the greeting is email.greeting).
  statement: {
    title: "Extracto de cuenta",
    from: "Desde",
    to: "Hasta",
    date: "Fecha",
    description: "Descripción",
    charged: "Cargo",
    credited: "Abono",
    balance: "Saldo",
    opening: "Saldo inicial",
    due: "Importe pendiente",
    balanceOn: (date: string) => `Saldo a ${date}`,
    inFavour: "A su favor",
    amountInFavour: (amount: string) => `${amount} a su favor`,
    kinds: { sale: "Venta", return: "Devolución", payment: "Pago", refund: "Reembolso" },
    dueOn: (date: string) => `vence ${date}`,
    body: (from: string, to: string, balance: string) =>
      `Adjuntamos su extracto de cuenta del ${from} al ${to}. El saldo a ${to} es de ${balance}.`,
  },
  appointment: {
    title: "Confirmación de la cita",
    confirmed: "Su cita está confirmada.",
    topic: "Motivo de cita",
    date: "Fecha",
    time: "Hora",
    staff: "Miembro del personal",
    location: "Ubicación",
  },
  repair: {
    estimate: "Presupuesto de reparación",
    mileage: "Kilometraje",
    accepted: "Aceptado, fecha y firma",
    body: (code, total) => `Adjuntamos nuestro presupuesto de reparación ${code} por ${total}.`,
  },
  jobCard: {
    title: "Hoja de trabajo",
    opened: "Apertura",
    complaint: "Queja del cliente",
    diagnosis: "Diagnóstico",
    recommendation: "Recomendación",
    technician: "Técnico",
    hoursWorked: "Horas trabajadas",
  },
};

const it: DocumentWording = {
  labels: {
    issueDate: "Data di emissione",
    dueDate: "Data di scadenza",
    issuer: "Emittente",
    customer: "Cliente",
    contactName: "Referente",
    taxId: "Partita IVA / Codice fiscale",
    taxOffice: "Ufficio delle entrate",
    profession: "Attività",
    quantity: "Q.tà",
    unitPrice: "Prezzo unitario",
    discount: "Sconto",
    vatRate: "IVA",
    subtotal: "Subtotale imponibile",
    totalVat: "Totale IVA",
    grandTotal: "Importo dovuto",
    paymentMethod: "Metodo di pagamento",
    currency: "Valuta",
  },
  paymentMethods: { cash: "Contanti", card: "Carta", transfer: "Bonifico", other: "Altro" },
  source: {
    saleId: "N. vendita",
    quoteId: "N. preventivo",
    repairOrderId: "N. ordine di riparazione",
    vehicle: "Veicolo",
    vin: "VIN",
    plate: "Targa",
    listingId: "N. annuncio",
    rentalId: "N. noleggio",
    rentalPeriod: "Periodo di noleggio",
    pickupMileage: "Km al ritiro",
    returnMileage: "Km alla riconsegna",
    creditsDocument: "Storno del documento",
    walkInCustomer: "Cliente occasionale",
    repairWork: "Lavori di riparazione",
    rental: "Noleggio",
  },
  template: {
    serialNumber: "Numero di serie",
    billedBy: "Emesso da",
    billedTo: "Intestato a",
    item: "Articolo",
    qty: "Q.tà",
    price: "Prezzo",
    total: "Totale",
    cancelled: "ANNULLATO",
    beneficiary: "Beneficiario",
    paymentReference: "Riferimento di pagamento",
    totalInWords: "Totale (in lettere)",
    validUntil: "Valido fino al",
  },
  delivery: {
    vehiclePlate: "Targa del veicolo",
    movementPurpose: "Causale del trasporto",
    dispatchDate: "Data di spedizione",
    loadingAddress: "Luogo di carico",
    unloadingAddress: "Luogo di consegna",
    purposes: { sale: "Vendita", return: "Reso", storage: "Deposito", internal_transfer: "Trasferimento interno" },
  },
  amountWords: { and: "e", minorUnits: { default: "centesimi" } },
  units: { pcs: ["pezzo", "pezzi"], box: ["scatola", "scatole"], pack: ["confezione", "confezioni"], set: ["set", "set"], hour: ["ora", "ore"], day: ["giorno", "giorni"], night: ["notte", "notti"], service: ["servizio", "servizi"], session: ["sessione", "sessioni"], guest: ["ospite", "ospiti"], vehicle: ["veicolo", "veicoli"] },
  email: {
    greeting: (name) => `Gentile ${name},`,
    body: (customer, document, issuer) => `Gentile ${customer || "cliente"},\n\nin allegato trova ${document}.\n\n${issuer}`,
    quote: (number, total, validUntil) =>
      validUntil
        ? `In allegato il nostro preventivo ${number} di ${total}, valido fino al ${validUntil}.`
        : `In allegato il nostro preventivo ${number} di ${total}.`,
  },
  reminder: {
    subject: (amount) => `Sollecito di pagamento: ${amount} da saldare`,
    body: (name, amount) =>
      `Gentile ${name},\n\ndai nostri registri risulta un saldo aperto di ${amount}. La preghiamo di provvedere al pagamento quanto prima.\n\nGrazie.`,
  },
  // The appointment confirmation letter (the greeting is email.greeting).
  statement: {
    title: "Estratto conto",
    from: "Dal",
    to: "Al",
    date: "Data",
    description: "Descrizione",
    charged: "Addebito",
    credited: "Accredito",
    balance: "Saldo",
    opening: "Saldo iniziale",
    due: "Importo dovuto",
    balanceOn: (date: string) => `Saldo al ${date}`,
    inFavour: "A Suo favore",
    amountInFavour: (amount: string) => `${amount} a Suo favore`,
    kinds: { sale: "Vendita", return: "Reso", payment: "Pagamento", refund: "Rimborso" },
    dueOn: (date: string) => `scadenza ${date}`,
    body: (from: string, to: string, balance: string) =>
      `In allegato trova il Suo estratto conto dal ${from} al ${to}. Il saldo al ${to} è di ${balance}.`,
  },
  appointment: {
    title: "Conferma dell'appuntamento",
    confirmed: "Il suo appuntamento è confermato.",
    topic: "Prestazione per appuntamento",
    date: "Data",
    time: "Ora",
    staff: "Membro del personale",
    location: "Sede",
  },
  repair: {
    estimate: "Preventivo di riparazione",
    mileage: "Chilometraggio",
    accepted: "Per accettazione, data e firma",
    body: (code, total) => `In allegato il nostro preventivo di riparazione ${code} di ${total}.`,
  },
  jobCard: {
    title: "Scheda di lavoro",
    opened: "Apertura",
    complaint: "Segnalazione cliente",
    diagnosis: "Diagnosi",
    recommendation: "Raccomandazione",
    technician: "Tecnico",
    hoursWorked: "Ore lavorate",
  },
};

const WORDING: Record<Language, DocumentWording> = { el, en, de, fr, es, it };

/** A document's wording in `language`; an unknown one reads as English (documentLanguage). */
export const documentWording = (language: unknown): DocumentWording => WORDING[documentLanguage(language)];

/** The currency's own name for `amount` in `language` ("British pounds", "λίρες Αγγλίας"); a code Intl does not know prints as itself. */
function currencyName(currency: string, language: Language, amount: number): string {
  try {
    const parts = new Intl.NumberFormat(language, { style: "currency", currency, currencyDisplay: "name" }).formatToParts(amount);
    return parts.find((part) => part.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}

/** The amount in words in a document's language, for its total-in-words line: the currency's minor part in its minor unit. */
export function amountInWords(amount: number | undefined, currency: string, language: Language): string {
  const decimals = currencyDecimals(currency);
  const scale = 10 ** decimals;
  const total = Math.round(Math.max(0, amount ?? 0) * scale);
  const whole = Math.floor(total / scale);
  const minor = total % scale;
  const { and, minorUnits } = WORDING[language].amountWords;
  const main = `${numberWords(whole, language)} ${currencyName(currency, language, whole)}`;
  return minor ? `${main} ${and} ${numberWords(minor, language)} ${minorUnits[currency] ?? minorUnits.default}` : main;
}

/** A line's unit as its document prints it: worded in `language` for `quantity`, a symbol or a typed unit as it is. */
export function documentUnit(unit: string | null | undefined, quantity: number, language: Language): string {
  const code = findUnit(unit);
  if (!code) return unit?.trim() ?? "";
  const units: Partial<WordUnits> = WORDING[language].units;
  const words = units[code as keyof WordUnits];
  if (!words) return code;
  return new Intl.PluralRules(language).select(quantity) === "one" ? words[0] : words[1];
}

/** The word for an unnamed line, per the record the line comes from; any other source says "Item". */
const UNNAMED_LINE: Partial<Record<SaleSourceType, (wording: DocumentWording) => string>> = {
  repair_order: (wording) => wording.source.repairWork,
};

/**
 * THE name of a document line, for the window's line lists and the
 * service's documents alike: the first of its own texts (name, then notes)
 * that is not blank, else the word for an unnamed line from the record it
 * comes from (`source`: a sale's sourceType, or the record kind itself).
 */
export function lineName(
  texts: ReadonlyArray<string | null | undefined>,
  wording: DocumentWording,
  source?: SaleSourceType | null,
): string {
  return texts.find((text) => text?.trim()) ?? (source && UNNAMED_LINE[source]?.(wording)) ?? wording.template.item;
}
