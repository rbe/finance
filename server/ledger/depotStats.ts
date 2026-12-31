import {
  avgPriceE4,
  depotBookingOf,
  effectiveDepotPrice,
  gainPct,
  valueCents,
  type DepotBooking,
  type DepotBookedOnlyStats,
  type DepotBookingRow,
  type DepotCashFlowYear,
  type DepotPosition,
  type DepotPositionStats,
  type DepotPositionsDoc,
  type DepotPricesDoc,
  type DepotReconciliation,
  type DepotStats,
  type DepotTotals,
  type DepotUnassignedRow,
  type DepotWatchedStats,
  type DepotWatchlistDoc,
  type DepotYearCents,
} from "../../shared/ledger/depot.ts";
import type { Transaction } from "../../shared/kernel/types.ts";

const byName = new Intl.Collator("de-DE", { sensitivity: "base" });

/** A depot row with what `depotBookingOf` read from it. */
interface ReadBooking {
  tx: Transaction;
  booking: DepotBooking;
}

/** The figures one ISIN's rows give. */
interface IsinBookings {
  rows: ReadBooking[];
  hasOrder: boolean;
  hasSale: boolean;
  orderedQtyMicro: number;
  cashPaidCents: number;
  dividendsCents: number;
  dividendsByYear: Map<string, number>;
  /** From the newest row that names the security. */
  name: string | null;
}

const yearOf = (date: string) => date.slice(0, 4);

function rowOf({ tx, booking }: ReadBooking): DepotBookingRow {
  return {
    txId: tx.txId,
    date: tx.date,
    kind: booking.kind,
    qtyMicro: booking.qtyMicro,
    amountCents: tx.amountCents,
  };
}

/** Every depot row, read once and sorted oldest first (stable on equal dates). */
function readBookings(txs: readonly Transaction[]): ReadBooking[] {
  const out: ReadBooking[] = [];
  for (const tx of txs) {
    const booking = depotBookingOf(tx);
    if (booking) out.push({ tx, booking });
  }
  return out.sort((a, b) => a.tx.date.localeCompare(b.tx.date));
}

/**
 * Group the security rows by ISIN and add up what each gives. Ordered
 * quantity counts order and fraction-order rows only: a settlement and a
 * dividend name a quantity too and change nothing.
 */
function bookingsByIsin(read: readonly ReadBooking[]): Map<string, IsinBookings> {
  const by = new Map<string, IsinBookings>();
  for (const r of read) {
    const { isin, kind, qtyMicro, name } = r.booking;
    if (isin === null) continue;
    let b = by.get(isin);
    if (!b) {
      b = {
        rows: [],
        hasOrder: false,
        hasSale: false,
        orderedQtyMicro: 0,
        cashPaidCents: 0,
        dividendsCents: 0,
        dividendsByYear: new Map(),
        name: null,
      };
      by.set(isin, b);
    }
    b.rows.push(r);
    if (name) b.name = name;
    if (kind === "purchase") {
      b.hasOrder = true;
      b.orderedQtyMicro += qtyMicro ?? 0;
      b.cashPaidCents -= r.tx.amountCents;
    } else if (kind === "sale") {
      b.hasOrder = true;
      b.hasSale = true;
      b.orderedQtyMicro -= qtyMicro ?? 0;
    } else if (kind === "dividend") {
      b.dividendsCents += r.tx.amountCents;
      const y = yearOf(r.tx.date);
      b.dividendsByYear.set(y, (b.dividendsByYear.get(y) ?? 0) + r.tx.amountCents);
    }
  }
  return by;
}

function reconciliationOf(p: DepotPosition, b: IsinBookings | undefined): DepotReconciliation {
  if (!b?.hasOrder) return "noOrders";
  return b.orderedQtyMicro === p.qtyMicro ? "matches" : "differs";
}

const yearList = (m: Map<string, number>): DepotYearCents[] =>
  [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([year, cents]) => ({ year, cents }));

