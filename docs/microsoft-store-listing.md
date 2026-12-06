# Microsoft Store listing

What goes into Partner Center for kleaf, page by page. `docs/microsoft-store.md` has the package
and the order of the submission. The texts per language are assembled from the website's copy, so
the Store and kleaf.app say the same thing; change them there first. Discreet mode is the
exception: its feature line and caption are written here and are not on the website yet.

Microsoft's limits, for anyone editing: short description under 270 characters, description up to
10,000, at most 20 product features of up to 200 characters each, at most 7 search terms, a
screenshot caption up to 200 characters. The website's line for agent access is longer than 200
characters in five languages, so the Store's is shortened.

## Pricing and availability

| Field | Value |
| --- | --- |
| Markets | All of them (the default) |
| Visibility | Public: "Make this product available and discoverable in the Microsoft Store" (the default) |
| Schedule | As soon as possible (the default) |
| Base price | Free |
| Free trial | None |

## Properties

| Field | Value |
| --- | --- |
| Category | Business |
| Subcategory | Inventory + logistics |
| Personal information | Yes. The app holds the customer and staff records the person types in, on their computer, and sends them nowhere. Answering Yes asks for the privacy policy, which a package with `runFullTrust` is asked for anyway. |
| Privacy policy | `https://kleaf.app/privacy/` (`PRIVACY.md`) |
| Website | `https://kleaf.app` |
| Support contact info | `https://github.com/michailkoutsouris/kleaf/issues` |
| Product declarations | Keep "Customers can install this product to alternate drives or removable storage". Untick "Windows can include this product's data in automatic backups to OneDrive": the folder holds settings only, and nothing of kleaf's should leave the computer unasked. Tick none of the others: no purchases, no accessibility testing against Microsoft's list, no pen input, and kleaf generates nothing with an AI model (an agent the person runs is another program). |
| System requirements | Leave empty. The Store shows the Windows version (10 version 1809 or later) and the architectures (x64, ARM64) from the package. |
| Display mode | None |

## Age ratings

The questionnaire (IARC) first asks for the kind of app: the one for utilities and productivity,
not a game, a social app or a browser. Every question about content gets No: kleaf has no
violence or other rated content, no contact between users, no sharing of a location, no
purchases and no web browser. The questionnaire sends the publisher's name and email address to
IARC. It can be taken again with Edit.

## Packages

`kleaf-<version>-win-x64.appx` and `kleaf-<version>-win-arm64.appx` from the same run of the
Desktop packages workflow, both in one submission. Device family: Windows 10/11 Desktop only.

## Store listings, the same in every language

| Field | Value |
| --- | --- |
| What's new in this version | Empty on the first submission |
| Store logo, 1:1 App tile icon | `desktop/resources/icon.png` at 300 x 300: `magick desktop/resources/icon.png -resize 300x300 -depth 8 store-tile-icon-300.png` |
| Copyright and trademark info | © 2026 The kleaf contributors |
| Additional license terms | kleaf is free software under the GNU Affero General Public License, version 3 or later: https://kleaf.app/licence/ |
| Developed by | Empty |

**Screenshots:** nine per language, 2880 x 1800 PNG with no window frame, taken from the app with
the sample business by `desktop/e2e/store-shots.spec.ts` (the command is at its top). They are
not in the repository. Each language has its own folder, and the captions below are in the order
of the files: `1-dashboard`, `2-sales`, `3-invoicing`, `4-inventory`, `5-vehicles`, `6-reports`,
`7-history`, `8-discreet-mode`, `9-dashboard-dark`. The sample business's own names stay Greek in
every language.

**Agent access** (the local MCP connector) runs on Windows, so each language's product features
end with it. The Store copy gives an agent the command `kleaf-mcp.exe` (`docs/microsoft-store.md`).

## Submission options

**Publishing hold:** "Publish this submission as soon as it passes certification" (the default).

**Why the package has `runFullTrust`** (Restricted capabilities asks):

```text
kleaf is a desktop app built with Electron, a Win32 application in an MSIX package, so it needs
runFullTrust to run at all. It uses that access to read and write the encrypted business file the
person creates in a folder they choose, to write backups to a folder or drive they choose, to
print, and to save PDF and CSV exports through the standard save dialog. It makes no network
connection. An AI agent the person runs on the same computer can work with the business file only
after the person turns that on in Settings; the app then starts a helper program from its own
package that listens on a named pipe which only that person's Windows session can open and which
refuses network clients.
```

**Notes for certification:**

```text
kleaf needs no account, no sign-in and no internet connection, so there are no test credentials.

First launch: click through the three introduction screens, choose a business country with a
currency of its own, for example Greece, and click Continue. On "Create your business file" type any passphrase of 8 or more characters twice, click
"Create business file" and choose where to save the file. On "Your recovery key" tick "I have
stored my recovery key somewhere safe" and click Continue, then click "Not now" on "Choose a
backup folder". The app opens on the dashboard of an empty business.

The app does not update itself: the Store delivers its updates. The package's app execution alias
kleaf-mcp.exe is a helper for an AI agent on the same computer. It does nothing until the person
turns on agent access in Settings > Agents, which is off by default.
```

