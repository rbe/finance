import { parseGermanAmountToCents } from "../../shared/kernel/money.ts";
import {
  parseGermanPriceToE4,
  parseGermanQtyToMicro,
  type DepotPosition,
  type DepotPositionsDoc,
} from "../../shared/ledger/depot.ts";

// Depot holdings CSV (ADR-0023): the „Bestand“ export of the owner's depot
// bank. UTF-8 with BOM, `;`-separated, fields not quoted, decimal comma.
// Nothing else is accepted: a file without this exact header is refused, and
// so is any row that does not read cleanly. Error text names the line, never
// the row's content (ADR-0004 decision 8).

/** The header the export starts with, field by field. */
export const DEPOT_HOLDINGS_HEADER = [
  "Name",
  "ISIN",
  "WKN",
  "Art",
  "Anzahl",
  "Verfügbar",
  "Kaufkurs",
  "Kaufwert",
  "Kurs",
  "Kurszeit",
  "Kursdatum",
  "Wert",
  "Erfolg [%]",
  "Erfolg [EUR]",
  "Notiz",
] as const;

const HEADER_LINE = DEPOT_HOLDINGS_HEADER.join(";");
const COL = {
  name: 0,
  isin: 1,
  wkn: 2,
  kind: 3,
  qty: 4,
  cost: 7,
  price: 8,
  priceDate: 10,
} as const;

/** Copy for `POST /api/import/parse` when it is handed this export. */
export const HOLDINGS_ON_IMPORT = "Das ist der Depotbestand. Bitte in der Ansicht Depot hochladen.";

export class DepotHoldingsParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DepotHoldingsParseError";
  }
}

export const stripBom = (text: string) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/** True when the text starts with the holdings export's header line. */
export function isDepotHoldingsCsv(text: string): boolean {
  return (stripBom(text).split(/\r?\n/, 1)[0] ?? "") === HEADER_LINE;
}

// The one shape the export writes a Kaufwert in: `1.234,56`, two decimals.
const AMOUNT = /^-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/;
// Two letters, nine alphanumerics, one check digit.
const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

// `dd.mm.yyyy` → `yyyy-mm-dd`, or null when it is not a real day.
export function isoDate(s: string): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso ? null : iso;
}

const bad = (line: number, what: string) =>
  new DepotHoldingsParseError(
    `Zeile ${line} des Depotbestands: ${what} — bitte den Bestand erneut exportieren`,
  );

/**
 * Parse the holdings export into the stored document.
 *
 * - `asOf` is the newest Kursdatum in the file, never the clock, so the same
 *   file gives the same document.
 * - Positions are sorted by ISIN, so the same rows in another order store the
 *   same bytes.
 * - Verfügbar, Kaufkurs, Kurszeit, Wert, both Erfolg columns and Notiz are
 *   not stored: the server derives what it needs (ADR-0023).
 */
export function parseDepotHoldingsCsv(text: string): DepotPositionsDoc {
  const lines = stripBom(text).split(/\r?\n/);
  if (lines[0] !== HEADER_LINE) {
    throw new DepotHoldingsParseError(
      "Unbekanntes Dateiformat — erwartet wird der Depotbestand (Export „Bestand“) mit unveränderter Kopfzeile",
    );
  }
  const positions: DepotPosition[] = [];
  const seen = new Set<string>();
  for (let n = 1; n < lines.length; n++) {
    const line = lines[n]!;
    if (line.trim() === "") continue;
    const lineNo = n + 1;
    const f = line.split(";");
    // Fields are not quoted, so a stray `;` is ambiguous: refuse the row.
    if (f.length !== DEPOT_HOLDINGS_HEADER.length) {
      throw bad(lineNo, "falsche Anzahl Felder");
    }
    const isin = f[COL.isin]!.trim();
    if (!ISIN.test(isin)) throw bad(lineNo, "ISIN nicht lesbar");
    if (seen.has(isin)) throw bad(lineNo, "ISIN steht doppelt in der Datei");
    seen.add(isin);
    const qtyMicro = parseGermanQtyToMicro(f[COL.qty]!);
    if (qtyMicro === null) throw bad(lineNo, "Anzahl nicht lesbar");
    const costRaw = f[COL.cost]!.trim();
    const costCents = AMOUNT.test(costRaw) ? parseGermanAmountToCents(costRaw) : null;
    if (costCents === null) throw bad(lineNo, "Kaufwert nicht lesbar");
    const priceE4 = parseGermanPriceToE4(f[COL.price]!);
    if (priceE4 === null) throw bad(lineNo, "Kurs nicht lesbar");
    const priceDate = isoDate(f[COL.priceDate]!);
    if (!priceDate) throw bad(lineNo, "Kursdatum nicht lesbar");
    positions.push({
      isin,
      name: f[COL.name]!.trim(),
      wkn: f[COL.wkn]!.trim(),
      kind: f[COL.kind]!.trim(),
      qtyMicro,
      costCents,
      priceE4,
      priceDate,
    });
  }
  if (positions.length === 0) {
    throw new DepotHoldingsParseError(
      "Der Depotbestand enthält keine Position — bitte den Bestand erneut exportieren",
    );
  }
  positions.sort((a, b) => (a.isin < b.isin ? -1 : a.isin > b.isin ? 1 : 0));
  const asOf = positions.reduce(
    (max, p) => (p.priceDate > max ? p.priceDate : max),
    positions[0]!.priceDate,
  );
  return { asOf, positions };
}
