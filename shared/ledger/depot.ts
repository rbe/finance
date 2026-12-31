// ── Depot: holdings, units and figures (ADR-0023) ───────────────────────────
//
// Money stays integer cents (ADR-0016). A quantity and a price are not money
// in cents, so they get their own integer units: a quantity in millionths of a
// share, a price in ten-thousandths of a euro. The parsers below go string →
// integer without a float, refuse more decimals than the unit holds, and never
// round. The one place a quantity meets a price is `valueCents`, which
// multiplies in `BigInt` and rounds once.

import type { Cents } from "../kernel/money.ts";

/** Integer quantity in 1/1 000 000 of a share. */
export type QtyMicro = number;
/** Integer price in 1/10 000 EUR. */
export type PriceE4 = number;

const QTY_DECIMALS = 6;
const PRICE_DECIMALS = 4;

/** One position of the bank's holdings snapshot, as stored. */
export interface DepotPosition {
  /** Identity. The name differs between exports and is never a key. */
  isin: string;
  name: string;
  wkn: string;
  /** Art as exported, e.g. "AKTIE", "ETF". */
  kind: string;
  /** Anzahl. */
  qtyMicro: QtyMicro;
  /** Kaufwert: the cash paid, fees included. */
  costCents: Cents;
  /** Kurs. */
  priceE4: PriceE4;
  /** Kursdatum, yyyy-mm-dd. */
  priceDate: string;
}

/** `finance/fdv2_depot_positions.json`: the bank's latest snapshot, replaced whole. */
export interface DepotPositionsDoc {
  /** yyyy-mm-dd: the newest Kursdatum in the file, the date of the quotes. */
  asOf: string;
  /** Sorted by ISIN, so the same rows in another order store the same bytes. */
  positions: DepotPosition[];
}

/** One watched security of the bank's watchlist export („Beobachtet“, slice 6). */
export interface DepotWatchedSecurity {
  /** Identity. Rows keyed by something other than an ISIN are not stored. */
  isin: string;
  name: string;
  /** Art as exported. */
  kind: string;
  /** Einstandskurs: the owner's reference price at the bank; `null` when empty. */
  refPriceE4: PriceE4 | null;
  /** Akt. Kurs. */
  priceE4: PriceE4;
  /** Kursdatum, yyyy-mm-dd. */
  priceDate: string;
}

/** `finance/fdv2_depot_watchlist.json`: the bank's latest watchlist, replaced whole. */
export interface DepotWatchlistDoc {
  /** yyyy-mm-dd: the newest Kursdatum in the file. */
  asOf: string;
  /** Sorted by ISIN. */
  securities: DepotWatchedSecurity[];
}

/** One price the owner entered for an ISIN. */
export interface DepotPriceEntry {
  priceE4: PriceE4;
  /** The day the price is for, yyyy-mm-dd. */
  date: string;
}

/**
 * `finance/fdv2_depot_prices.json`: the owner's entered prices, one per ISIN.
 * A second file next to the snapshot, because it has another author: a
 * snapshot upload never rewrites an entry, it only removes the ones it
 * supersedes (ADR-0023).
 */
export type DepotPricesDoc = Record<string, DepotPriceEntry>;

/** Where a position's effective price comes from. */
export type DepotPriceSource = "snapshot" | "manual";

/** `PUT /api/depot/prices/:isin` body: the price as typed, and its day. */
export interface DepotPriceRequest {
  /** German decimal, at most 4 decimals: „12,3456“. */
  price: string;
  /** yyyy-mm-dd, not after today. */
  date: string;
}

/** `PUT /api/depot/prices/:isin` answer: the stored entry. */
export interface DepotPriceResponse extends DepotPriceEntry {
  isin: string;
}

