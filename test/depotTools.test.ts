// id: ADR-0007
// id: ADR-0023
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FinanceTool } from "../server/assistant/financeTool.ts";
import { setLedgerDataRoot } from "../server/core/ledgerDataRoot.ts";
import {
  createDepotTools,
  depotOverviewForAI,
  depotWhatIfForAI,
} from "../server/ledger/aiTools.ts";
import { decodeCardCsv } from "../server/ledger/cardCsvParser.ts";
import { parseDepotCsv } from "../server/ledger/depotCsvParser.ts";
import { parseDepotHoldingsCsv } from "../server/ledger/depotHoldingsParser.ts";
import { writeDepotPositions } from "../server/ledger/depotStore.ts";
import { writeTxMonth } from "../server/ledger/tx.ts";
import type { Transaction } from "../shared/kernel/types.ts";

/**
 * The depot tools for the assistant (ADR-0007, ADR-0023). The ledger holds the
 * invented depot fixture, whose rows carry a holder name, an IBAN, order
 * numbers, and a deposit's free text. None of it may be in an answer.
 */

const FIXTURES = path.join(import.meta.dirname, "fixtures/real-world");
const fixture = (name: string) => decodeCardCsv(fs.readFileSync(path.join(FIXTURES, name)));

let folder = "";
const tools = createDepotTools();

function call(name: string, args: object = {}): Record<string, unknown> {
  const tool = tools.find((t: FinanceTool) => t.name === name)!;
  return JSON.parse(JSON.stringify(tool.invoke(args)));
}

function storeBookings(rows: readonly Transaction[]): void {
  const byMonth = Map.groupBy(rows, (tx) => tx.date.slice(0, 7));
  for (const [month, txs] of byMonth) writeTxMonth(month, txs);
}

beforeAll(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "finance-depot-tools-"));
  setLedgerDataRoot(folder);
  const rules = { catRules: [], recurringRules: [] };
  storeBookings(parseDepotCsv(fixture("depot-cash.csv"), rules).transactions);
  writeDepotPositions(parseDepotHoldingsCsv(fixture("depot-holdings.csv")));
});

afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

describe("the depot tools", () => {
  it("calculate a sale without a change of the data", () => {
    const answer = call("simulate_trade", {
      isin: "DE000TEST0A1",
      side: "sell",
      quantity: "4",
      price: "30,00",
      fee: "1,00",
    });
    expect(answer).toMatchObject({
      proceeds: "+119,00\u00a0€",
      resultBeforeTax: "+19,00\u00a0€",
      quantityAfter: "6",
    });
  });

  it("answer no holder name, IBAN, order number, or remittance text", () => {
    const answers = JSON.stringify([
      call("get_depot_overview"),
      call("get_depot_position", { isin: "DE000TEST0A1" }),
      call("get_depot_position", { isin: "IE00TEST0B22" }),
    ]);
    expect(answers).toContain("DE000TEST0A1");
    expect(answers).toContain("MUSTER WELT ETF");
    for (const secret of [
      "MUSTERMANN",
      "DE00500000000000000001",
      "MUSTDEFFXXX",
      "Sparplan",
      "Order Nr",
      "100000001",
      "Gutschrift",
      "txId",
    ])
      expect(answers).not.toContain(secret);
  });
});

describe("the depot tools' projections", () => {
  it("label a buy as payment with the break-even price, and refuse what the route refuses", () => {
    // 2 × 30,00 € + 1,00 € fee = 61,00 €; 12 shares at 311,00 €.
    expect(
      depotWhatIfForAI({
        isin: "DE000TEST0A1",
        side: "buy",
        qtyMicro: 2_000_000,
        priceE4: 300_000,
        feeCents: 100,
        tradeValueCents: 6_000,
        cashCents: 6_100,
        soldCostCents: null,
        resultCents: null,
        qtyAfterMicro: 12_000_000,
        costAfterCents: 31_100,
        avgPriceAfterE4: 259_167,
      }),
    ).toMatchObject({
      payment: "+61,00 €",
      quantityAfter: "12",
      averagePriceAfter: "25,9167 €",
      note: "Before tax. The new average price is the break-even price.",
    });
    expect(
      call("simulate_trade", { isin: "DE000TEST0A1", side: "sell", quantity: "11", price: "30" }),
    ).toEqual({ error: "Du kannst nicht mehr Stück verkaufen, als im Bestand sind" });
    expect(call("get_depot_position", { isin: "DE000TEST0Z9" })).toEqual({
      error: "This ISIN is neither held nor booked.",
    });
  });

  it("list the watched securities with the source of each price", () => {
    const watched = {
      isin: "DE000TEST0E3",
      name: "BEOBACHTET AG",
      kind: "AKTIE",
      held: false,
      refPriceE4: 400_000,
      priceE4: 425_000,
      priceDate: "2026-11-21",
      priceSource: "snapshot" as const,
      listPriceE4: 425_000,
      listPriceDate: "2026-11-21",
      changePct: 6.25,
    };
    const overview = depotOverviewForAI({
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
      watchAsOf: "2026-11-21",
      watched: [
        watched,
        { ...watched, isin: "DE000TEST0A1", held: true, refPriceE4: null },
        { ...watched, isin: "IE00TEST0E40", priceSource: "manual" },
      ],
    });
    expect(overview.watchedAsOf).toBe("2026-11-21");
    expect(overview.watched[0]).toEqual({
      isin: "DE000TEST0E3",
      name: "BEOBACHTET AG",
      kind: "AKTIE",
      held: false,
      referencePrice: "40,00\u00a0€",
      price: "42,50\u00a0€",
      priceDate: "2026-11-21",
      priceSource: "bank watchlist",
      changeSinceReference: "+6,25\u00a0%",
    });
    expect(overview.watched.map((w) => [w.priceSource, w.referencePrice])).toEqual([
      ["bank watchlist", "40,00\u00a0€"],
      ["bank holdings", null],
      ["entered", "40,00\u00a0€"],
    ]);
  });
});