## English (en-US)

**Product name:** kleaf

**Short description:**

A free, open-source ERP for small businesses. It runs on your computer and keeps your records there.

**Description:**

```text
kleaf is a free, open-source ERP for shops, workshops, rentals and service businesses. It runs on your computer and keeps your records there.

One app for selling, stock, purchasing, scheduling and the paperwork around them.

Selling: Sales, Invoicing, Quotes, Customers, CRM, Register closure.
Stock and purchasing: Products and services, Inventory, Suppliers and orders.
Schedule and people: Calendar, Appointments, Working personnel, Locations.
Vehicles and stays: Vehicles, Accommodation.
Knowing what happened: Dashboard, Reports, History.

Where your records live: In one encrypted file on your computer.
Account: None.
Price: Free.
Without internet: Works in full.
Several people at once: No. One computer at a time.
Certified e-invoicing: No. Documents are marked as not tax documents where the law asks for certified software.

kleaf is in beta. Try it with made-up records, and keep backups, before you trust it with real ones.
```

**Product features:**

- Sales: Record a sale and pick the lot or serial it comes from. The oldest stock is offered first.
- Invoicing: Invoices, receipts, credit notes and delivery notes with your own number series. Save a PDF, print, or open a draft in your mail app.
- Quotes: Quotes and pro-formas as PDFs. An accepted quote can become a repair order.
- Customers: Customer records with their own price lists and what they still owe you.
- CRM: Leads on a board you drag from stage to stage, with the activity on each one.
- Register closure: Count the cash at the end of the day and compare it with what that location sold.
- Products and services: Items, services and bundles. Import a catalog from CSV or Excel and map the columns yourself.
- Inventory: Stock per location, with adjustments and transfers. Lots carry expiry dates, serials carry warranties.
- Suppliers and orders: Purchase orders add stock when you receive them. Expenses sit beside them, including recurring ones you post with a click.
- Calendar: Everything with a date in one place. Export it as an .ics file for the calendar you already use.
- Appointments: Your own schedule of jobs and visits, with the days staff are away.
- Working personnel: Staff and their shifts. Listing someone here gives them no access to the file.
- Locations: Shops, warehouses, garages and offices. Stock, staff and documents each belong to one.
- Vehicles: A fleet register with repair orders, rental agreements, sales listings and a check-in log.
- Accommodation: Bookings you enter by hand, with the tourist tax worked out.
- Dashboard: What needs attention today, such as lots about to expire and follow-ups that are due.
- Reports: Ready-made reports and a builder for your own, with charts and PDF export. Payment reminders go out as a mail draft or a printed letter.
- History: Every change, who or what made it, and a way to reverse it.
- Discreet mode: One click hides every amount on screen, for when a customer can see it. Dialogs with prices stay closed and nothing is exported. Turning it off asks for your passphrase.
- Agent access: Switch it on, and an AI agent on the same computer can look things up in your business file while you work. Each agent has its own switches for what it may read, change and see.

**Search terms:** ERP, Invoicing, Inventory, Sales, Customers, Quotes, Reports

**Screenshot captions:**

- `1-dashboard`: The kleaf dashboard, listing what needs attention today above sales and payment tiles.
- `2-sales`: The sales page, with revenue tiles above a ledger of sales and each sale's customer and payment method.
- `3-invoicing`: The invoicing page, a list of issued documents.
- `4-inventory`: The inventory page, a table of items with their stock, cost and selling price.
- `5-vehicles`: The vehicles page, a fleet register with tabs for repair orders, rentals, sales listings and the check-in log.
- `6-reports`: The report builder, where a data source, a measure and a grouping give totals and a chart.
- `7-history`: The history page, a log of changes with a Reverse button on those that can be undone.
- `8-discreet-mode`: Discreet mode on the dashboard, with every amount hidden until you enter your passphrase.
- `9-dashboard-dark`: The dashboard in the dark theme.

## Greek (el-GR)

**Product name:** kleaf

**Short description:**

Ένα δωρεάν ERP ανοιχτού κώδικα για μικρές επιχειρήσεις. Τρέχει στον υπολογιστή σου και κρατά εκεί τα δεδομένα σου.

**Description:**