/** One row of the Depot view. Every figure is computed on the server (ADR-0001). */
export interface DepotPositionStats {
  isin: string;
  name: string;
  wkn: string;
  kind: string;
  qtyMicro: QtyMicro;
  costCents: Cents;
  /** Kaufwert ÷ Anzahl; `null` for a quantity of zero. */
  avgPriceE4: PriceE4 | null;
  /** The effective price: the entered one if it is not older than the snapshot's. */
  priceE4: PriceE4;
  priceDate: string;
  priceSource: DepotPriceSource;
  /** The snapshot's Kurs and Kursdatum, which a `DELETE` of the entry returns to. */
  snapshotPriceE4: PriceE4;
  snapshotPriceDate: string;
  valueCents: Cents;
  gainCents: Cents;
  /** Erfolg in percent of Kaufwert, two decimals; `null` for a Kaufwert of zero. */
  gainPct: number | null;
  /** How far the bookings explain the snapshot's Anzahl. */
  reconciliation: DepotReconciliation;
  /** Purchases less sales, from order and fraction-order rows only. */
  orderedQtyMicro: QtyMicro;
  /** Cash paid according to the bookings: the purchase rows' amounts, as a positive sum. */
  cashPaidCents: Cents;
  /**
   * Kaufwert less cash paid. Only for `matches` with no sale; `null` otherwise,
   * because after a sale the bank's Kaufwert is an average-cost share.
   */
  costDiffCents: Cents | null;
  /** Dividends received, net as booked. */
  dividendsCents: Cents;
  dividendsByYear: DepotYearCents[];
  /** Erfolg plus dividends. */
  gainWithDividendsCents: Cents;
  /** This ISIN's depot rows, oldest first. */
  bookings: DepotBookingRow[];
}

/**
 * - `matches`: held, at least one order row, ordered quantity equals Anzahl.
 * - `differs`: held, at least one order row, ordered quantity differs.
 * - `noOrders`: held, no order row (maybe dividend or settlement rows).
 * - `bookedOnly`: not held, at least one depot row names the ISIN.
 */
export type DepotReconciliation = "matches" | "differs" | "noOrders" | "bookedOnly";

export interface DepotYearCents {
  year: string;
  cents: Cents;
}

/** One depot row as the view shows it. */
export interface DepotBookingRow {
  txId: string;
  date: string;
  kind: DepotBookingKind;
  /** The quantity the row names; `null` for a row without one. */
  qtyMicro: QtyMicro | null;
  amountCents: Cents;
}

/** A row the view cannot assign to a security: its `_remit` does not parse. */
export interface DepotUnassignedRow extends DepotBookingRow {
  /** The row's `desc`, so the owner can find it in the Haushaltsbuch. */
  desc: string;
}

/** „Buchungen ohne Bestand“: a security the bookings name and the snapshot does not hold. */
export interface DepotBookedOnlyStats {
  isin: string;
  /** From the newest row that names it; `null` when none does. */
  name: string | null;
  reconciliation: "bookedOnly";
  orderedQtyMicro: QtyMicro;
  cashPaidCents: Cents;
  dividendsCents: Cents;
  bookings: DepotBookingRow[];
}

/** The depot's cash flows of one calendar year, by kind. Signed cents. */
export interface DepotCashFlowYear {
  year: string;
  depositsCents: Cents;
  payoutsCents: Cents;
  purchasesCents: Cents;
  salesCents: Cents;
  settlementsCents: Cents;
  dividendsCents: Cents;
  taxRefundsCents: Cents;
  /** „Sonstige“: rows of no known kind. */
  otherCents: Cents;
  /** The sum of all the above. */
  totalCents: Cents;
}

export interface DepotTotals {
  costCents: Cents;
  valueCents: Cents;
  gainCents: Cents;
  gainPct: number | null;
  /** The oldest price date among the positions; `null` with no position. */
  oldestPriceDate: string | null;
  /** Cash paid for all purchase rows, held or not, as a positive sum. */
  cashPaidCents: Cents;
  dividendsCents: Cents;
}

