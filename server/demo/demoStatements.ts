/**
 * Invented bank files in the formats that the import reads: CAMT (ADR-0003),
 * the credit-card export (ADR-0020), and the two depot exports (ADR-0021,
 * ADR-0023).
 */

import { centsToDecimalString } from "../../shared/kernel/money.ts";
import { CARD_CSV_HEADER } from "../ledger/cardCsvParser.ts";
import { DEPOT_CSV_HEADER } from "../ledger/depotCsvParser.ts";
import { DEPOT_HOLDINGS_HEADER } from "../ledger/depotHoldingsParser.ts";
import { DEMO_IBAN } from "./demoWorld.ts";

/** One booking of an account. A negative amount is money that leaves it. */
export interface DemoBooking {
  date: string;
  amountCents: number;
  party: string;
  partyIban?: string;
  purpose: string;
  /** The booking text of the bank, such as `FOLGELASTSCHRIFT`. */
  kind: string;
}

const BOM = "\uFEFF";

const xml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** `-123456` → `-1.234,56` */
function germanAmount(cents: number): string {
  const [euros, rest] = centsToDecimalString(Math.abs(cents)).split(".");
  const grouped = euros!.replace(/\B(?=(\d{3})+$)/g, ".");
  return `${cents < 0 ? "-" : ""}${grouped},${rest}`;
}

const germanDate = (key: string) => `${key.slice(8, 10)}.${key.slice(5, 7)}.${key.slice(0, 4)}`;

const shortGermanDate = (key: string) =>
  `${key.slice(8, 10)}.${key.slice(5, 7)}.${key.slice(2, 4)}`;

const sign = (cents: number) => (cents < 0 ? "DBIT" : "CRDT");
const amount = (cents: number) =>
  `<Amt Ccy="EUR">${centsToDecimalString(Math.abs(cents))}</Amt><CdtDbtInd>${sign(cents)}</CdtDbtInd>`;

function camtBalance(code: string, cents: number, date: string): string {
  return `<Bal><Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp>${amount(cents)}<Dt><Dt>${date}</Dt></Dt></Bal>`;
}

function camtParty(role: string, name: string, iban?: string): string {
  const account = iban ? `<${role}Acct><Id><IBAN>${iban}</IBAN></Id></${role}Acct>` : "";
  return `<${role}><Pty><Nm>${xml(name)}</Nm></Pty></${role}>${account}`;
}

function camtEntry(b: DemoBooking): string {
  const other = camtParty(b.amountCents < 0 ? "Cdtr" : "Dbtr", b.party, b.partyIban);
  return `<Ntry>${amount(b.amountCents)}<Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>${b.date}</Dt></BookgDt><ValDt><Dt>${b.date}</Dt></ValDt><NtryDtls><TxDtls><RltdPties>${other}</RltdPties><RmtInf><Ustrd>${xml(b.purpose)}</Ustrd></RmtInf></TxDtls></NtryDtls><AddtlNtryInf>${xml(b.kind)}</AddtlNtryInf></Ntry>`;
}

/** A CAMT.052 statement of the checking account over `bookings`, oldest first. */
export function camtStatement(openingCents: number, bookings: readonly DemoBooking[]): string {
  const closingCents = bookings.reduce((sum, b) => sum + b.amountCents, openingCents);
  const first = bookings[0]!.date;
  const last = bookings.at(-1)!.date;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08"><BkToCstmrAcctRpt><Rpt>',
    `<Id>DEMO-${first}</Id><Acct><Id><IBAN>${DEMO_IBAN}</IBAN></Id><Ccy>EUR</Ccy><Svcr><FinInstnId><Nm>Musterbank</Nm></FinInstnId></Svcr></Acct>`,
    camtBalance("OPBD", openingCents, first),
    camtBalance("CLBD", closingCents, last),
    ...bookings.map(camtEntry),
    "</Rpt></BkToCstmrAcctRpt></Document>",
    "",
  ].join("\n");
}

function cardRow(b: DemoBooking): string {
  const cells: Partial<Record<(typeof CARD_CSV_HEADER)[number], string>> = {
    "Umsatz getätigt von": "5000 00** **** 0042",
    Belegdatum: shortGermanDate(b.date),
    Buchungsdatum: shortGermanDate(b.date),
    Originalbetrag: germanAmount(b.amountCents),
    Originalwährung: "EUR",
    Umrechnungskurs: "1,00",
    Buchungsbetrag: germanAmount(b.amountCents),
    Buchungswährung: "EUR",
    Transaktionsbeschreibung: b.party,
    "Transaktionsbeschreibung Zusatz": b.purpose,
  };
  return CARD_CSV_HEADER.map((h) => `"${(cells[h] ?? "").replace(/"/g, '""')}"`).join(";");
}

/** The export of the credit card, newest row first as the bank writes it. */
export function cardExport(bookings: readonly DemoBooking[]): string {
  const header = CARD_CSV_HEADER.map((h) => `"${h}"`).join(";");
  return [header, ...[...bookings].reverse().map(cardRow), ""].join("\r\n");
}

/** One row of the cash account of the depot. */
export interface DemoDepotRow {
  date: string;
  amountCents: number;
  purpose: string;
}

/** The export „Kontoumsätze“ of the depot, oldest row first. */
export function depotExport(rows: readonly DemoDepotRow[]): string {
  const lines = rows.map((r) =>
    [
      germanDate(r.date),
      germanDate(r.date),
      germanAmount(r.amountCents),
      "",
      "gebucht",
      r.purpose,
      "",
    ].join(";"),
  );
  return [BOM + DEPOT_CSV_HEADER.join(";"), ...lines, ""].join("\r\n");
}

/** One holding of the depot. */
export interface DemoHolding {
  isin: string;
  wkn: string;
  name: string;
  kind: string;
  quantity: number;
  costCents: number;
  priceCents: number;
}

function holdingRow(h: DemoHolding, date: string): string {
  const valueCents = h.quantity * h.priceCents;
  const cells: Record<(typeof DEPOT_HOLDINGS_HEADER)[number], string> = {
    Name: h.name,
    ISIN: h.isin,
    WKN: h.wkn,
    Art: h.kind,
    Anzahl: String(h.quantity),
    Verfügbar: String(h.quantity),
    Kaufkurs: germanAmount(Math.round(h.costCents / h.quantity)),
    Kaufwert: germanAmount(h.costCents),
    Kurs: germanAmount(h.priceCents),
    Kurszeit: "17:35",
    Kursdatum: germanDate(date),
    Wert: germanAmount(valueCents),
    "Erfolg [%]": "",
    "Erfolg [EUR]": germanAmount(valueCents - h.costCents),
    Notiz: "",
  };
  return DEPOT_HOLDINGS_HEADER.map((h) => cells[h]).join(";");
}

/** The export „Bestand“ of the depot with the prices of `date`. */
export function holdingsExport(holdings: readonly DemoHolding[], date: string): string {
  const rows = holdings.map((h) => holdingRow(h, date));
  return [BOM + DEPOT_HOLDINGS_HEADER.join(";"), ...rows, ""].join("\r\n");
}
