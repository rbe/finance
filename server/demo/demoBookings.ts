/**
 * The invented bookings of Alex over the last twelve months: checking
 * account, credit card, and depot. The amounts vary by a fixed rule, so the
 * same day always gives the same bookings.
 */

import { addDaysToKey, addMonthsToKey } from "../../shared/kernel/dateKey.ts";
import { DEMO_IBAN, DEMO_INVOICE, DEMO_OWN_INVOICES } from "./demoWorld.ts";
import type { DemoBooking, DemoDepotRow, DemoHolding } from "./demoStatements.ts";

const MONTHS = 12;
const RENT_CENTS = 98_000;
const DEPOT_DEPOSIT_CENTS = 25_000;
/** The last days of the bank files are not imported yet. */
const OPEN_DAYS = 7;
/** The files to import also hold these days before, which OrgMe already has. */
const OVERLAP_DAYS = 7;

/** A booking of each month on `day`. `cents` gets the number of the month. */
interface MonthlyBooking extends Omit<DemoBooking, "date" | "amountCents"> {
  day: number;
  cents: (month: number) => number;
}

const ACCOUNT_BOOKINGS: MonthlyBooking[] = [
  {
    day: 1,
    party: "Hausverwaltung Lindenhof",
    partyIban: "DE00500000000000000201",
    purpose: "Miete Wohnung 12",
    kind: "DAUERAUFTRAG",
    cents: () => -RENT_CENTS,
  },
  {
    day: 3,
    party: "Alex Muster",
    partyIban: "DE00500000000000000301",
    purpose: "Depot-Übertrag",
    kind: "DAUERAUFTRAG",
    cents: () => -DEPOT_DEPOSIT_CENTS,
  },
  {
    day: 5,
    party: "Stadtwerke Musterstadt",
    partyIban: "DE00500000000000000202",
    purpose: "Abschlag Strom",
    kind: "FOLGELASTSCHRIFT",
    cents: () => -7_400,
  },
  {
    day: 8,
    party: "Musterflix",
    purpose: "Monatsabo",
    kind: "FOLGELASTSCHRIFT",
    cents: (month) => (month < 6 ? -1_299 : -1_499),
  },
  {
    day: 11,
    party: "Apotheke am Markt",
    purpose: "Kartenzahlung",
    kind: "GIRO KARTENZAHLUNG",
    cents: (month) => -(850 + month * 73),
  },
  {
    day: 27,
    party: "Beispiel Software GmbH",
    partyIban: "DE00500000000000000203",
    purpose: "Gehalt",
    kind: "GEHALT",
    cents: () => 345_000,
  },
];

const CARD_BOOKINGS: MonthlyBooking[] = [
  {
    day: 9,
    party: "Bahn Beispiel",
    purpose: "Tickets Deutsche Bahn",
    kind: "",
    cents: (month) => -(2_990 + month * 210),
  },
  {
    day: 17,
    party: "Restaurant Zur Linde",
    purpose: "",
    kind: "",
    cents: (month) => -(4_200 + (month % 4) * 615),
  },
  {
    day: 22,
    party: "Kino Capitol",
    purpose: "",
    kind: "",
    cents: () => -2_300,
  },
];

const GROCERIES = ["Supermarkt Edelgrün", "Bäcker Korn", "Supermarkt Nord"];
const GROCERY_INTERVAL_DAYS = 4;

const firstMonthDay = (today: string) => addMonthsToKey(`${today.slice(0, 7)}-01`, 1 - MONTHS);

function monthly(from: string, rows: readonly MonthlyBooking[]): DemoBooking[] {
  return Array.from({ length: MONTHS }, (_, month) =>
    rows.map(({ day, cents, ...booking }) => ({
      ...booking,
      date: addDaysToKey(addMonthsToKey(from, month), day - 1),
      amountCents: cents(month),
    })),
  ).flat();
}

function groceries(from: string, today: string): DemoBooking[] {
  const rows: DemoBooking[] = [];
  for (
    let date = addDaysToKey(from, 1), n = 0;
    date <= today;
    date = addDaysToKey(date, GROCERY_INTERVAL_DAYS), n++
  ) {
    rows.push({
      date,
      amountCents: -(1_850 + ((n * 937) % 5_200)),
      party: GROCERIES[n % GROCERIES.length]!,
      purpose: "Lebensmittel",
      kind: "GIRO KARTENZAHLUNG",
    });
  }
  return rows;
}

/** The bill of each card month on the 25th, over all purchases of the month. */
function cardBills(purchases: readonly DemoBooking[]): DemoBooking[] {
  const byMonth = new Map<string, number>();
  for (const { date, amountCents } of purchases) {
    const month = date.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + amountCents);
  }
  return [...byMonth].map(([month, amountCents]) => ({
    date: `${month}-25`,
    amountCents,
    party: "Musterbank Kreditkarte",
    purpose: "Karte 0042",
    kind: "EIGENE KREDITKARTENABRECHNUNG",
  }));
}