/** `GET /api/stats/depot`. With no snapshot uploaded: `asOf` null, no positions. */
export interface DepotStats {
  asOf: string | null;
  positions: DepotPositionStats[];
  totals: DepotTotals;
  /** Securities with depot rows and no position, sorted by name. */
  bookedOnly: DepotBookedOnlyStats[];
  /** Security rows whose `_remit` does not parse, oldest first. */
  unassigned: DepotUnassignedRow[];
  /** Per calendar year, oldest first. */
  cashFlows: DepotCashFlowYear[];
  /**
   * „Saldo laut Buchungen“: the sum of all depot rows. Computed from the
   * imported bookings, not the bank's balance.
   */
  cashBalanceCents: Cents;
  /** How many depot rows the ledger holds. */
  bookingCount: number;
  /** The watchlist's newest Kursdatum; `null` with no watchlist uploaded. */
  watchAsOf: string | null;
  /** „Beobachtet“, sorted by name. */
  watched: DepotWatchedStats[];
}

/** `PUT /api/depot/watchlist`. */
export interface DepotWatchlistUploadResponse {
  count: number;
  /** Rows whose ISIN/Kuerzel is not an ISIN, e.g. an index: not stored. */
  skipped: number;
  asOf: string;
  previousAsOf: string | null;
  /** Entered prices of watched, not held securities that the upload superseded. */
  removedPrices: number;
}

/** One row of „Beobachtet“. Every figure is computed on the server (ADR-0001). */
export interface DepotWatchedStats {
  isin: string;
  name: string;
  kind: string;
  /** Also a position of the snapshot; its figures are then in `positions`. */
  held: boolean;
  refPriceE4: PriceE4 | null;
  /** The effective price: for a held security the position's, else the entered one if not older than the watchlist's. */
  priceE4: PriceE4;
  priceDate: string;
  priceSource: DepotPriceSource;
  /** The watchlist's own Akt. Kurs and Kursdatum. */
  listPriceE4: PriceE4;
  listPriceDate: string;
  /** Change of the effective price against Einstandskurs, percent, two decimals; `null` without one. */
  changePct: number | null;
}

/** `PUT /api/depot/positions`. */
export interface DepotPositionsUploadResponse {
  count: number;
  asOf: string;
  /** The replaced snapshot's `asOf`; `null` when there was none. */
  previousAsOf: string | null;
  /** How many entered prices the upload removed: dated on or before the new Kursdatum of their ISIN. */
  removedPrices: number;
}

// ── Depot bookings: the text shapes of ADR-0021 decision 3 ──────────────────
//
// The depot cash-account parser (`server/ledger/depotCsvParser.ts`) writes
// a booking's kind into `desc` and its ISIN and quantity into `_remit`. The
// Depot view reads them back with `depotBookingOf`. Both sides use the
// formatters below, so these shapes are one read contract (ADR-0023).

/** The marker a purchase, a sale and a securities settlement carry in `_addl`. */
export const DEPOT_TRADE_MARKER = "WERTPAPIERORDER";
/** `_payMethod` of every row of the depot's cash account. */
export const DEPOT_PAY_METHOD = "Depot";
export const DEPOT_DEPOSIT_DESC = "Einzahlung vom Referenzkonto";
export const DEPOT_PAYOUT_DESC = "Auszahlung auf Referenzkonto";
const TAX_REFUND_PREFIX = "Steuerausgleich";
const SETTLEMENT_PREFIX = "WP-Abrechnung ";
const DIVIDEND_PREFIX = "Dividende ";

export type DepotOrderSide = "Kauf" | "Verkauf";

/** `_remit` of a security row: „ISIN DE000TEST0A1 · 1,524 Stück“. */
export const depotHoldingText = (isin: string, qty: string): string =>
  `ISIN ${isin} · ${qty} Stück`;
