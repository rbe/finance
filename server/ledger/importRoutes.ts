import { isDepotWatchlistCsv, WATCHLIST_ON_IMPORT } from "./depotWatchlistParser.ts";
import express, { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { UnreadableDataFileError } from "../core/dataFile.ts";
import { parseCAMTV8, CamtParseError } from "./camtParser.ts";
import {
  CardCsvParseError,
  decodeCardCsv,
  isCardCsv,
  parseCardCsv,
  UNKNOWN_CSV_FORMAT,
} from "./cardCsvParser.ts";
import { DepotCsvParseError, isDepotCsv, parseDepotCsv } from "./depotCsvParser.ts";
import { HOLDINGS_ON_IMPORT, isDepotHoldingsCsv } from "./depotHoldingsParser.ts";
import { findCancelledStored } from "./depotCancelled.ts";
import { loadImportRules, type ImportRules } from "./importMeta.ts";
import { commitImport, validateImportCommit } from "./importCommit.ts";
import { logFailure } from "../core/logFailure.ts";

export const importRouter = Router();

// The card export (ADR-0020) is Windows-1252, so it arrives as raw bytes and is
// decoded here; `express.text` would read it as UTF-8 and break the umlauts in
// its header. Registered first: once a body is parsed, the next parser skips.
const csvBodyParser = express.raw({
  type: ["text/csv", "application/csv"],
  limit: "10mb",
});

const xmlBodyParser = express.text({
  type: ["text/xml", "application/xml", "text/*"],
  limit: "10mb",
});

// The two CSV exports Finanzen knows, each recognised by its exact header line:
// the credit card's (ADR-0020) and the depot cash account's (ADR-0021).
// `null` for any other text.
function parseKnownCsv(text: string, rules: () => ImportRules) {
  if (isCardCsv(text)) return parseCardCsv(text, rules());
  if (isDepotCsv(text)) return parseDepotCsvWithCancelled(text, rules());
  return null;
}

// The depot parse, plus the stored rows that the export lists as
// „storniert“ (ADR-0021 decision 7), so the preview can offer to delete them.
function parseDepotCsvWithCancelled(text: string, rules: ImportRules) {
  const { cancellations, ...parsed } = parseDepotCsv(text, rules);
  const cancelledStored = findCancelledStored(cancellations);
  return cancelledStored.length === 0
    ? parsed
    : { ...parsed, meta: { ...parsed.meta, cancelledStored } };
}

// POST /api/import/parse
// Body: raw XML text (Content-Type: text/xml or application/xml), or a CSV
// export's raw bytes (Content-Type: text/csv): the credit card's (ADR-0020)
// or the depot cash account's (ADR-0021)
// Returns: { transactions: Transaction[], metas: TxMeta[], meta: ParseMeta }
// `metas` are paired by `txId` and carry import-time auto-categorisation as
// `catOverride` so the client can preview + edit before persisting (ADR-0013).
// Nothing is written: `POST /api/import/commit` below does that.
importRouter.post(
  "/parse",
  csvBodyParser,
  xmlBodyParser,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const isCsv = Boolean(req.is(["text/csv", "application/csv"]));
      if (isCsv) {
        // An empty body never reaches `express.raw`, so it is not a Buffer.
        const text = Buffer.isBuffer(req.body) ? decodeCardCsv(req.body) : "";
        if (!text.trim()) {
          return void res.status(400).json({
            error:
              "Leere CSV-Datei — bitte den Kreditkarten-Export (umsatz-….csv) oder die Depot-Kontoumsätze mit Inhalt auswählen",
          });
        }
        // The depot's holdings are a snapshot, not bookings (ADR-0023): they
        // go to the Depot view, and the answer says so.
        if (isDepotHoldingsCsv(text))
          return void res.status(422).json({ error: HOLDINGS_ON_IMPORT });
        if (isDepotWatchlistCsv(text))
          return void res.status(422).json({ error: WATCHLIST_ON_IMPORT });
        const parsed = parseKnownCsv(text, loadImportRules);
        if (!parsed) return void res.status(422).json({ error: UNKNOWN_CSV_FORMAT });
        return void res.json(parsed);
      }
      const xmlText = req.body as string;
      if (!xmlText || typeof xmlText !== "string") {
        // Reachable from the UI: a 0-byte `.xml` dropped on the import view
        // passes the client-side filter and arrives here as an empty body.
        // `Import.tsx` prints this per file in its `InlineAlert`, so it is German.
        return void res.status(400).json({
          error:
            "Leere oder unlesbare XML-Datei — bitte eine CAMT-Datei (.xml) mit Inhalt auswählen",
        });
      }
      // A CSV export sent under another text type.
      if (isDepotHoldingsCsv(xmlText))
        return void res.status(422).json({ error: HOLDINGS_ON_IMPORT });
      if (isDepotWatchlistCsv(xmlText))
        return void res.status(422).json({ error: WATCHLIST_ON_IMPORT });
      const csv = parseKnownCsv(xmlText, loadImportRules);
      if (csv) return void res.json(csv);
      const rules = loadImportRules();
      const result = parseCAMTV8(xmlText, rules.catRules, rules.recurringRules);
      res.json(result);
    } catch (e) {
      // `Import.tsx` prints this per file, so only a curated message may reach
      // it. A `CamtParseError` is exactly that: German, and free of anything
      // read out of the user's file. Anything else is a bug in us — the detail
      // goes to the log, never into the response (`/r-privacy`, and the same rule
      // `core/errorHandler.ts` applies to 5xx).
      if (
        e instanceof CamtParseError ||
        e instanceof CardCsvParseError ||
        e instanceof DepotCsvParseError
      ) {
        return void res.status(422).json({ error: e.message });
      }
      // An unreadable rules file on *our* side is not a problem with the
      // user's statement: the global handler answers 500 naming that file.
      if (e instanceof UnreadableDataFileError) return void next(e);
      logFailure("[import] unexpected parse failure", e);
      return void res.status(422).json({
        error: "Datei konnte nicht gelesen werden — Details stehen im Server-Log",
      });
    }
  },
);

// POST /api/import/commit
// Body: ImportCommitRequest — the preview's rows, and the categories the
// owner changed in it (`picks`, by txId).
// Returns: ImportCommitResponse — { added, skipped, removed, failures }.
// `remove` names stored rows the bank cancelled (ADR-0021 decision 7); they
// are deleted with their sidecar entries after the new rows are added.
// The server merges each month itself: rows already on disk are skipped
// (dedup by txId), and every new row gets its sidecar from the same
// `importMetaFor` the parse preview used (ADR-0003 decision 6).
importRouter.post("/commit", (req: Request, res: Response, next: NextFunction) => {
  const parsed = validateImportCommit(req.body);
  if (!parsed.ok) return void res.status(400).json({ error: parsed.error });
  let rules: ImportRules;
  try {
    // Unreadable rules: a 500 naming the file, before anything is written.
    rules = loadImportRules();
  } catch (e) {
    return void next(e);
  }
  res.json(commitImport(parsed.value, rules));
});