```text
Το kleaf είναι ένα δωρεάν ERP ανοιχτού κώδικα για καταστήματα, συνεργεία, ενοικιάσεις και επιχειρήσεις υπηρεσιών. Τρέχει στον υπολογιστή σου και κρατά εκεί τα δεδομένα σου.

Μία εφαρμογή για πωλήσεις, απόθεμα, αγορές, προγραμματισμό και τα χαρτιά γύρω από αυτά.

Πωλήσεις: Πωλήσεις, Τιμολόγηση, Προσφορές, Πελάτες, CRM, Κλείσιμο ταμείου.
Απόθεμα και αγορές: Προϊόντα και υπηρεσίες, Αποθήκη, Προμηθευτές και παραγγελίες.
Πρόγραμμα και άνθρωποι: Ημερολόγιο, Ραντεβού, Εργαζόμενο προσωπικό, Τοποθεσίες.
Οχήματα και διαμονή: Οχήματα, Καταλύματα.
Τι έγινε: Πίνακας ελέγχου, Αναφορές, Ιστορικό.

Πού βρίσκονται τα δεδομένα σου: Σε ένα κρυπτογραφημένο αρχείο στον υπολογιστή σου.
Λογαριασμός: Κανένας.
Τιμή: Δωρεάν.
Χωρίς διαδίκτυο: Λειτουργεί πλήρως.
Πολλοί χρήστες ταυτόχρονα: Όχι. Ένας υπολογιστής τη φορά.
Πιστοποιημένη ηλεκτρονική τιμολόγηση: Όχι. Τα παραστατικά σημειώνονται ως μη φορολογικά όπου ο νόμος ζητά πιστοποιημένο λογισμικό.

Το kleaf είναι σε έκδοση beta. Δοκίμασέ το με φανταστικές εγγραφές και κράτα αντίγραφα ασφαλείας πριν του εμπιστευτείς πραγματικά δεδομένα.
```

**Product features:**

- Πωλήσεις: Καταχώρισε μια πώληση και διάλεξε από ποια παρτίδα ή σειριακό αριθμό προέρχεται. Πρώτα προτείνεται το παλαιότερο απόθεμα.
- Τιμολόγηση: Τιμολόγια, αποδείξεις, πιστωτικά και δελτία αποστολής με τις δικές σου σειρές αρίθμησης. Αποθήκευσε PDF, εκτύπωσε ή άνοιξε πρόχειρο στο πρόγραμμα αλληλογραφίας σου.
- Προσφορές: Προσφορές και προτιμολόγια σε PDF. Μια αποδεκτή προσφορά μπορεί να γίνει εντολή επισκευής.
- Πελάτες: Καρτέλες πελατών με δικούς τους τιμοκαταλόγους και ό,τι σου χρωστούν ακόμα.
- CRM: Ευκαιρίες σε έναν πίνακα όπου τις σέρνεις από στάδιο σε στάδιο, με τις ενέργειες της καθεμιάς.
- Κλείσιμο ταμείου: Μέτρα τα μετρητά στο τέλος της μέρας και σύγκρινέ τα με όσα πούλησε εκείνη η τοποθεσία.
- Προϊόντα και υπηρεσίες: Είδη, υπηρεσίες και πακέτα. Εισήγαγε κατάλογο από CSV ή Excel και αντιστοίχισε μόνος σου τις στήλες.
- Αποθήκη: Απόθεμα ανά τοποθεσία, με διορθώσεις και μεταφορές. Οι παρτίδες έχουν ημερομηνία λήξης, οι σειριακοί αριθμοί εγγύηση.
- Προμηθευτές και παραγγελίες: Οι παραγγελίες αγοράς προσθέτουν απόθεμα όταν τις παραλαμβάνεις. Δίπλα τους είναι τα έξοδα, μαζί και τα επαναλαμβανόμενα που καταχωρίζεις με ένα κλικ.
- Ημερολόγιο: Ό,τι έχει ημερομηνία, σε ένα σημείο. Εξήγαγέ το ως αρχείο .ics για το ημερολόγιο που ήδη χρησιμοποιείς.
- Ραντεβού: Το δικό σου πρόγραμμα με εργασίες και επισκέψεις, μαζί με τις μέρες που λείπει το προσωπικό.
- Εργαζόμενο προσωπικό: Το προσωπικό και οι βάρδιές του. Η καταχώριση εδώ δεν δίνει σε κανέναν πρόσβαση στο αρχείο.
- Τοποθεσίες: Καταστήματα, αποθήκες, συνεργεία και γραφεία. Το απόθεμα, το προσωπικό και τα παραστατικά ανήκουν το καθένα σε μία.
- Οχήματα: Μητρώο στόλου με εντολές επισκευής, συμβόλαια ενοικίασης, αγγελίες πώλησης και βιβλίο αφίξεων.
- Καταλύματα: Κρατήσεις που καταχωρίζεις με το χέρι, με τον τουριστικό φόρο υπολογισμένο.
- Πίνακας ελέγχου: Ό,τι θέλει προσοχή σήμερα, όπως παρτίδες που λήγουν και επικοινωνίες που εκκρεμούν.
- Αναφορές: Έτοιμες αναφορές και εργαλείο για τις δικές σου, με γραφήματα και εξαγωγή σε PDF. Οι υπενθυμίσεις πληρωμής φεύγουν ως πρόχειρο email ή εκτυπωμένη επιστολή.
- Ιστορικό: Κάθε αλλαγή, ποιος ή τι την έκανε, και τρόπος να την αναιρέσεις.
- Διακριτική λειτουργία: Με ένα κλικ κρύβεται κάθε ποσό στην οθόνη, για όταν τη βλέπει ένας πελάτης. Οι διάλογοι με τιμές μένουν κλειστοί και τίποτα δεν εξάγεται. Κλείνει μόνο με τη φράση πρόσβασης.
- Πρόσβαση πρακτόρων: Ενεργοποίησέ την και ένας πράκτορας AI στον ίδιο υπολογιστή ψάχνει στο αρχείο σου ενώ δουλεύεις. Κάθε πράκτορας έχει δικούς του διακόπτες για ό,τι διαβάζει, αλλάζει και βλέπει.