/** `desc` of an order or a fraction order: „Kauf MUSTER AG“. */
export const depotOrderDesc = (side: DepotOrderSide, name: string): string => `${side} ${name}`;
/** `desc` of a securities settlement: „WP-Abrechnung Kauf MUSTER AG“. */
export const depotSettlementDesc = (side: DepotOrderSide, name: string): string =>
  `${SETTLEMENT_PREFIX}${side} ${name}`;
/** `desc` of a dividend: „Dividende MUSTER AG“. */
export const depotDividendDesc = (name: string): string => `${DIVIDEND_PREFIX}${name}`;

/**
 * The kind of a depot row. `purchase` and `sale` are orders and fraction
 * orders; `settlement` is a „WP-Abrechnung“ credit or debit; `other` is a text
 * of no known kind, kept as the bank wrote it.
 */
export type DepotBookingKind =
  "purchase" | "sale" | "settlement" | "dividend" | "deposit" | "payout" | "taxRefund" | "other";

/** What a depot row says, read back from `desc`, `_addl` and `_remit`. */
export interface DepotBooking {
  kind: DepotBookingKind;
  /** The security's name from `desc`; `null` for a row that names none. */
  name: string | null;
  /**
   * ISIN and quantity from `_remit`. `null` for a kind without a security, and
   * for a security row whose `_remit` does not parse („Nicht zugeordnet“).
   */
  isin: string | null;
  qtyMicro: QtyMicro | null;
}

// „ISIN <isin> · <qty> Stück“, optionally followed by „ · Order …“ or
// „ · Bruchstücke“.
const HOLDING_TEXT = /^ISIN (\S+) · (\d[\d.]*(?:,\d+)?) Stück(?: · .+)?$/;

const SECURITY_KINDS: ReadonlySet<DepotBookingKind> = new Set([
  "purchase",
  "sale",
  "settlement",
  "dividend",
]);

function kindAndName(
  desc: string,
  traded: boolean,
): { kind: DepotBookingKind; name: string | null } {
  if (traded && desc.startsWith(SETTLEMENT_PREFIX)) {
    const rest = desc.slice(SETTLEMENT_PREFIX.length);
    const side = /^(Kauf|Verkauf) (.+)$/.exec(rest);
    return { kind: "settlement", name: side ? side[2]! : null };
  }
  if (traded && desc.startsWith("Kauf ")) return { kind: "purchase", name: desc.slice(5) };
  if (traded && desc.startsWith("Verkauf ")) return { kind: "sale", name: desc.slice(8) };
  if (desc.startsWith(DIVIDEND_PREFIX))
    return { kind: "dividend", name: desc.slice(DIVIDEND_PREFIX.length) };
  if (desc === DEPOT_DEPOSIT_DESC) return { kind: "deposit", name: null };
  if (desc === DEPOT_PAYOUT_DESC) return { kind: "payout", name: null };
  if (desc.startsWith(TAX_REFUND_PREFIX)) return { kind: "taxRefund", name: null };
  return { kind: "other", name: null };
}

/**
 * Read a depot row back: the inverse of the formatters above. `null` for a
 * row that is not on the depot account (`_payMethod` „Depot“). Never throws:
 * a security row whose `_remit` does not parse keeps its kind and gets no
 * ISIN, so the view lists it under „Nicht zugeordnet“ instead of dropping it.
 */
export function depotBookingOf(tx: {
  desc: string;
  _payMethod?: string;
  _remit?: string;
  _addl?: string;
}): DepotBooking | null {
  if (tx._payMethod !== DEPOT_PAY_METHOD) return null;
  const { kind, name } = kindAndName(tx.desc, tx._addl === DEPOT_TRADE_MARKER);
  if (!SECURITY_KINDS.has(kind)) return { kind, name, isin: null, qtyMicro: null };
  const m = HOLDING_TEXT.exec(tx._remit ?? "");
  const qtyMicro = m ? parseGermanQtyToMicro(m[2]!) : null;
  if (!m || !ISIN.test(m[1]!) || qtyMicro === null)
    return { kind, name, isin: null, qtyMicro: null };
  return { kind, name, isin: m[1]!, qtyMicro };
}

