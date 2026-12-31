import type { Language } from "../language.ts";

const de = {
  title: "Import",
  sub: "Kontoauszüge und Umsätze der Bank einlesen",
  format: "Format",
  formatValue: "camt.052.001.08 / camt.053, ISO 20022 (V8)",
  description: "Beschreibung",
  descriptionValue: "UltmtCdtr → Cdtr → Verwendungszweck (Priorität)",
  auto: "Automatische Kategorien",
  autoValue: "Händler-Keywords und Mandatserkennung für Abos",
  files: "Dateien",
  bank: "Bank",
  iban: "IBAN",
  openBalance: "Anfangssaldo",
  closeBalance: "Endsaldo",
  none: "–",
  drop: "Bankexport (CAMT-XML V8) ablegen (auch mehrere)",
  dropHint:
    "ISO 20022 CAMT, eine oder mehrere XML-Dateien gleichzeitig. Kreditkarten-Umsätze als CSV (umsatz-….csv). Depot-Kontoumsätze als CSV.",
  choose: "Dateien auswählen",
  reading: "Dateien werden gelesen…",
  unsupported: (name: string) => `${name}: keine XML- oder CSV-Datei`,
  count: (n: number) => (n === 1 ? "1 Transaktion" : `${n} Transaktionen`),
  importAll: "Alle importieren",
  importing: "Wird importiert…",
  directDebit: "Lastschrift",
  categoryFor: (desc: string) => `Kategorie für ${desc}`,
  more: (n: number) => `…und ${n} weitere werden ebenfalls importiert`,
  cancelledTitle: "Von der Bank storniert",
  cancelledHint:
    "Diese gespeicherten Buchungen hat die Bank storniert. Angehakte Buchungen entfernt der Import.",
  done: (added: number, removed: number) =>
    `${added === 1 ? "1 Transaktion" : `${added} Transaktionen`} importiert${
      removed > 0 ? `, ${removed} stornierte entfernt` : ""
    }`,
  noDate: (n: number) =>
    n === 1
      ? "1 Buchung ohne Datum wurde übersprungen. Sie lässt sich keinem Monat zuordnen."
      : `${n} Buchungen ohne Datum wurden übersprungen. Sie lassen sich keinem Monat zuordnen.`,
  pending: (n: number) =>
    n === 1
      ? "1 vorgemerkte Buchung wurde übersprungen. Sie wird importiert, sobald die Bank sie bucht."
      : `${n} vorgemerkte Buchungen wurden übersprungen. Sie werden importiert, sobald die Bank sie bucht.`,
  empty:
    "Die Dateien enthalten keine Buchung zum Importieren. Wähle einen anderen Export der Bank.",
  saveFailed: (reason: string) => `Speichern fehlgeschlagen: ${reason}`,
  monthFailed: (month: string, reason: string) => `Speichern fehlgeschlagen (${month}): ${reason}`,
};

export const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    title: "Import",
    sub: "Read bank statements and transactions of the bank",
    format: "Format",
    formatValue: "camt.052.001.08 / camt.053, ISO 20022 (V8)",
    description: "Description",
    descriptionValue: "UltmtCdtr → Cdtr → remittance text (priority)",
    auto: "Automatic categories",
    autoValue: "Merchant keywords and mandate detection for subscriptions",
    files: "Files",
    bank: "Bank",
    iban: "IBAN",
    openBalance: "Opening balance",
    closeBalance: "Closing balance",
    none: "–",
    drop: "Drop bank exports here (CAMT XML V8, also several)",
    dropHint:
      "ISO 20022 CAMT, one or several XML files at once. Credit card transactions as CSV (umsatz-….csv). Transactions of the depot account as CSV.",
    choose: "Choose files",
    reading: "Reading files…",
    unsupported: (name) => `${name}: not an XML or CSV file`,
    count: (n) => (n === 1 ? "1 transaction" : `${n} transactions`),
    importAll: "Import all",
    importing: "Importing…",
    directDebit: "Direct debit",
    categoryFor: (desc) => `Category for ${desc}`,
    more: (n) => `…and ${n} more are imported too`,
    cancelledTitle: "Cancelled by the bank",
    cancelledHint:
      "The bank cancelled these stored bookings. The import removes the ticked bookings.",
    done: (added, removed) =>
      `${added === 1 ? "1 transaction" : `${added} transactions`} imported${
        removed > 0 ? `, ${removed} cancelled removed` : ""
      }`,
    noDate: (n) =>
      n === 1
        ? "1 booking without a date was skipped. It fits no month."
        : `${n} bookings without a date were skipped. They fit no month.`,
    pending: (n) =>
      n === 1
        ? "1 pending booking was skipped. It is imported when the bank books it."
        : `${n} pending bookings were skipped. They are imported when the bank books them.`,
    empty: "The files hold no booking to import. Choose another export of the bank.",
    saveFailed: (reason) => `Not saved: ${reason}`,
    monthFailed: (month, reason) => `Not saved (${month}): ${reason}`,
  },
};