**Search terms:** ERP, Τιμολόγηση, Αποθήκη, Πωλήσεις, Πελάτες, Προσφορές, Αναφορές

**Screenshot captions:**

- `1-dashboard`: Ο πίνακας ελέγχου του kleaf, με ό,τι θέλει προσοχή σήμερα πάνω από τις κάρτες πωλήσεων και πληρωμών.
- `2-sales`: Η σελίδα πωλήσεων, με κάρτες εσόδων πάνω από το βιβλίο πωλήσεων και τον πελάτη και τον τρόπο πληρωμής κάθε πώλησης.
- `3-invoicing`: Η σελίδα τιμολόγησης, μια λίστα με τα παραστατικά που εκδόθηκαν.
- `4-inventory`: Η σελίδα της αποθήκης, ένας πίνακας με τα είδη, το απόθεμα, το κόστος και την τιμή πώλησής τους.
- `5-vehicles`: Η σελίδα οχημάτων, ένα μητρώο στόλου με καρτέλες για εντολές επισκευής, ενοικιάσεις, αγγελίες πώλησης και βιβλίο αφίξεων.
- `6-reports`: Το εργαλείο αναφορών, όπου μια πηγή δεδομένων, μια μέτρηση και μια ομαδοποίηση δίνουν σύνολα και γράφημα.
- `7-history`: Η σελίδα του ιστορικού, μια καταγραφή αλλαγών με κουμπί αναίρεσης σε όσες αναιρούνται.
- `8-discreet-mode`: Η διακριτική λειτουργία στον πίνακα ελέγχου, με κάθε ποσό κρυμμένο μέχρι να δώσεις τη φράση πρόσβασης.
- `9-dashboard-dark`: Ο πίνακας ελέγχου στο σκούρο θέμα.

## German (de-DE)

**Product name:** kleaf

**Short description:**

Ein kostenloses Open-Source-ERP für kleine Unternehmen. Es läuft auf deinem Computer und speichert deine Daten dort.

**Description:**

```text
kleaf ist ein kostenloses Open-Source-ERP für Läden, Werkstätten, Vermietungen und Dienstleister. Es läuft auf deinem Computer und speichert deine Daten dort.

Eine App für Verkauf, Lager, Einkauf, Planung und den Papierkram drumherum.

Verkauf: Verkäufe, Rechnungsstellung, Angebote, Kunden, CRM, Kassenabschluss.
Lager und Einkauf: Produkte und Dienstleistungen, Lager, Lieferanten und Bestellungen.
Planung und Personal: Kalender, Termine, Beschäftigtes Personal, Standorte.
Fahrzeuge und Unterkünfte: Fahrzeuge, Unterkünfte.
Wissen, was passiert ist: Dashboard, Berichte, Verlauf.

Wo deine Daten liegen: In einer verschlüsselten Datei auf deinem Computer.
Konto: Keins.
Preis: Kostenlos.
Ohne Internet: Funktioniert vollständig.
Mehrere Personen gleichzeitig: Nein. Ein Computer zur Zeit.
Zertifizierte E-Rechnung: Nein. Wo das Gesetz zertifizierte Software verlangt, sind Belege als „kein Steuerbeleg“ gekennzeichnet.

kleaf ist eine Beta-Version. Probier es mit erfundenen Daten aus und mach Sicherungen, bevor du ihm echte Daten anvertraust.
```

**Product features:**

