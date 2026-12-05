# Microsoft Store listing

What goes into Partner Center for kleaf. `docs/microsoft-store.md` has the package and the
submission steps. The texts per language are assembled from the website's copy, so the Store and
kleaf.app say the same thing; change them there first.

## The same in every language

| Field | Value |
| --- | --- |
| Price | Free |
| Category | Business |
| Privacy policy | `https://kleaf.app/privacy/` (`PRIVACY.md`) |
| Website | `https://kleaf.app` |
| Support | `https://github.com/michailkoutsouris/kleaf/issues` |
| Licence terms | `https://kleaf.app/licence/` (AGPL-3.0-or-later) |
| System requirements | Windows 10 version 1809 or later, or Windows 11. x64 or ARM64. No account, no internet connection. |

**Why the package has `runFullTrust`** (Submission options asks):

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
kleaf needs no account and no internet connection. On first launch choose "Create a business
file", pick any folder and any passphrase, and the app opens on an empty business. The app does
not update itself: the Store delivers its updates.
```

**Screenshots:** the captures in the website repository, `shots-src/` (2880 x 1800 PNG, no window
frame): `dashboard`, `inventory`, `invoicing`, `history`, each in `-dark` and `-light`. Their
interface is English; the other languages' listings reuse them until there are captures per
language.

**Agent access** (the local MCP connector) runs on Windows, so each language's product features
end with it. The Store copy gives an agent the command `kleaf-mcp.exe` (`docs/microsoft-store.md`).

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

kleaf is a preview. Try it with made-up records, and keep backups, before you trust it with real ones.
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
- Agent access: Switch it on, and an AI agent on the same computer can look things up in your business file while you work. Each agent has its own switches for what it may read, change and see.

**Search terms:** ERP, Invoicing, Inventory, Sales, Customers, Quotes, Reports

**Screenshot captions:**

- `dashboard`: The kleaf dashboard, listing what needs attention today above sales and payment tiles.
- `inventory`: The inventory page, a table of stock per location.
- `invoicing`: The invoicing page, a list of issued documents.
- `history`: The history page, a log of changes with a way to reverse each one.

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

Το kleaf είναι δοκιμαστική έκδοση. Δοκίμασέ το με φανταστικές εγγραφές και κράτα αντίγραφα ασφαλείας πριν του εμπιστευτείς πραγματικά δεδομένα.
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
- Πρόσβαση πρακτόρων: Ενεργοποίησέ την και ένας πράκτορας AI στον ίδιο υπολογιστή μπορεί να ψάχνει στο αρχείο της επιχείρησής σου ενώ δουλεύεις. Κάθε πράκτορας έχει τους δικούς του διακόπτες για το τι μπορεί να διαβάζει, να αλλάζει και να βλέπει.

**Search terms:** ERP, Τιμολόγηση, Αποθήκη, Πωλήσεις, Πελάτες, Προσφορές, Αναφορές

**Screenshot captions:**

- `dashboard`: Ο πίνακας ελέγχου του kleaf, με ό,τι θέλει προσοχή σήμερα πάνω από τις κάρτες πωλήσεων και πληρωμών.
- `inventory`: Η σελίδα της αποθήκης, ένας πίνακας με το απόθεμα ανά τοποθεσία.
- `invoicing`: Η σελίδα τιμολόγησης, μια λίστα με τα παραστατικά που εκδόθηκαν.
- `history`: Η σελίδα του ιστορικού, μια καταγραφή αλλαγών με τρόπο αναίρεσης για καθεμία.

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

kleaf ist eine Vorabversion. Probier es mit erfundenen Daten aus und mach Sicherungen, bevor du ihm echte Daten anvertraust.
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
- Agentenzugriff: Schalte ihn ein, und ein KI-Agent auf demselben Computer kann in deiner Geschäftsdatei nachschlagen, während du arbeitest. Jeder Agent hat eigene Schalter dafür, was er lesen, ändern und sehen darf.

**Search terms:** ERP, Rechnungsstellung, Lager, Verkäufe, Kunden, Angebote, Berichte

**Screenshot captions:**

- `dashboard`: Das kleaf-Dashboard. Oben steht, was heute Aufmerksamkeit braucht, darunter Kacheln zu Verkäufen und Zahlungen.
- `inventory`: Die Lagerseite, eine Tabelle mit dem Bestand pro Standort.
- `invoicing`: Die Seite Rechnungsstellung, eine Liste ausgestellter Belege.
- `history`: Die Verlaufsseite, ein Protokoll der Änderungen, die sich jeweils rückgängig machen lassen.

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

kleaf est une préversion. Essaie-le avec des données inventées et fais des sauvegardes avant de lui confier de vraies données.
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
- Accès des agents: Active-le, et un agent IA sur le même ordinateur peut consulter ton fichier d’entreprise pendant que tu travailles. Chaque agent a ses propres interrupteurs pour ce qu’il peut lire, modifier et voir.

**Search terms:** ERP, Facturation, Stocks, Ventes, Clients, Devis, Rapports

**Screenshot captions:**

- `dashboard`: Le tableau de bord de kleaf, avec ce qui demande ton attention aujourd’hui au-dessus des tuiles de ventes et de paiements.
- `inventory`: La page des stocks, un tableau du stock par emplacement.
- `invoicing`: La page de facturation, une liste des documents émis.
- `history`: La page d’historique, un journal des modifications avec un moyen d’annuler chacune.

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

kleaf es una versión preliminar. Pruébalo con registros inventados y haz copias de seguridad antes de confiarle registros reales.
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
- Acceso de agentes: Actívalo y un agente de IA en el mismo ordenador podrá consultar tu archivo de empresa mientras trabajas. Cada agente tiene sus propios interruptores para lo que puede leer, cambiar y ver.

**Search terms:** ERP, Facturación, Inventario, Ventas, Clientes, Presupuestos, Informes

**Screenshot captions:**

- `dashboard`: El panel de control de kleaf, con lo que requiere atención hoy encima de los recuadros de ventas y pagos.
- `inventory`: La página de inventario, una tabla de existencias por ubicación.
- `invoicing`: La página de facturación, una lista de documentos emitidos.
- `history`: La página de historial, un registro de cambios con una forma de revertir cada uno.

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

kleaf è un'anteprima. Provalo con dati inventati e fai dei backup prima di affidargli dati reali.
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
- Accesso degli agenti: Attivalo, e un agente IA sullo stesso computer può consultare il tuo file aziendale mentre lavori. Ogni agente ha i propri interruttori per ciò che può leggere, modificare e vedere.

**Search terms:** ERP, Fatturazione, Magazzino, Vendite, Clienti, Preventivi, Report

**Screenshot captions:**

- `dashboard`: La dashboard di kleaf, con ciò che richiede attenzione oggi sopra i riquadri di vendite e pagamenti.
- `inventory`: La pagina del magazzino, una tabella delle giacenze per sede.
- `invoicing`: La pagina della fatturazione, un elenco dei documenti emessi.
- `history`: La pagina della cronologia, un registro delle modifiche con un modo per annullarle una per una.

