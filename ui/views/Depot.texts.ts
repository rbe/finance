import type {
  DepotPositionsUploadResponse,
  DepotWatchlistUploadResponse,
} from "../../shared/ledger/depot.ts";
import { fmtDate } from "../../shared/kernel/format.ts";
import type { Language } from "../language.ts";

/** Where a shown price comes from: entered, the holdings or the watchlist. */
export type PriceOrigin = "manual" | "holdings" | "watchlist";
/** The list of the bank whose price an entered price replaces. */
export type BankList = Exclude<PriceOrigin, "manual">;

const ORIGIN_DE: Record<PriceOrigin, string> = {
  manual: "manuell",
  holdings: "aus Bestand",
  watchlist: "aus Beobachtungsliste",
};
const ORIGIN_EN: Record<PriceOrigin, string> = {
  manual: "entered",
  holdings: "from holdings",
  watchlist: "from watchlist",
};
const LIST_DE: Record<BankList, string> = {
  holdings: "Bestand",
  watchlist: "Beobachtungsliste",
};
const LIST_EN: Record<BankList, string> = { holdings: "holdings", watchlist: "watchlist" };

const de = {
  title: "Depot",
  titleAsOf: (date: string) => `Bestand mit Kursen vom ${fmtDate(date)}`,
  uploadPositions: "Bestand hochladen (CSV)",
  uploadWatchlist: "Beobachtungsliste hochladen (CSV)",
  uploadFailed: "Hochladen fehlgeschlagen",
  positionsNote: (r: DepotPositionsUploadResponse) => {
    const n = r.count === 1 ? "1 Position" : `${r.count} Positionen`;
    const was = r.previousAsOf
      ? ` Der ersetzte Bestand hatte Kurse vom ${fmtDate(r.previousAsOf)}.`
      : "";
    const removed =
      r.removedPrices === 0
        ? ""
        : r.removedPrices === 1
          ? " 1 eingegebener Kurs ist durch den Bestand ersetzt."
          : ` ${r.removedPrices} eingegebene Kurse sind durch den Bestand ersetzt.`;
    return `${n} gespeichert, Kurse vom ${fmtDate(r.asOf)}.${was}${removed}`;
  },
  watchlistNote: (r: DepotWatchlistUploadResponse) => {
    const n = r.count === 1 ? "1 Wertpapier" : `${r.count} Wertpapiere`;
    const skipped =
      r.skipped === 0
        ? ""
        : r.skipped === 1
          ? " 1 Zeile ohne ISIN ist übersprungen."
          : ` ${r.skipped} Zeilen ohne ISIN sind übersprungen.`;
    const was = r.previousAsOf
      ? ` Die ersetzte Liste hatte Kurse vom ${fmtDate(r.previousAsOf)}.`
      : "";
    const removed =
      r.removedPrices === 0
        ? ""
        : r.removedPrices === 1
          ? " 1 eingegebener Kurs ist durch die Liste ersetzt."
          : ` ${r.removedPrices} eingegebene Kurse sind durch die Liste ersetzt.`;
    const saved = `${n} der Beobachtungsliste gespeichert, Kurse vom ${fmtDate(r.asOf)}.`;
    return `${saved}${skipped}${was}${removed}`;
  },
  empty: "Noch kein Depotbestand. Lade den Export „Bestand“ deiner Depotbank als CSV hoch.",
  positions: "Positionen im Depot",
  security: "Wertpapier",
  quantity: "Anzahl",
  cost: "Kaufwert",
  avgPrice: "Ø Kaufkurs",
  price: "Kurs",
  value: "Wert",
  gain: "Erfolg",
  dividends: "Dividenden",
  sum: "Summe",
  oldestPrice: (date: string) => `ältester Kurs ${fmtDate(date)}`,
  valueHint:
    "Wert und Erfolg rechnet Finanzen aus Anzahl und Kurs. Sie können um einen Cent vom Wert " +
    "der Bank abweichen. Ein eingegebener Kurs gilt, bis ein Bestand mit gleichem oder " +
    "neuerem Kursdatum hochgeladen wird. Steuern sind nicht berechnet.",
  enterPrice: (name: string) => `Kurs für ${name} eingeben`,
  priceSource: (origin: PriceOrigin, date: string) => `${ORIGIN_DE[origin]}, ${fmtDate(date)}`,
  priceInput: "Kurs in €",
  priceExample: "z. B. 27,5",
  date: "Datum",
  bankPrice: (list: BankList, price: string, date: string) =>
    `Kurs aus ${LIST_DE[list]}: ${price} vom ${fmtDate(date)}`,
  priceInvalid: "Gib einen Kurs über 0 ein, zum Beispiel 27,5.",
  dateInvalid: "Gib ein Datum bis heute ein.",
  useBankPrice: (list: BankList) => `Kurs aus ${LIST_DE[list]} verwenden`,
  notSaved: "Kurs nicht gespeichert",
  notRemoved: "Kurs nicht entfernt",
  watched: (date: string) => `Beobachtet, Kurse vom ${fmtDate(date)}`,
  watchedCaption: "Wertpapiere der Beobachtungsliste",
  refPrice: "Einstandskurs",
  change: "Veränderung",
  held: "im Bestand",
  watchedHint:
    "Die Veränderung vergleicht den Kurs mit dem Einstandskurs der Liste. Für ein " +
    "Wertpapier im Bestand gilt der Kurs der Position.",
  questions: "Fragen",
  askAssistant: "Fragen zum Depot beantwortet der Assistent von OrgMe.",
  noAdvice:
    "Keine Anlageberatung. Die Zahlen stammen aus deinen Importen und den eingegebenen " +
    "Kursen; Steuern sind nicht berechnet.",
};