/** The same bills as the card shows them: money that comes in. */
function billsPaid(bills: readonly DemoBooking[]): DemoBooking[] {
  return bills.map((b) => ({
    ...b,
    amountCents: -b.amountCents,
    party: "Lastschrift",
    purpose: "",
  }));
}

function invoiceDeposit(today: string): DemoBooking {
  return {
    date: addDaysToKey(today, -20),
    amountCents: -DEMO_INVOICE.depositCents,
    party: DEMO_INVOICE.payee,
    partyIban: DEMO_INVOICE.iban,
    purpose: `Anzahlung Rechnung ${DEMO_INVOICE.number}`,
    kind: "ÜBERWEISUNG",
  };
}

function paidByCustomer(today: string): DemoBooking {
  return {
    date: addDaysToKey(today, -50),
    amountCents: DEMO_OWN_INVOICES.paid.totalCents,
    party: DEMO_INVOICE.payee,
    partyIban: DEMO_INVOICE.iban,
    purpose: `Rechnung ${DEMO_OWN_INVOICES.paid.number}`,
    kind: "GUTSCHRIFT",
  };
}

const oldestFirst = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);

const upTo = <Row extends { date: string }>(rows: Row[], today: string) =>
  rows.filter((r) => r.date <= today).sort(oldestFirst);

export function accountBookings(today: string): DemoBooking[] {
  const from = firstMonthDay(today);
  return upTo(
    [
      ...monthly(from, ACCOUNT_BOOKINGS),
      ...groceries(from, today),
      ...cardBills(monthly(from, CARD_BOOKINGS)),
      invoiceDeposit(today),
      paidByCustomer(today),
    ],
    today,
  );
}

export function cardBookings(today: string): DemoBooking[] {
  const purchases = monthly(firstMonthDay(today), CARD_BOOKINGS);
  return upTo([...purchases, ...billsPaid(cardBills(purchases))], today);
}

/** One order of a savings plan: a whole number of shares at a rising price. */
interface PlannedShare {
  isin: string;
  wkn: string;
  name: string;
  kind: string;
  quantity: number;
  priceCents: (month: number) => number;
}

const SHARES: PlannedShare[] = [
  {
    isin: "DE000DEMO011",
    wkn: "DEMO01",
    name: "DEMO WELT ETF",
    kind: "Fonds",
    quantity: 2,
    priceCents: (month) => 8_000 + month * 150,
  },
  {
    isin: "DE000DEMO029",
    wkn: "DEMO02",
    name: "MUSTER WERKE AG",
    kind: "Aktie",
    quantity: 1,
    priceCents: (month) => 6_200 - month * 90,
  },
];

function order(share: PlannedShare, month: number, date: string): DemoDepotRow {
  const number = 100_000_000 + SHARES.indexOf(share) * 1_000 + month;
  return {
    date,
    amountCents: -share.quantity * share.priceCents(month),
    purpose: `Order Nr ${number} ISIN ${share.isin} - Kauf (${share.name} ISIN ${share.isin} STK ${share.quantity})`,
  };
}

function depositInto(date: string): DemoDepotRow {
  return {
    date,
    amountCents: DEPOT_DEPOSIT_CENTS,
    purpose: `Gutschrift: ALEX MUSTER ${DEMO_IBAN} MUSTDEFFXXX Depot-Übertrag`,
  };
}

/** The cash account of the depot: a deposit and one order for each share a month. */
export function depotRows(today: string): DemoDepotRow[] {
  const from = firstMonthDay(today);
  const rows = Array.from({ length: MONTHS }, (_, month) => {
    const first = addMonthsToKey(from, month);
    return [
      depositInto(addDaysToKey(first, 3)),
      ...SHARES.map((s) => order(s, month, addDaysToKey(first, 5))),
    ];
  }).flat();
  return upTo(rows, today);
}

/** What the orders up to `today` bought, at the price of the last month. */
export function holdings(today: string): DemoHolding[] {
  const rows = depotRows(today);
  return SHARES.map((share) => {
    const orders = rows.filter((r) => r.purpose.includes(`ISIN ${share.isin}`));
    return {
      isin: share.isin,
      wkn: share.wkn,
      name: share.name,
      kind: share.kind,
      quantity: orders.length * share.quantity,
      costCents: -orders.reduce((sum, r) => sum + r.amountCents, 0),
      priceCents: share.priceCents(MONTHS - 1),
    };
  });
}

/** The rows that the demo data root already holds. */
export const imported = <Row extends { date: string }>(rows: readonly Row[], today: string) =>
  rows.filter((r) => r.date <= addDaysToKey(today, -OPEN_DAYS));

/** The rows of the files to import: the open days and some that are stored. */
export const stillToImport = <Row extends { date: string }>(rows: readonly Row[], today: string) =>
  rows.filter((r) => r.date > addDaysToKey(today, -OPEN_DAYS - OVERLAP_DAYS));