// ── Was-wäre-wenn (slice 4) ─────────────────────────────────────────────────

export type DepotTradeSide = "buy" | "sell";

/**
 * `GET /api/stats/depot/what-if`: one hypothetical trade of a held position.
 * Computed on the server, stored nowhere, before tax.
 */
export interface DepotWhatIf {
  isin: string;
  side: DepotTradeSide;
  qtyMicro: QtyMicro;
  priceE4: PriceE4;
  feeCents: Cents;
  /** Kurswert: quantity × price. */
  tradeValueCents: Cents;
  /** Sell: proceeds, Kurswert less fee (negative if the fee is larger). Buy: payment, Kurswert plus fee. */
  cashCents: Cents;
  /** Sell: the sold share of Kaufwert at average cost. Buy: `null`. */
  soldCostCents: Cents | null;
  /** Sell: proceeds less sold Kaufwert, before tax. Buy: `null`. */
  resultCents: Cents | null;
  qtyAfterMicro: QtyMicro;
  costAfterCents: Cents;
  /** Kaufwert ÷ quantity after the trade; for a buy also the break-even price. `null` when nothing is left. */
  avgPriceAfterE4: PriceE4 | null;
}

// ── Strict German decimal parsers ────────────────────────────────────────────

// An unsigned German decimal: whole part with or without thousands dots, then
// an optional comma and fraction digits. "1.234,5", "1234,5", "0,123".
const UNSIGNED = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?$/;

