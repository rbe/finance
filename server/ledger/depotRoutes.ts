import express, { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { DepotHoldingsParseError, parseDepotHoldingsCsv } from "./depotHoldingsParser.ts";
import { DepotWatchlistParseError, parseDepotWatchlistCsv } from "./depotWatchlistParser.ts";
import {
  readDepotPositions,
  readDepotPrices,
  readDepotWatchlist,
  writeDepotPositions,
  writeDepotPrices,
  writeDepotWatchlist,
} from "./depotStore.ts";
import {
  depotKursdatumByIsin,
  depotPricesAfterUpload,
  fmtIsoDateDe,
  isIsin,
  parseGermanPriceToE4,
  type DepotPositionsUploadResponse,
  type DepotPriceResponse,
  type DepotWatchlistUploadResponse,
} from "../../shared/ledger/depot.ts";
import { isDateKey, localDateKey } from "../../shared/kernel/dateKey.ts";

// Writes of the Depot view (ADR-0023), mounted at `/api/depot`. The figures
// come from `GET /api/stats/depot` (`statsRoutes.ts`).

export const depotRouter = Router();

const csvBodyParser = express.raw({
  type: ["text/csv", "application/csv"],
  limit: "10mb",
});

const NOT_UTF8 = "Der Depotbestand ist keine UTF-8-Datei — bitte den Bestand erneut exportieren";

// PUT /api/depot/positions
// Body: the holdings export's raw bytes (Content-Type: text/csv).
// Parses, validates and replaces the snapshot whole. There is no parse/commit
// pair: nothing is picked, the replace is idempotent, and uploading the right
// file again undoes a wrong one.
// The upload also removes every entered price it supersedes: dated on or
// before the new Kursdatum of its ISIN. The prices are read before anything
// is written, so an unreadable prices file stops the upload (500) and no
// entered price is lost.
// Returns: DepotPositionsUploadResponse — { count, asOf, previousAsOf,
// removedPrices }.
// 422 names the line of a refused row, never its content (ADR-0004 decision 8).
depotRouter.put("/positions", csvBodyParser, (req: Request, res: Response, next: NextFunction) => {
  if (
    !req.is(["text/csv", "application/csv"]) ||
    !Buffer.isBuffer(req.body) ||
    req.body.length === 0
  ) {
    return void res.status(400).json({
      error: "Leere Datei — bitte den Depotbestand (CSV-Export „Bestand“) mit Inhalt auswählen",
    });
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(req.body);
  } catch {
    return void res.status(422).json({ error: NOT_UTF8 });
  }
  try {
    const doc = parseDepotHoldingsCsv(text);
    // A stored snapshot of the wrong shape is replaced: the clean break
    // ADR-0023 names. A file that is not JSON at all makes `kvSet` below
    // throw `UnreadableDataFileError` (500 naming the file), and it keeps
    // every byte (ADR-0002 decision 6).
    let previousAsOf: string | null = null;
    try {
      previousAsOf = readDepotPositions()?.asOf ?? null;
    } catch {
      previousAsOf = null;
    }
    const prices = readDepotPrices();
    const kept = depotPricesAfterUpload(prices, doc, readDepotWatchlist());
    const removedPrices = Object.keys(prices).length - Object.keys(kept).length;
    // Snapshot first: if the second write fails, a superseded entry stays
    // and is removed by the next upload. The other order could lose
    // entries while the old snapshot stays.
    writeDepotPositions(doc);
    if (removedPrices > 0) writeDepotPrices(kept);
    const body: DepotPositionsUploadResponse = {
      count: doc.positions.length,
      asOf: doc.asOf,
      previousAsOf,
      removedPrices,
    };
    res.json(body);
  } catch (e) {
    if (e instanceof DepotHoldingsParseError) {
      return void res.status(422).json({ error: e.message });
    }
    next(e);
  }
});

const WATCHLIST_NOT_UTF8 =
  "Die Beobachtungsliste ist keine UTF-8-Datei — bitte die Liste erneut exportieren";

// PUT /api/depot/watchlist (slice 6)
// Body: the watchlist export's raw bytes (Content-Type: text/csv).
// Replaces the watchlist whole, like the snapshot upload. A row keyed by
// something other than an ISIN is skipped and counted. The upload removes the
// entered prices of watched, not held securities dated on or before their new
// Kursdatum; it reads the prices and the snapshot before it writes.
// Returns: DepotWatchlistUploadResponse — { count, skipped, asOf,
// previousAsOf, removedPrices }. 422 names the line, never the content.
depotRouter.put("/watchlist", csvBodyParser, (req: Request, res: Response, next: NextFunction) => {
  if (
    !req.is(["text/csv", "application/csv"]) ||
    !Buffer.isBuffer(req.body) ||
    req.body.length === 0
  ) {
    return void res.status(400).json({
      error: "Leere Datei — bitte die Beobachtungsliste des Depots (CSV) mit Inhalt auswählen",
    });
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(req.body);
  } catch {
    return void res.status(422).json({ error: WATCHLIST_NOT_UTF8 });
  }
  try {
    const { doc, skipped } = parseDepotWatchlistCsv(text);
    let previousAsOf: string | null = null;
    try {
      previousAsOf = readDepotWatchlist()?.asOf ?? null;
    } catch {
      // A stored watchlist of the wrong shape is replaced (clean break).
      previousAsOf = null;
    }
    const prices = readDepotPrices();
    const kept = depotPricesAfterUpload(prices, readDepotPositions(), doc);
    const removedPrices = Object.keys(prices).length - Object.keys(kept).length;
    writeDepotWatchlist(doc);
    if (removedPrices > 0) writeDepotPrices(kept);
    const body: DepotWatchlistUploadResponse = {
      count: doc.securities.length,
      skipped,
      asOf: doc.asOf,
      previousAsOf,
      removedPrices,
    };
    res.json(body);
  } catch (e) {
    if (e instanceof DepotWatchlistParseError) {
      return void res.status(422).json({ error: e.message });
    }
    next(e);
  }
});

// ── Entered prices ───────────────────────────────────────────────────────────

const PRICE_UNREADABLE =
  "Kurs nicht lesbar — bitte als Zahl mit höchstens 4 Nachkommastellen eingeben, z. B. 12,3456";
const PRICE_ZERO = "Kurs muss größer als 0 sein";
const DATE_UNREADABLE = "Datum nicht lesbar — erwartet wird JJJJ-MM-TT";
const DATE_FUTURE = "Das Datum des Kurses darf nicht in der Zukunft liegen";
const ISIN_UNREADABLE = "Keine gültige ISIN";
const NOT_KNOWN = "Dieses Wertpapier ist weder im Depotbestand noch auf der Beobachtungsliste";
const OLDER_THAN_BANK = (kursdatum: string) =>
  `Die Bank hat einen neueren Kurs vom ${fmtIsoDateDe(kursdatum)} — bitte ein Datum ab diesem Tag wählen`;
const NO_ENTRY = "Für dieses Wertpapier ist kein Kurs eingegeben";

// PUT /api/depot/prices/:isin
// Body: DepotPriceRequest — { price: "12,3456", date: "yyyy-mm-dd" }.
// Upsert of the owner's price for a held or watched security (slice 6). The server parses the
// German decimal strictly (at most 4 decimals, never rounded).
// Returns: DepotPriceResponse — { isin, priceE4, date }.
// 400: unreadable ISIN, price or date, a price of 0, a date after today, or a
// date before the Kursdatum of the ISIN: the snapshot's for a held security,
// else the watchlist's (such an entry would never count).
// 404: the ISIN is neither held nor watched.
export type DepotPriceOutcome =
  { ok: true; answer: DepotPriceResponse } | { ok: false; status: 400 | 404; error: string };

/**
 * Validates and stores the owner's price for a held or watched security: the
 * work of `PUT /api/depot/prices/:isin`, which the assistant's
 * `set_depot_price` tool calls too. `priceE4` is `null` for a price that could
 * not be read. The checks run in the order the route documents.
 */
export function enterDepotPrice(
  isin: string,
  priceE4: number | null,
  date: unknown,
): DepotPriceOutcome {
  const refuse = (status: 400 | 404, error: string): DepotPriceOutcome => ({
    ok: false,
    status,
    error,
  });
  if (!isIsin(isin)) return refuse(400, ISIN_UNREADABLE);
  if (priceE4 === null) return refuse(400, PRICE_UNREADABLE);
  if (priceE4 === 0) return refuse(400, PRICE_ZERO);
  if (!isDateKey(date)) return refuse(400, DATE_UNREADABLE);
  if (date > localDateKey()) return refuse(400, DATE_FUTURE);
  const kursdatum = depotKursdatumByIsin(readDepotPositions(), readDepotWatchlist()).get(isin);
  if (kursdatum === undefined) return refuse(404, NOT_KNOWN);
  if (date < kursdatum) return refuse(400, OLDER_THAN_BANK(kursdatum));

  const prices = readDepotPrices();
  prices[isin] = { priceE4, date };
  writeDepotPrices(prices);
  return { ok: true, answer: { isin, priceE4, date } };
}

/** Removes the entered price of `isin`: the work of `DELETE /api/depot/prices/:isin`. */
export function removeDepotPrice(
  isin: string,
): { ok: true } | { ok: false; status: 400 | 404; error: string } {
  if (!isIsin(isin)) return { ok: false, status: 400, error: ISIN_UNREADABLE };
  const prices = readDepotPrices();
  if (!(isin in prices)) return { ok: false, status: 404, error: NO_ENTRY };
  delete prices[isin];
  writeDepotPrices(prices);
  return { ok: true };
}

depotRouter.put("/prices/:isin", (req: Request, res: Response) => {
  const isin = String(req.params.isin);
  const body = (req.body ?? {}) as Record<string, unknown>;
  // An unreadable ISIN answers before the price is parsed, as it always did.
  const priceE4 = typeof body.price === "string" ? parseGermanPriceToE4(body.price) : null;
  const outcome = enterDepotPrice(isin, priceE4, body.date);
  if (!outcome.ok) return void res.status(outcome.status).json({ error: outcome.error });
  res.json(outcome.answer);
});

// DELETE /api/depot/prices/:isin
// Removes the entered price; the position is valued at the snapshot's Kurs
// again. 404 when no price is entered for the ISIN (ADR-0004 decision 11).
depotRouter.delete("/prices/:isin", (req: Request, res: Response) => {
  const outcome = removeDepotPrice(String(req.params.isin));
  if (!outcome.ok) return void res.status(outcome.status).json({ error: outcome.error });
  res.status(204).end();
});
