import {
  isIsin,
  parseGermanPriceToE4,
  type DepotWatchedSecurity,
  type DepotWatchlistDoc,
} from "../../shared/ledger/depot.ts";
import { isoDate, stripBom } from "./depotHoldingsParser.ts";

// Depot watchlist CSV (ADR-0023, slice 6): the „Beobachtungsliste“ export of
// the owner's depot bank. The same rules as the holdings export: UTF-8 with
// BOM, `;`-separated, fields not quoted, decimal comma, the exact header, and
// a refused row named by its line, never by its content (ADR-0004 decision 8).
// One difference: a row keyed by something other than an ISIN (an index, a
// currency pair) is skipped and counted, because the depot keys by ISIN.

/** The header the export starts with, field by field. */
export const DEPOT_WATCHLIST_HEADER = [
  "Name",
  "ISIN/Kuerzel",
  "Art",
  "Einstandskurs",
  "Akt. Kurs",
  "Erfolg heute [%]",
  "Erfolg heute [EUR]",
  "Erfolg gesamt [%]",
  "Erfolg gesamt [EUR]",
  "Kurszeit",
  "Kursdatum",
  "Notiz",
] as const;

const HEADER_LINE = DEPOT_WATCHLIST_HEADER.join(";");
const COL = {
  name: 0,
  key: 1,
  kind: 2,
  refPrice: 3,
  price: 4,
  priceDate: 10,
} as const;

/** Copy for `POST /api/import/parse` when it is handed this export. */
export const WATCHLIST_ON_IMPORT =
  "Das ist die Beobachtungsliste des Depots. Bitte in der Ansicht Depot hochladen.";

export class DepotWatchlistParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DepotWatchlistParseError";
  }
}

/** True when the text starts with the watchlist export's header line. */
export function isDepotWatchlistCsv(text: string): boolean {
  return (stripBom(text).split(/\r?\n/, 1)[0] ?? "") === HEADER_LINE;
}

const bad = (line: number, what: string) =>
  new DepotWatchlistParseError(
    `Zeile ${line} der Beobachtungsliste: ${what} — bitte die Liste erneut exportieren`,
  );

/**
 * Parse the watchlist export into the stored document and the number of
 * skipped rows. `asOf` is the newest Kursdatum; securities are sorted by ISIN,
 * so the same file stores the same bytes. The Erfolg columns, Kurszeit and
 * Notiz are not stored.
 */
export function parseDepotWatchlistCsv(text: string): {
  doc: DepotWatchlistDoc;
  skipped: number;
} {
  const lines = stripBom(text).split(/\r?\n/);
  if (lines[0] !== HEADER_LINE) {
    throw new DepotWatchlistParseError(
      "Unbekanntes Dateiformat — erwartet wird die Beobachtungsliste des Depots mit unveränderter Kopfzeile",
    );
  }
  const securities: DepotWatchedSecurity[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (let n = 1; n < lines.length; n++) {
    const line = lines[n]!;
    if (line.trim() === "") continue;
    const lineNo = n + 1;
    const f = line.split(";");
    if (f.length !== DEPOT_WATCHLIST_HEADER.length) {
      throw bad(lineNo, "falsche Anzahl Felder");
    }
    const isin = f[COL.key]!.trim();
    if (!isIsin(isin)) {
      skipped++;
      continue;
    }
    if (seen.has(isin)) throw bad(lineNo, "ISIN steht doppelt in der Datei");
    seen.add(isin);
    const refRaw = f[COL.refPrice]!.trim();
    const refPriceE4 = refRaw === "" ? null : parseGermanPriceToE4(refRaw);
    if (refRaw !== "" && refPriceE4 === null) throw bad(lineNo, "Einstandskurs nicht lesbar");
    const priceE4 = parseGermanPriceToE4(f[COL.price]!);
    if (priceE4 === null) throw bad(lineNo, "Kurs nicht lesbar");
    const priceDate = isoDate(f[COL.priceDate]!);
    if (!priceDate) throw bad(lineNo, "Kursdatum nicht lesbar");
    securities.push({
      isin,
      name: f[COL.name]!.trim(),
      kind: f[COL.kind]!.trim(),
      refPriceE4,
      priceE4,
      priceDate,
    });
  }
  if (securities.length === 0) {
    throw new DepotWatchlistParseError(
      "Die Beobachtungsliste enthält kein Wertpapier mit ISIN — bitte die Liste erneut exportieren",
    );
  }
  securities.sort((a, b) => (a.isin < b.isin ? -1 : a.isin > b.isin ? 1 : 0));
  const asOf = securities.reduce(
    (max, w) => (w.priceDate > max ? w.priceDate : max),
    securities[0]!.priceDate,
  );
  return { doc: { asOf, securities }, skipped };
}