function positionStats(
  p: DepotPosition,
  prices: DepotPricesDoc,
  b: IsinBookings | undefined,
): DepotPositionStats {
  const price = effectiveDepotPrice(p, prices[p.isin]);
  const value = valueCents(p.qtyMicro, price.priceE4);
  const gain = value - p.costCents;
  const reconciliation = reconciliationOf(p, b);
  const cashPaid = b?.cashPaidCents ?? 0;
  const dividends = b?.dividendsCents ?? 0;
  return {
    isin: p.isin,
    name: p.name,
    wkn: p.wkn,
    kind: p.kind,
    qtyMicro: p.qtyMicro,
    costCents: p.costCents,
    avgPriceE4: avgPriceE4(p.costCents, p.qtyMicro),
    ...price,
    snapshotPriceE4: p.priceE4,
    snapshotPriceDate: p.priceDate,
    valueCents: value,
    gainCents: gain,
    gainPct: gainPct(gain, p.costCents),
    reconciliation,
    orderedQtyMicro: b?.orderedQtyMicro ?? 0,
    cashPaidCents: cashPaid,
    costDiffCents: reconciliation === "matches" && !b?.hasSale ? p.costCents - cashPaid : null,
    dividendsCents: dividends,
    dividendsByYear: yearList(b?.dividendsByYear ?? new Map()),
    gainWithDividendsCents: gain + dividends,
    bookings: (b?.rows ?? []).map(rowOf),
  };
}

function bookedOnlyStats(
  held: ReadonlySet<string>,
  by: ReadonlyMap<string, IsinBookings>,
): DepotBookedOnlyStats[] {
  const out: DepotBookedOnlyStats[] = [];
  for (const [isin, b] of by) {
    if (held.has(isin)) continue;
    out.push({
      isin,
      name: b.name,
      reconciliation: "bookedOnly",
      orderedQtyMicro: b.orderedQtyMicro,
      cashPaidCents: b.cashPaidCents,
      dividendsCents: b.dividendsCents,
      bookings: b.rows.map(rowOf),
    });
  }
  return out.sort(
    (a, b) => byName.compare(a.name ?? a.isin, b.name ?? b.isin) || (a.isin < b.isin ? -1 : 1),
  );
}

const CASH_FLOW_FIELD = {
  deposit: "depositsCents",
  payout: "payoutsCents",
  purchase: "purchasesCents",
  sale: "salesCents",
  settlement: "settlementsCents",
  dividend: "dividendsCents",
  taxRefund: "taxRefundsCents",
  other: "otherCents",
} as const;

/** Every depot row in its year and kind; a row of no known kind is „Sonstige“. */
function cashFlowsOf(read: readonly ReadBooking[]): DepotCashFlowYear[] {
  const years = new Map<string, DepotCashFlowYear>();
  for (const { tx, booking } of read) {
    const year = yearOf(tx.date);
    let y = years.get(year);
    if (!y) {
      y = {
        year,
        depositsCents: 0,
        payoutsCents: 0,
        purchasesCents: 0,
        salesCents: 0,
        settlementsCents: 0,
        dividendsCents: 0,
        taxRefundsCents: 0,
        otherCents: 0,
        totalCents: 0,
      };
      years.set(year, y);
    }
    y[CASH_FLOW_FIELD[booking.kind]] += tx.amountCents;
    y.totalCents += tx.amountCents;
  }
  return [...years.values()].sort((a, b) => a.year.localeCompare(b.year));
}

function unassignedOf(read: readonly ReadBooking[]): DepotUnassignedRow[] {
  return read
    .filter(
      (r) =>
        r.booking.isin === null &&
        ["purchase", "sale", "settlement", "dividend"].includes(r.booking.kind),
    )
    .map((r) => ({ ...rowOf(r), desc: r.tx.desc }));
}