export const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    title: "Securities",
    titleAsOf: (date) => `Holdings with prices of ${fmtDate(date)}`,
    uploadPositions: "Upload holdings (CSV)",
    uploadWatchlist: "Upload watchlist (CSV)",
    uploadFailed: "Upload failed",
    positionsNote: (r) => {
      const n = r.count === 1 ? "1 position" : `${r.count} positions`;
      const was = r.previousAsOf
        ? ` The replaced holdings had prices of ${fmtDate(r.previousAsOf)}.`
        : "";
      const removed =
        r.removedPrices === 0
          ? ""
          : r.removedPrices === 1
            ? " The holdings replace 1 entered price."
            : ` The holdings replace ${r.removedPrices} entered prices.`;
      return `${n} saved, prices of ${fmtDate(r.asOf)}.${was}${removed}`;
    },
    watchlistNote: (r) => {
      const n = r.count === 1 ? "1 security" : `${r.count} securities`;
      const skipped =
        r.skipped === 0
          ? ""
          : r.skipped === 1
            ? " 1 row without ISIN was skipped."
            : ` ${r.skipped} rows without ISIN were skipped.`;
      const was = r.previousAsOf
        ? ` The replaced list had prices of ${fmtDate(r.previousAsOf)}.`
        : "";
      const removed =
        r.removedPrices === 0
          ? ""
          : r.removedPrices === 1
            ? " The list replaces 1 entered price."
            : ` The list replaces ${r.removedPrices} entered prices.`;
      const saved = `${n} of the watchlist saved, prices of ${fmtDate(r.asOf)}.`;
      return `${saved}${skipped}${was}${removed}`;
    },
    empty: "No holdings yet. Upload the holdings export of your securities bank as CSV.",
    positions: "Positions you hold",
    security: "Security",
    quantity: "Quantity",
    cost: "Purchase value",
    avgPrice: "Average purchase price",
    price: "Price",
    value: "Value",
    gain: "Gain",
    dividends: "Dividends",
    sum: "Total",
    oldestPrice: (date) => `oldest price ${fmtDate(date)}`,
    valueHint:
      "Finanzen computes value and gain from quantity and price. They can differ from the value " +
      "of the bank by one cent. An entered price counts until you upload holdings with the " +
      "same or a newer price date. Taxes are not calculated.",
    enterPrice: (name) => `Enter price for ${name}`,
    priceSource: (origin, date) => `${ORIGIN_EN[origin]}, ${fmtDate(date)}`,
    priceInput: "Price in €",
    priceExample: "e.g. 27,5",
    date: "Date",
    bankPrice: (list, price, date) => `Price from ${LIST_EN[list]}: ${price} of ${fmtDate(date)}`,
    priceInvalid: "Enter a price above 0, for example 27,5.",
    dateInvalid: "Enter a date up to today.",
    useBankPrice: (list) => `Use price from ${LIST_EN[list]}`,
    notSaved: "Price not saved",
    notRemoved: "Price not removed",
    watched: (date) => `Watched, prices of ${fmtDate(date)}`,
    watchedCaption: "Securities of the watchlist",
    refPrice: "Reference price",
    change: "Change",
    held: "held",
    watchedHint:
      "The change compares the price with the reference price of the list. For a security " +
      "you hold, the price of the position counts.",
    questions: "Questions",
    askAssistant: "The assistant of OrgMe answers questions about your securities.",
    noAdvice:
      "No investment advice. The figures come from your imports and the prices you entered; " +
      "taxes are not calculated.",
  },
};
