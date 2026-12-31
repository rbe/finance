// Invented securities for the tests of the depot pages.
import { screen, within } from "@testing-library/react";
import type {
  DepotPositionStats,
  DepotStats,
  DepotWatchedStats,
} from "../../shared/ledger/depot.ts";

export const EMPTY_DEPOT: DepotStats = {
  asOf: null,
  positions: [],
  totals: {
    costCents: 0,
    valueCents: 0,
    gainCents: 0,
    gainPct: null,
    oldestPriceDate: null,
    cashPaidCents: 0,
    dividendsCents: 0,
  },
  bookedOnly: [],
  unassigned: [],
  cashFlows: [],
  cashBalanceCents: 0,
  bookingCount: 0,
  watchAsOf: null,
  watched: [],
};

export const MUSTER: DepotPositionStats = {
  isin: "DE000TEST0A1",
  name: "MUSTER AG",
  wkn: "TEST0A",
  kind: "AKTIE",
  qtyMicro: 10_000_000,
  costCents: 25_000,
  avgPriceE4: 250_000,
  priceE4: 275_000,
  priceDate: "2026-11-20",
  priceSource: "snapshot",
  snapshotPriceE4: 275_000,
  snapshotPriceDate: "2026-11-20",
  valueCents: 27_500,
  gainCents: 2_500,
  gainPct: 10,
  reconciliation: "noOrders",
  orderedQtyMicro: 0,
  cashPaidCents: 0,
  costDiffCents: null,
  dividendsCents: 0,
  dividendsByYear: [],
  gainWithDividendsCents: 0,
  bookings: [],
};

/** A depot that holds one position, with sums that follow from it. */
export function holding(p: DepotPositionStats): DepotStats {
  return {
    ...EMPTY_DEPOT,
    asOf: "2026-11-20",
    positions: [p],
    totals: {
      ...EMPTY_DEPOT.totals,
      costCents: p.costCents,
      valueCents: p.valueCents,
      gainCents: p.gainCents,
      gainPct: p.gainPct,
      oldestPriceDate: p.priceDate,
    },
  };
}

export const WATCHED: DepotWatchedStats = {
  isin: "DE000TEST0E3",
  name: "BEOBACHTET AG",
  kind: "AKTIE",
  held: false,
  refPriceE4: 400_000,
  priceE4: 425_000,
  priceDate: "2026-11-21",
  priceSource: "snapshot",
  listPriceE4: 425_000,
  listPriceDate: "2026-11-21",
  changePct: 6.25,
};

export function watching(...watched: DepotWatchedStats[]): DepotStats {
  return { ...EMPTY_DEPOT, watchAsOf: watched.length > 0 ? "2026-11-21" : null, watched };
}

/** A CSV file; the File of jsdom has no `arrayBuffer()`, every supported browser has. */
export function csvFile(text: string): File {
  const bytes = new TextEncoder().encode(text);
  const file = new File([bytes], "depot.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => bytes.buffer });
  return file;
}

/** The text of the `<dd>` that follows the `<dt>` with this label. */
export function fact(label: string, scope: HTMLElement = document.body): string | null {
  const term = within(scope)
    .getAllByText(label)
    .find((el) => el.tagName === "DT");
  return term?.nextElementSibling?.textContent ?? null;
}

export function cellTexts(rowName: RegExp, scope: HTMLElement = screen.getByRole("table")) {
  const row = within(scope).getByRole("row", { name: rowName });
  return within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
}

/** Shows the page of one security: the pages take their subject from the address. */
export function openAddress(path: string): void {
  window.history.replaceState({}, "", path);
}