/** The totals row: positions' sums, and cash paid and dividends over all rows. */
function totalsOf(
  positions: readonly DepotPositionStats[],
  read: readonly ReadBooking[],
): DepotTotals {
  let cost = 0;
  let value = 0;
  let oldest: string | null = null;
  for (const p of positions) {
    cost += p.costCents;
    value += p.valueCents;
    if (oldest === null || p.priceDate < oldest) oldest = p.priceDate;
  }
  let cashPaid = 0;
  let dividends = 0;
  for (const { tx, booking } of read) {
    if (booking.kind === "purchase") cashPaid -= tx.amountCents;
    if (booking.kind === "dividend") dividends += tx.amountCents;
  }
  return {
    costCents: cost,
    valueCents: value,
    gainCents: value - cost,
    gainPct: gainPct(value - cost, cost),
    oldestPriceDate: oldest,
    cashPaidCents: cashPaid,
    dividendsCents: dividends,
  };
}

/**
 * Every figure of the Depot view (ADR-0001, ADR-0023), from the stored
 * snapshot, the entered prices and the ledger's depot rows. Pure: the route
 * and, from slice 5, the assistant's tools call it with what they read. It
 * never writes a row (ADR-0013).
 *
 * Each position is valued at its effective price (`effectiveDepotPrice`).
 * Value and Erfolg can differ from the bank's columns by one cent: on an
 * exact half cent the bank does not always round away from zero.
 *
 * The bookings are joined by ISIN through `depotBookingOf`. They do not always
 * explain the snapshot (`reconciliation`); the view says so and corrects
 * nothing. „Saldo laut Buchungen“ is the sum of all depot rows.
 */
/**
 * „Beobachtet“ (slice 6): each watched security at its effective price. A
 * held one takes its position's price, so both tables show the same Kurs;
 * else an entered price counts when it is not older than the watchlist's.
 */
function watchedStats(
  watchlist: DepotWatchlistDoc | null,
  prices: DepotPricesDoc,
  positions: readonly DepotPositionStats[],
): DepotWatchedStats[] {
  const held = new Map(positions.map((p) => [p.isin, p]));
  const rows = (watchlist?.securities ?? []).map((w): DepotWatchedStats => {
    const p = held.get(w.isin);
    const eff = p ?? effectiveDepotPrice(w, prices[w.isin]);
    return {
      isin: w.isin,
      name: w.name,
      kind: w.kind,
      held: p !== undefined,
      refPriceE4: w.refPriceE4,
      priceE4: eff.priceE4,
      priceDate: eff.priceDate,
      priceSource: eff.priceSource,
      listPriceE4: w.priceE4,
      listPriceDate: w.priceDate,
      changePct: w.refPriceE4 === null ? null : gainPct(eff.priceE4 - w.refPriceE4, w.refPriceE4),
    };
  });
  return rows.sort((a, b) => byName.compare(a.name, b.name) || (a.isin < b.isin ? -1 : 1));
}

export function buildDepotStats(
  doc: DepotPositionsDoc | null,
  prices: DepotPricesDoc = {},
  txs: readonly Transaction[] = [],
  watchlist: DepotWatchlistDoc | null = null,
): DepotStats {
  const read = readBookings(txs);
  const by = bookingsByIsin(read);
  const positions = (doc?.positions ?? []).map((p) => positionStats(p, prices, by.get(p.isin)));
  positions.sort((a, b) => byName.compare(a.name, b.name) || (a.isin < b.isin ? -1 : 1));
  const held = new Set(positions.map((p) => p.isin));
  return {
    asOf: doc?.asOf ?? null,
    positions,
    totals: totalsOf(positions, read),
    bookedOnly: bookedOnlyStats(held, by),
    unassigned: unassignedOf(read),
    cashFlows: cashFlowsOf(read),
    cashBalanceCents: read.reduce((sum, r) => sum + r.tx.amountCents, 0),
    bookingCount: read.length,
    watchAsOf: watchlist?.asOf ?? null,
    watched: watchedStats(watchlist, prices, positions),
  };
}