- Verkäufe: Erfasse einen Verkauf und wähle die Charge oder Seriennummer, aus der er stammt. Der älteste Bestand wird zuerst angeboten.
- Rechnungsstellung: Rechnungen, Quittungen, Gutschriften und Lieferscheine mit eigenen Nummernkreisen. Speichere ein PDF, drucke oder öffne einen Entwurf in deinem Mailprogramm.
- Angebote: Angebote und Proformarechnungen als PDF. Aus einem angenommenen Angebot kann ein Reparaturauftrag werden.
- Kunden: Kundendaten mit eigenen Preislisten und dem, was sie dir noch schulden.
- CRM: Leads auf einem Board, die du von Phase zu Phase ziehst, mit den Aktivitäten zu jedem einzelnen.
- Kassenabschluss: Zähl am Ende des Tages das Bargeld und vergleiche es mit dem, was dieser Standort verkauft hat.
- Produkte und Dienstleistungen: Artikel, Dienstleistungen und Pakete. Importiere einen Katalog aus CSV oder Excel und ordne die Spalten selbst zu.
- Lager: Bestand pro Standort, mit Korrekturen und Umlagerungen. Chargen haben ein Ablaufdatum, Seriennummern eine Garantie.
- Lieferanten und Bestellungen: Bestellungen erhöhen den Bestand beim Wareneingang. Daneben stehen die Ausgaben, auch wiederkehrende, die du mit einem Klick buchst.
- Kalender: Alles mit einem Datum an einem Ort. Exportiere es als .ics-Datei für den Kalender, den du schon nutzt.
- Termine: Dein eigener Plan für Aufträge und Besuche, mit den Tagen, an denen Mitarbeitende fehlen.
- Beschäftigtes Personal: Mitarbeitende und ihre Schichten. Wer hier steht, bekommt dadurch keinen Zugriff auf die Datei.
- Standorte: Läden, Lager, Werkstätten und Büros. Bestand, Personal und Belege gehören jeweils zu einem davon.
- Fahrzeuge: Ein Fuhrparkregister mit Reparaturaufträgen, Mietverträgen, Verkaufsanzeigen und einem Ankunftsprotokoll.
- Unterkünfte: Buchungen, die du von Hand einträgst, mit fertig berechneter Kurtaxe.
- Dashboard: Was heute Aufmerksamkeit braucht, etwa bald ablaufende Chargen und fällige Nachfassaktionen.
- Berichte: Fertige Berichte und ein Baukasten für eigene, mit Diagrammen und PDF-Export. Zahlungserinnerungen gehen als Mailentwurf oder gedruckter Brief raus.
- Verlauf: Jede Änderung, wer oder was sie gemacht hat, und ein Weg, sie rückgängig zu machen.
- Diskreter Modus: Ein Klick verbirgt jeden Betrag auf dem Bildschirm, etwa wenn ein Kunde mitschaut. Dialoge mit Preisen bleiben zu, exportiert wird nichts. Ausschalten geht nur mit der Passphrase.
- Agentenzugriff: Schalte ihn ein, und ein KI-Agent auf demselben Computer kann in deiner Geschäftsdatei nachschlagen, während du arbeitest. Pro Agent legst du fest, was er lesen, ändern und sehen darf.

**Search terms:** ERP, Rechnungsstellung, Lager, Verkäufe, Kunden, Angebote, Berichte

**Screenshot captions:**

- `1-dashboard`: Das kleaf-Dashboard. Oben steht, was heute Aufmerksamkeit braucht, darunter Kacheln zu Verkäufen und Zahlungen.
- `2-sales`: Die Verkaufsseite, mit Umsatzkacheln über dem Verkaufsjournal und zu jedem Verkauf Kunde und Zahlungsart.
- `3-invoicing`: Die Seite Rechnungsstellung, eine Liste ausgestellter Belege.
- `4-inventory`: Die Lagerseite, eine Tabelle der Artikel mit Bestand, Einkaufs- und Verkaufspreis.
- `5-vehicles`: Die Fahrzeugseite, ein Fuhrparkregister mit Reitern für Reparaturaufträge, Vermietungen, Verkaufsanzeigen und das Ankunftsprotokoll.
- `6-reports`: Der Berichtsbaukasten, in dem Datenquelle, Kennzahl und Gruppierung Summen und ein Diagramm ergeben.
- `7-history`: Die Verlaufsseite, ein Protokoll der Änderungen, mit einer Schaltfläche zum Rückgängigmachen, wo das geht.
- `8-discreet-mode`: Der diskrete Modus auf dem Dashboard, in dem jeder Betrag verborgen bleibt, bis du deine Passphrase eingibst.
- `9-dashboard-dark`: Das Dashboard im dunklen Design.

## French (fr-FR)

**Product name:** kleaf

**Short description:**

Un ERP gratuit et open source pour les petites entreprises. Il fonctionne sur ton ordinateur et y garde tes données.

**Description:**

```text
kleaf est un ERP gratuit et open source pour les commerces, ateliers, loueurs et entreprises de services. Il fonctionne sur ton ordinateur et y garde tes données.

Une application pour la vente, les stocks, les achats, le planning et la paperasse qui va avec.

Vente: Ventes, Facturation, Devis, Clients, CRM, Clôture de caisse.
Stocks et achats: Produits et services, Stocks, Fournisseurs et commandes.
Planning et équipe: Calendrier, Rendez-vous, Personnel en activité, Emplacements.
Véhicules et séjours: Véhicules, Hébergement.
Savoir ce qui s’est passé: Tableau de bord, Rapports, Historique.

Où vivent tes données: Dans un seul fichier chiffré sur ton ordinateur.
Compte: Aucun.
Prix: Gratuit.
Sans internet: Fonctionne entièrement.
Plusieurs personnes à la fois: Non. Un ordinateur à la fois.
Facturation électronique certifiée: Non. Les documents portent la mention « pas un document fiscal » là où la loi exige un logiciel certifié.

kleaf est en version bêta. Essaie-le avec des données inventées et fais des sauvegardes avant de lui confier de vraies données.
```