function parseUnsignedScaled(input: string, decimals: number): number | null {
  const m = UNSIGNED.exec(input.trim());
  if (!m) return null;
  const frac = m[2] ?? "";
  if (frac.length > decimals) return null;
  const whole = m[1]!.replace(/\./g, "");
  const n = Number(whole + frac.padEnd(decimals, "0"));
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * German quantity („12,345“, „1.000“) → millionths of a share. `null` for a
 * sign, more than 6 decimals, or anything that is not a plain number. Never
 * rounds.
 */
export function parseGermanQtyToMicro(input: string): QtyMicro | null {
  return parseUnsignedScaled(input, QTY_DECIMALS);
}

/**
 * German fee („1,5“, „1.000,00“) → cents. `null` for a sign, more than 2
 * decimals, or anything that is not a plain number. Never rounds.
 */
export function parseGermanFeeToCents(input: string): Cents | null {
  return parseUnsignedScaled(input, 2);
}

/**
 * German price („27,5“, „1.234,5678“) → ten-thousandths of a euro. `null` for
 * a sign, more than 4 decimals, or anything that is not a plain number. Never
 * rounds.
 */
export function parseGermanPriceToE4(input: string): PriceE4 | null {
  return parseUnsignedScaled(input, PRICE_DECIMALS);
}

// ── Entered prices against the snapshot (ADR-0023) ──────────────────────────

/**
 * The price a position is valued at. The entry wins when its date is on or
 * after the snapshot's Kursdatum: an upload removes every entry it
 * supersedes, so an entry with the snapshot's own date was typed after it.
 */
export function effectiveDepotPrice(
  position: Pick<DepotPosition, "priceE4" | "priceDate">,
  entry: DepotPriceEntry | undefined,
): { priceE4: PriceE4; priceDate: string; priceSource: DepotPriceSource } {
  if (entry && entry.date >= position.priceDate) {
    return {
      priceE4: entry.priceE4,
      priceDate: entry.date,
      priceSource: "manual",
    };
  }
  return {
    priceE4: position.priceE4,
    priceDate: position.priceDate,
    priceSource: "snapshot",
  };
}

/**
 * The entries that stay after `snapshot` is uploaded: every entry dated on or
 * before the new Kursdatum of its ISIN goes, so what the owner did last
 * counts. An entry for an ISIN that is not in the snapshot stays; it is not
 * shown while the ISIN is not held.
 */
export function depotPricesAfterUpload(
  prices: DepotPricesDoc,
  snapshot: DepotPositionsDoc | null,
  watchlist: DepotWatchlistDoc | null = null,
): DepotPricesDoc {
  const kursdatum = depotKursdatumByIsin(snapshot, watchlist);
  const kept: DepotPricesDoc = {};
  for (const [isin, entry] of Object.entries(prices)) {
    const date = kursdatum.get(isin);
    if (date === undefined || entry.date > date) kept[isin] = entry;
  }
  return kept;
}

/**
 * The Kursdatum an entered price of each ISIN is compared with: the
 * snapshot's for a held security, else the watchlist's (slice 6).
 */
export function depotKursdatumByIsin(
  snapshot: DepotPositionsDoc | null,
  watchlist: DepotWatchlistDoc | null,
): Map<string, string> {
  const m = new Map<string, string>();
  for (const w of watchlist?.securities ?? []) m.set(w.isin, w.priceDate);
  for (const p of snapshot?.positions ?? []) m.set(p.isin, p.priceDate);
  return m;
}

// ── Exact arithmetic ─────────────────────────────────────────────────────────

/** `n / d` for BigInts, rounded half away from zero. `d` > 0. */
function divRound(n: bigint, d: bigint): bigint {
  const neg = n < 0n;
  const a = neg ? -n : n;
  let q = a / d;
  if ((a % d) * 2n >= d) q += 1n;
  return neg ? -q : q;
}

/**
 * Value of a quantity at a price, in cents, rounded once, half away from zero
 * like `roundCents`. The product of the two units is in 1/10^10 EUR and can
 * pass 2^53 for a large position, so it is built in `BigInt`.
 */
export function valueCents(qtyMicro: QtyMicro, priceE4: PriceE4): Cents {
  // 1e-6 share × 1e-4 EUR = 1e-10 EUR = 1e-8 cent.
  return Number(divRound(BigInt(qtyMicro) * BigInt(priceE4), 100_000_000n));
}

/** Average purchase price: Kaufwert ÷ Anzahl in 1/10 000 EUR; `null` for no quantity. */
export function avgPriceE4(costCents: Cents, qtyMicro: QtyMicro): PriceE4 | null {
  if (qtyMicro === 0) return null;
  // cents × 100 → E4; ÷ (qtyMicro / 1e6) → × 1e6.
  return Number(divRound(BigInt(costCents) * 100n * 1_000_000n, BigInt(qtyMicro)));
}

/**
 * The share of a Kaufwert that `partQty` of `wholeQty` shares carries, at
 * average cost, in cents, rounded once, half away from zero. `wholeQty` > 0.
 */
export function costShareCents(
  costCents: Cents,
  partQtyMicro: QtyMicro,
  wholeQtyMicro: QtyMicro,
): Cents {
  return Number(divRound(BigInt(costCents) * BigInt(partQtyMicro), BigInt(wholeQtyMicro)));
}

/** Gain in percent of cost, two decimals; `null` for a cost of zero. */
export function gainPct(gainCents: Cents, costCents: Cents): number | null {
  if (costCents === 0) return null;
  // In hundredths of a percent, rounded once, then scaled for display.
  return Number(divRound(BigInt(gainCents) * 10_000n, BigInt(costCents))) / 100;
}

// ── Display (no arithmetic on figures, only digits to text) ──────────────────

function fmtScaled(n: number, decimals: number, minDecimals: number): string {
  const s = String(Math.abs(Math.trunc(n))).padStart(decimals + 1, "0");
  const whole = s.slice(0, -decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  let frac = s.slice(-decimals);
  while (frac.length > minDecimals && frac.endsWith("0")) frac = frac.slice(0, -1);
  return `${n < 0 ? "−" : ""}${whole}${frac ? `,${frac}` : ""}`;
}

/** 12345000 → „12,345“; whole shares without a comma. */
export const fmtQtyMicro = (q: QtyMicro): string => fmtScaled(q, QTY_DECIMALS, 0);

/** 275000 → „27,50 €“ (NBSP before €): at least two decimals, at most four. */
export const fmtPriceE4 = (p: PriceE4): string => `${fmtScaled(p, PRICE_DECIMALS, 2)}\u00a0€`;

/** 275000 → „27,50“: a price as an input value that `parseGermanPriceToE4` reads back. */
export const priceE4ToGermanInput = (p: PriceE4): string => fmtScaled(p, PRICE_DECIMALS, 2);

/** 10 → „+10,00 %“ (NBSP before %). */
export function fmtPct(pct: number): string {
  const body = Math.abs(pct).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${pct < 0 ? "−" : pct > 0 ? "+" : ""}${body}\u00a0%`;
}

/** yyyy-mm-dd → dd.mm.yyyy. */
export function fmtIsoDateDe(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

// ── Shape checks for the stored documents ───────────────────────────────────

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

/** Two letters, nine letters or digits, one check digit. */
export const isIsin = (v: string): boolean => ISIN.test(v);
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);
const isStr = (v: unknown): v is string => typeof v === "string";

function isPosition(v: unknown): v is DepotPosition {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  return (
    isStr(p.isin) &&
    isStr(p.name) &&
    isStr(p.wkn) &&
    isStr(p.kind) &&
    isInt(p.qtyMicro) &&
    p.qtyMicro >= 0 &&
    isInt(p.costCents) &&
    isInt(p.priceE4) &&
    p.priceE4 >= 0 &&
    isStr(p.priceDate) &&
    ISO_DAY.test(p.priceDate)
  );
}

function isWatched(v: unknown): v is DepotWatchedSecurity {
  if (!v || typeof v !== "object") return false;
  const w = v as Record<string, unknown>;
  return (
    isStr(w.isin) &&
    ISIN.test(w.isin) &&
    isStr(w.name) &&
    isStr(w.kind) &&
    (w.refPriceE4 === null || (isInt(w.refPriceE4) && w.refPriceE4 >= 0)) &&
    isInt(w.priceE4) &&
    w.priceE4 >= 0 &&
    isStr(w.priceDate) &&
    ISO_DAY.test(w.priceDate)
  );
}

/** The watchlist reader's shape check, like `isDepotPositionsDoc`. */
export function isDepotWatchlistDoc(v: unknown): v is DepotWatchlistDoc {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const d = v as Record<string, unknown>;
  return (
    isStr(d.asOf) &&
    ISO_DAY.test(d.asOf) &&
    Array.isArray(d.securities) &&
    d.securities.every(isWatched)
  );
}

/**
 * `PUT /api/kv/:key` can write any JSON to an `fdv2_*` key, so the reader
 * checks the shape: a wrong one is "unreadable", never "empty" (ADR-0002).
 */
export function isDepotPositionsDoc(v: unknown): v is DepotPositionsDoc {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const d = v as Record<string, unknown>;
  return (
    isStr(d.asOf) &&
    ISO_DAY.test(d.asOf) &&
    Array.isArray(d.positions) &&
    d.positions.every(isPosition)
  );
}

function isPriceEntry(v: unknown): v is DepotPriceEntry {
  if (!v || typeof v !== "object") return false;
  const e = v as Record<string, unknown>;
  return isInt(e.priceE4) && e.priceE4 > 0 && isStr(e.date) && ISO_DAY.test(e.date);
}

/** Same rule as the snapshot: a prices file of the wrong shape is unreadable, never empty. */
export function isDepotPricesDoc(v: unknown): v is DepotPricesDoc {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  return Object.entries(v).every(([isin, entry]) => ISIN.test(isin) && isPriceEntry(entry));
}
