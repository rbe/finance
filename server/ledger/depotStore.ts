import path from "path";
import { kvGet, kvSet } from "../core/kv.ts";
import { getLedgerDataRoot } from "../core/ledgerDataRoot.ts";
import { UnreadableDataFileError } from "../core/dataFile.ts";
import { listTxMonths, readTxRows } from "./tx.ts";
import { DEPOT_PAY_METHOD } from "../../shared/ledger/depot.ts";
import type { MonthKey, Transaction } from "../../shared/kernel/types.ts";
import {
  isDepotPositionsDoc,
  isDepotPricesDoc,
  isDepotWatchlistDoc,
  type DepotPositionsDoc,
  type DepotPricesDoc,
  type DepotWatchlistDoc,
} from "../../shared/ledger/depot.ts";

// The depot's three KV documents under `finance/` (ADR-0023): the bank's
// holdings snapshot, written only by `PUT /api/depot/positions`; the bank's
// watchlist, written only by `PUT /api/depot/watchlist`; and the owner's
// entered prices, written only by the `/api/depot/prices` routes and pruned
// by both uploads.

export const DEPOT_POSITIONS_KEY = "fdv2_depot_positions";
export const DEPOT_PRICES_KEY = "fdv2_depot_prices";
export const DEPOT_WATCHLIST_KEY = "fdv2_depot_watchlist";

function unreadable(key: string): UnreadableDataFileError {
  return new UnreadableDataFileError(path.join(getLedgerDataRoot(), `${key}.json`), "shape");
}

/**
 * The stored snapshot, or `null` when none was uploaded. A file of the wrong
 * shape (`PUT /api/kv/:key` accepts any JSON) is unreadable, not empty: it
 * throws `UnreadableDataFileError`, which the API answers as a German 500
 * naming the file (ADR-0002 decision 6).
 */
export function readDepotPositions(): DepotPositionsDoc | null {
  const raw = kvGet(DEPOT_POSITIONS_KEY);
  if (raw === undefined) return null;
  const doc: unknown = JSON.parse(raw);
  if (!isDepotPositionsDoc(doc)) throw unreadable(DEPOT_POSITIONS_KEY);
  return doc;
}

/** Replace the snapshot whole. Atomic; refuses to replace an unparseable file. */
export function writeDepotPositions(doc: DepotPositionsDoc): void {
  kvSet(DEPOT_POSITIONS_KEY, JSON.stringify(doc));
}

/** The stored watchlist, or `null` when none was uploaded. Unreadable like the snapshot. */
export function readDepotWatchlist(): DepotWatchlistDoc | null {
  const raw = kvGet(DEPOT_WATCHLIST_KEY);
  if (raw === undefined) return null;
  const doc: unknown = JSON.parse(raw);
  if (!isDepotWatchlistDoc(doc)) throw unreadable(DEPOT_WATCHLIST_KEY);
  return doc;
}

/** Replace the watchlist whole. */
export function writeDepotWatchlist(doc: DepotWatchlistDoc): void {
  kvSet(DEPOT_WATCHLIST_KEY, JSON.stringify(doc));
}

/**
 * The entered prices; an empty document when none was entered. A file of the
 * wrong shape throws `UnreadableDataFileError`, like the snapshot.
 */
export function readDepotPrices(): DepotPricesDoc {
  const raw = kvGet(DEPOT_PRICES_KEY);
  if (raw === undefined) return {};
  const doc: unknown = JSON.parse(raw);
  if (!isDepotPricesDoc(doc)) throw unreadable(DEPOT_PRICES_KEY);
  return doc;
}

/** Replace the entered prices. Keys sorted, so the same entries store the same bytes. */
export function writeDepotPrices(doc: DepotPricesDoc): void {
  const sorted: DepotPricesDoc = {};
  for (const isin of Object.keys(doc).sort()) sorted[isin] = doc[isin]!;
  kvSet(DEPOT_PRICES_KEY, JSON.stringify(sorted));
}

/**
 * The depot account's rows (`_payMethod` „Depot“) from every month file, each
 * file read once (ADR-0001 decision 1). Read-only: the depot never writes a row
 * (ADR-0013). An unreadable month file throws `UnreadableDataFileError`.
 */
export function readDepotBookingRows(): Transaction[] {
  const rows: Transaction[] = [];
  for (const month of listTxMonths()) {
    for (const tx of readTxRows(month as MonthKey)) {
      if (tx._payMethod === DEPOT_PAY_METHOD) rows.push(tx);
    }
  }
  return rows;
}