**Product features:**

- Ventes: Enregistre une vente et choisis le lot ou le numéro de série d’origine. Le stock le plus ancien est proposé en premier.
- Facturation: Factures, reçus, avoirs et bons de livraison avec tes propres séries de numéros. Enregistre un PDF, imprime ou ouvre un brouillon dans ta messagerie.
- Devis: Devis et factures pro forma en PDF. Un devis accepté peut devenir un ordre de réparation.
- Clients: Des fiches clients avec leurs propres listes de prix et ce qu’ils te doivent encore.
- CRM: Des prospects sur un tableau que tu fais glisser d’étape en étape, avec l’activité de chacun.
- Clôture de caisse: Compte la caisse en fin de journée et compare-la avec ce que cet emplacement a vendu.
- Produits et services: Articles, services et lots groupés. Importe un catalogue depuis un CSV ou Excel et associe toi-même les colonnes.
- Stocks: Le stock par emplacement, avec ajustements et transferts. Les lots ont une date de péremption, les numéros de série une garantie.
- Fournisseurs et commandes: Les bons de commande ajoutent du stock à la réception. Les dépenses sont à côté, y compris les récurrentes, que tu passes en un clic.
- Calendrier: Tout ce qui a une date, au même endroit. Exporte-le en fichier .ics vers le calendrier que tu utilises déjà.
- Rendez-vous: Ton propre planning de travaux et de visites, avec les jours d’absence du personnel.
- Personnel en activité: Le personnel et ses horaires. Inscrire quelqu’un ici ne lui donne aucun accès au fichier.
- Emplacements: Boutiques, entrepôts, garages et bureaux. Stock, personnel et documents appartiennent chacun à un emplacement.
- Véhicules: Un registre de flotte avec ordres de réparation, contrats de location, annonces de vente et journal d’entrées.
- Hébergement: Des réservations saisies à la main, avec la taxe de séjour calculée.
- Tableau de bord: Ce qui demande ton attention aujourd’hui, comme les lots bientôt périmés et les relances à faire.
- Rapports: Des rapports prêts à l’emploi et un outil pour créer les tiens, avec graphiques et export PDF. Les relances de paiement partent en brouillon d’e-mail ou en lettre imprimée.
- Historique: Chaque modification, qui ou quoi l’a faite, et un moyen de l’annuler.
- Mode discret: Un clic masque tous les montants à l’écran, quand un client peut le voir. Les fenêtres avec des prix restent fermées et rien n’est exporté. Pour le désactiver, il faut la phrase secrète.
- Accès des agents: Active-le, et un agent IA sur le même ordinateur peut consulter ton fichier d’entreprise pendant que tu travailles. Tu règles pour chaque agent ce qu’il peut lire, modifier et voir.

**Search terms:** ERP, Facturation, Stocks, Ventes, Clients, Devis, Rapports

**Screenshot captions:**

- `1-dashboard`: Le tableau de bord de kleaf, avec ce qui demande ton attention aujourd’hui au-dessus des tuiles de ventes et de paiements.
- `2-sales`: La page des ventes, avec des tuiles de chiffre d’affaires au-dessus du journal des ventes et, pour chacune, le client et le mode de paiement.
- `3-invoicing`: La page de facturation, une liste des documents émis.
- `4-inventory`: La page des stocks, un tableau des articles avec leur stock, leur coût et leur prix de vente.
- `5-vehicles`: La page des véhicules, un registre de flotte avec des onglets pour les ordres de réparation, les locations, les annonces de vente et le journal d’entrées.
- `6-reports`: L’outil de rapports, où une source de données, une mesure et un regroupement donnent des totaux et un graphique.
- `7-history`: La page d’historique, un journal des modifications avec un bouton pour annuler celles qui peuvent l’être.
- `8-discreet-mode`: Le mode discret sur le tableau de bord, avec chaque montant masqué jusqu’à ce que tu saisisses ta phrase secrète.
- `9-dashboard-dark`: Le tableau de bord en thème sombre.

## Spanish (es-ES)

**Product name:** kleaf

**Short description:**

Un ERP gratuito y de código abierto para pequeñas empresas. Funciona en tu ordenador y guarda allí tus registros.

**Description:**

```text
kleaf es un ERP gratuito y de código abierto para tiendas, talleres, alquileres y empresas de servicios. Funciona en tu ordenador y guarda allí tus registros.

Una aplicación para vender, el inventario, las compras, la agenda y el papeleo que los rodea.

Vender: Ventas, Facturación, Presupuestos, Clientes, CRM, Cierre de caja.
Inventario y compras: Productos y servicios, Inventario, Proveedores y pedidos.
Agenda y personal: Calendario, Citas, Personal en activo, Ubicaciones.
Vehículos y estancias: Vehículos, Alojamiento.
Saber qué ha pasado: Panel de control, Informes, Historial.

Dónde están tus registros: En un solo archivo cifrado en tu ordenador.
Cuenta: Ninguna.
Precio: Gratis.
Sin internet: Funciona por completo.
Varias personas a la vez: No. Un ordenador cada vez.
Facturación electrónica certificada: No. Los documentos se marcan como no fiscales donde la ley exige software certificado.

kleaf es una versión beta. Pruébalo con registros inventados y haz copias de seguridad antes de confiarle registros reales.
```

**Product features:**

- Ventas: Registra una venta y elige el lote o número de serie del que sale. Se ofrecen primero las existencias más antiguas.
- Facturación: Facturas, recibos, notas de crédito y albaranes con tus propias series de numeración. Guarda un PDF, imprime o abre un borrador en tu programa de correo.
- Presupuestos: Presupuestos y facturas proforma en PDF. Un presupuesto aceptado puede convertirse en una orden de reparación.
- Clientes: Fichas de clientes con sus propias listas de precios y lo que aún te deben.
- CRM: Oportunidades en un tablero que arrastras de etapa en etapa, con la actividad de cada una.
- Cierre de caja: Cuenta el efectivo al final del día y compáralo con lo que vendió esa ubicación.
- Productos y servicios: Artículos, servicios y paquetes. Importa un catálogo desde CSV o Excel y asigna tú mismo las columnas.
- Inventario: Existencias por ubicación, con ajustes y traspasos. Los lotes llevan fecha de caducidad y los números de serie, garantía.
- Proveedores y pedidos: Los pedidos de compra suman existencias al recibirlos. Los gastos están al lado, incluidos los recurrentes, que registras con un clic.
- Calendario: Todo lo que tiene fecha, en un solo lugar. Expórtalo como archivo .ics para el calendario que ya usas.
- Citas: Tu propia agenda de trabajos y visitas, con los días de ausencia del personal.
- Personal en activo: El personal y sus turnos. Incluir a alguien aquí no le da acceso al archivo.
- Ubicaciones: Tiendas, almacenes, talleres y oficinas. Las existencias, el personal y los documentos pertenecen cada uno a una.
- Vehículos: Un registro de flota con órdenes de reparación, contratos de alquiler, anuncios de venta y un registro de entradas.
- Alojamiento: Reservas que introduces a mano, con la tasa turística calculada.
- Panel de control: Lo que requiere atención hoy, como lotes a punto de caducar y seguimientos pendientes.
- Informes: Informes listos para usar y un generador para crear los tuyos, con gráficos y exportación a PDF. Los recordatorios de pago salen como borrador de correo o carta impresa.
- Historial: Cada cambio, quién o qué lo hizo, y una forma de revertirlo.
- Modo discreto: Un clic oculta todos los importes en pantalla, cuando un cliente puede verla. Los diálogos con precios no se abren y no se exporta nada. Solo se desactiva con la frase de contraseña.
- Acceso de agentes: Actívalo y un agente de IA en el mismo ordenador podrá consultar tu archivo de empresa mientras trabajas. Cada agente tiene sus interruptores para lo que puede leer, cambiar y ver.

**Search terms:** ERP, Facturación, Inventario, Ventas, Clientes, Presupuestos, Informes

**Screenshot captions:**

- `1-dashboard`: El panel de control de kleaf, con lo que requiere atención hoy encima de los recuadros de ventas y pagos.
- `2-sales`: La página de ventas, con recuadros de ingresos encima del libro de ventas y el cliente y la forma de pago de cada una.
- `3-invoicing`: La página de facturación, una lista de documentos emitidos.
- `4-inventory`: La página de inventario, una tabla de artículos con sus existencias, su coste y su precio de venta.
- `5-vehicles`: La página de vehículos, un registro de flota con pestañas para órdenes de reparación, alquileres, anuncios de venta y el registro de entradas.
- `6-reports`: El generador de informes, donde un origen de datos, una medida y una agrupación dan totales y un gráfico.
- `7-history`: La página de historial, un registro de cambios con un botón para revertir los que se pueden revertir.
- `8-discreet-mode`: El modo discreto en el panel de control, con todos los importes ocultos hasta que escribes tu frase de contraseña.
- `9-dashboard-dark`: El panel de control con el tema oscuro.

## Italian (it-IT)

**Product name:** kleaf

**Short description:**

Un ERP gratuito e open source per le piccole imprese. Funziona sul tuo computer e conserva lì i tuoi dati.

**Description:**

```text
kleaf è un ERP gratuito e open source per negozi, officine, noleggi e aziende di servizi. Funziona sul tuo computer e conserva lì i tuoi dati.

Un'unica app per vendite, magazzino, acquisti, agenda e le scartoffie che li accompagnano.

Vendere: Vendite, Fatturazione, Preventivi, Clienti, CRM, Chiusura di cassa.
Magazzino e acquisti: Prodotti e servizi, Magazzino, Fornitori e ordini.
Agenda e persone: Calendario, Appuntamenti, Personale in servizio, Sedi.
Veicoli e soggiorni: Veicoli, Alloggi.
Sapere cosa è successo: Dashboard, Report, Cronologia.

Dove stanno i tuoi dati: In un unico file crittografato sul tuo computer.
Account: Nessuno.
Prezzo: Gratis.
Senza internet: Funziona del tutto.
Più persone insieme: No. Un computer alla volta.
Fatturazione elettronica certificata: No. I documenti sono indicati come non fiscali dove la legge chiede software certificato.

kleaf è in versione beta. Provalo con dati inventati e fai dei backup prima di affidargli dati reali.
```

**Product features:**

- Vendite: Registra una vendita e scegli il lotto o il numero di serie da cui proviene. Viene proposta prima la merce più vecchia.
- Fatturazione: Fatture, ricevute, note di credito e documenti di trasporto con le tue serie di numerazione. Salva un PDF, stampa o apri una bozza nel tuo programma di posta.
- Preventivi: Preventivi e fatture proforma in PDF. Un preventivo accettato può diventare un ordine di riparazione.
- Clienti: Schede clienti con i loro listini e quanto ti devono ancora.
- CRM: Contatti su una bacheca da trascinare di fase in fase, con l'attività di ciascuno.
- Chiusura di cassa: Conta il contante a fine giornata e confrontalo con quanto ha venduto quella sede.
- Prodotti e servizi: Articoli, servizi e kit. Importa un catalogo da CSV o Excel e abbina le colonne come preferisci.
- Magazzino: Giacenze per sede, con rettifiche e trasferimenti. I lotti hanno una scadenza, i numeri di serie una garanzia.
- Fornitori e ordini: Gli ordini d'acquisto aggiungono merce quando la ricevi. Accanto ci sono le spese, comprese quelle ricorrenti da registrare con un clic.
- Calendario: Tutto ciò che ha una data, in un solo posto. Esportalo come file .ics per il calendario che usi già.
- Appuntamenti: La tua agenda di lavori e visite, con i giorni di assenza del personale.
- Personale in servizio: Il personale e i suoi turni. Inserire qualcuno qui non gli dà accesso al file.
- Sedi: Negozi, magazzini, officine e uffici. Merce, personale e documenti appartengono ciascuno a una sede.
- Veicoli: Un registro della flotta con ordini di riparazione, contratti di noleggio, annunci di vendita e un registro delle consegne.
- Alloggi: Prenotazioni inserite a mano, con la tassa di soggiorno già calcolata.
- Dashboard: Ciò che richiede attenzione oggi, come lotti in scadenza e solleciti da fare.
- Report: Report pronti e uno strumento per crearne di tuoi, con grafici ed esportazione in PDF. I solleciti di pagamento escono come bozza di email o lettera stampata.
- Cronologia: Ogni modifica, chi o cosa l'ha fatta, e un modo per annullarla.
- Modalità discreta: Un clic nasconde ogni importo sullo schermo, per quando un cliente può vederlo. Le finestre con prezzi restano chiuse e non si esporta nulla. Per disattivarla serve la passphrase.
- Accesso degli agenti: Attivalo, e un agente IA sullo stesso computer può consultare il tuo file aziendale mentre lavori. Ogni agente ha i suoi interruttori per cosa può leggere, modificare e vedere.

**Search terms:** ERP, Fatturazione, Magazzino, Vendite, Clienti, Preventivi, Report

**Screenshot captions:**

- `1-dashboard`: La dashboard di kleaf, con ciò che richiede attenzione oggi sopra i riquadri di vendite e pagamenti.
- `2-sales`: La pagina delle vendite, con i riquadri dei ricavi sopra il registro delle vendite e, per ciascuna, cliente e metodo di pagamento.
- `3-invoicing`: La pagina della fatturazione, un elenco dei documenti emessi.
- `4-inventory`: La pagina del magazzino, una tabella degli articoli con giacenza, costo e prezzo di vendita.
- `5-vehicles`: La pagina dei veicoli, un registro della flotta con schede per ordini di riparazione, noleggi, annunci di vendita e registro delle consegne.
- `6-reports`: Lo strumento dei report, dove un'origine dati, una misura e un raggruppamento danno totali e un grafico.
- `7-history`: La pagina della cronologia, un registro delle modifiche con un pulsante per annullare quelle che lo consentono.
- `8-discreet-mode`: La modalità discreta nella dashboard, con ogni importo nascosto finché non inserisci la passphrase.
- `9-dashboard-dark`: La dashboard con il tema scuro.
