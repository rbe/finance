// id: ADR-0023
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DepotPosition, DepotWhatIf } from "../shared/ledger/depot.ts";
import {
  buildDepotWhatIf,
  parseDepotTradeQuery,
  type DepotTrade,
} from "../server/ledger/depotWhatIf.ts";

/**
 * Depot slice 4, „Was-wäre-wenn“ (ADR-0023). Every expected figure below is
 * computed by hand in the comment beside it. The positions are the invented
 * ones of `fixtures/real-world/depot-holdings.csv`.
 */

const MUSTER: DepotPosition = {
  isin: "DE000TEST0A1",
  name: "MUSTER AG",
  wkn: "TEST0A",
  kind: "AKTIE",
  qtyMicro: 10_000_000,
  costCents: 25_000,
  priceE4: 275_000,
  priceDate: "2026-11-20",
};
const ETF: DepotPosition = {
  isin: "DE000TEST0B9",
  name: "BEISPIEL WELT ETF",
  wkn: "TEST0B",
  kind: "ETF",
  qtyMicro: 12_345_000,
  costCents: 123_456,
  priceE4: 1_012_345,
  priceDate: "2026-11-21",
};
const KLEIN: DepotPosition = {
  isin: "DE000TEST0C7",
  name: "MUSTER KLEINWERT AG",
  wkn: "TEST0C",
  kind: "AKTIE",
  qtyMicro: 3_000_000,
  costCents: 200,
  priceE4: 20_050,
  priceDate: "2026-11-19",
};

const trade = (
  side: DepotTrade["side"],
  qtyMicro: number,
  priceE4: number,
  feeCents = 0,
): DepotTrade => ({ side, qtyMicro, priceE4, feeCents });

describe("buildDepotWhatIf", () => {
  it.each<[string, DepotPosition, DepotTrade, Partial<DepotWhatIf>]>([
    [
      // 4 × 30,00 € = 120,00 €, less 1,00 € fee = 119,00 €. Sold Kaufwert
      // 250,00 € × 4/10 = 100,00 €. Result +19,00 €. 6 left at 150,00 €.
      "sell 4 of 10 at 30,00 € with a 1,00 € fee",
      MUSTER,
      trade("sell", 4_000_000, 300_000, 100),
      {
        tradeValueCents: 12_000,
        cashCents: 11_900,
        soldCostCents: 10_000,
        resultCents: 1_900,
        qtyAfterMicro: 6_000_000,
        costAfterCents: 15_000,
        avgPriceAfterE4: 250_000,
      },
    ],
    [
      // 2 × 30,00 € = 60,00 €, plus 1,00 € fee = 61,00 €. 12 shares at
      // 311,00 €: 25,916666… € → 25,9167 € break-even.
      "buy 2 more at 30,00 € with a 1,00 € fee",
      MUSTER,
      trade("buy", 2_000_000, 300_000, 100),
      {
        tradeValueCents: 6_000,
        cashCents: 6_100,
        soldCostCents: null,
        resultCents: null,
        qtyAfterMicro: 12_000_000,
        costAfterCents: 31_100,
        avgPriceAfterE4: 259_167,
      },
    ],
    [
      // Fraction: 0,345 × 101,2345 € = 34,9259025 € → 34,93 €. Sold Kaufwert
      // 1.234,56 € × 0,345/12,345 = 34,5024… € → 34,50 €. Result +0,43 €.
      // 12 left at 1.200,06 €: 100,005 € average.
      "sell a fraction of a fractional position, no fee",
      ETF,
      trade("sell", 345_000, 1_012_345),
      {
        tradeValueCents: 3_493,
        cashCents: 3_493,
        soldCostCents: 3_450,
        resultCents: 43,
        qtyAfterMicro: 12_000_000,
        costAfterCents: 120_006,
        avgPriceAfterE4: 1_000_050,
      },
    ],
    [
      // Sold Kaufwert 2,00 € × 1/3 = 0,6666… € → 0,67 €.
      "round the sold share of Kaufwert once, half away from zero",
      KLEIN,
      trade("sell", 1_000_000, 20_050),
      {
        tradeValueCents: 201,
        soldCostCents: 67,
        resultCents: 134,
        costAfterCents: 133,
      },
    ],
    [
      "sell the whole position: nothing left, no average price",
      MUSTER,
      trade("sell", 10_000_000, 275_000, 0),
      {
        cashCents: 27_500,
        soldCostCents: 25_000,
        resultCents: 2_500,
        qtyAfterMicro: 0,
        costAfterCents: 0,
        avgPriceAfterE4: null,
      },
    ],
    [
      // 1 × 0,50 € = 0,50 € less 1,00 € fee: −0,50 € proceeds.
      "show negative proceeds when the fee is larger than the Kurswert",
      MUSTER,
      trade("sell", 1_000_000, 5_000, 100),
      { tradeValueCents: 50, cashCents: -50, resultCents: -2_550 },
    ],
  ])("%s", (_, position, t, expected) => {
    expect(buildDepotWhatIf(position, t)).toMatchObject({
      isin: position.isin,
      side: t.side,
      qtyMicro: t.qtyMicro,
      priceE4: t.priceE4,
      feeCents: t.feeCents,
      ...expected,
    });
  });
});

describe("parseDepotTradeQuery", () => {
  const ok = {
    isin: "DE000TEST0A1",
    side: "sell",
    qty: "4",
    price: "30",
    fee: "1",
  };

  it("reads German decimals without rounding, fee optional", () => {
    expect(parseDepotTradeQuery(ok)).toEqual({
      isin: "DE000TEST0A1",
      trade: {
        side: "sell",
        qtyMicro: 4_000_000,
        priceE4: 300_000,
        feeCents: 100,
      },
    });
    expect(
      parseDepotTradeQuery({
        ...ok,
        qty: "1.000,5",
        price: "12,3456",
        fee: "",
      }),
    ).toEqual({
      isin: "DE000TEST0A1",
      trade: {
        side: "sell",
        qtyMicro: 1_000_500_000,
        priceE4: 123_456,
        feeCents: 0,
      },
    });
  });

  it.each([
    ["an ISIN that is not one", { isin: "MUSTER" }, "Keine gültige ISIN"],
    ["no side", { side: "hold" }, "Kaufen oder Verkaufen"],
    ["a quantity of 0", { qty: "0" }, "Stückzahl nicht lesbar"],
    ["7 decimals in the quantity", { qty: "0,1234567" }, "Stückzahl nicht lesbar"],
    ["a price of 0", { price: "0" }, "Kurs nicht lesbar"],
    ["5 decimals in the price", { price: "12,34567" }, "Kurs nicht lesbar"],
    ["3 decimals in the fee", { fee: "1,005" }, "Gebühr nicht lesbar"],
    ["a negative fee", { fee: "-1" }, "Gebühr nicht lesbar"],
  ])("refuses %s with German copy", (_, change, msg) => {
    const r = parseDepotTradeQuery({ ...ok, ...change });
    expect("error" in r && r.error).toContain(msg);
  });
});

describe("GET /api/stats/depot/what-if", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  let tmpDir: string;
  let server: Server;
  let base: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-depot-whatif-"));
    vi.resetModules();
    const { setLedgerDataRoot } = await import("../server/core/ledgerDataRoot.ts");
    setLedgerDataRoot(tmpDir);
    const { depotRouter } = await import("../server/ledger/depotRoutes.ts");
    const { statsRouter } = await import("../server/ledger/statsRoutes.ts");
    const { apiErrorHandler } = await import("../server/core/errorHandler.ts");
    const app = express();
    app.use(express.json());
    app.use("/api/depot", depotRouter);
    app.use("/api/stats", statsRouter);
    app.use(apiErrorHandler);
    server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await fetch(`${base}/api/depot/positions`, {
      method: "PUT",
      headers: { "Content-Type": "text/csv" },
      body: fs.readFileSync(join(here, "fixtures/real-world/depot-holdings.csv")),
    });
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const whatIf = async (params: Record<string, string>) => {
    const res = await fetch(`${base}/api/stats/depot/what-if?${new URLSearchParams(params)}`);
    return { status: res.status, body: await res.json() };
  };

  it("answers the hand-computed sale of the proposal's example and stores nothing", async () => {
    const before = fs.readdirSync(tmpDir).sort();
    const bytes = fs.readFileSync(path.join(tmpDir, "fdv2_depot_positions.json"));
    const { status, body } = await whatIf({
      isin: "DE000TEST0A1",
      side: "sell",
      qty: "4",
      price: "30,00",
      fee: "1,00",
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      cashCents: 11_900,
      soldCostCents: 10_000,
      resultCents: 1_900,
      qtyAfterMicro: 6_000_000,
    });
    expect(fs.readdirSync(tmpDir).sort()).toEqual(before);
    expect(fs.readFileSync(path.join(tmpDir, "fdv2_depot_positions.json")).equals(bytes)).toBe(
      true,
    );
  });

  it("answers 400 for selling more than held, for figures too large to be exact, and for bad input", async () => {
    const more = await whatIf({
      isin: "DE000TEST0A1",
      side: "sell",
      qty: "10,000001",
      price: "30",
    });
    expect(more).toEqual({
      status: 400,
      body: {
        error: "Du kannst nicht mehr Stück verkaufen, als im Bestand sind",
      },
    });
    // 9 000 000 000 × 999 999 999 € is about 9 × 10^20 cents, past 2^53.
    const huge = await whatIf({
      isin: "DE000TEST0A1",
      side: "buy",
      qty: "9.000.000.000",
      price: "999.999.999",
    });
    expect(huge).toEqual({
      status: 400,
      body: { error: "Die Zahlen sind zu groß, um genau zu rechnen" },
    });
    const bad = await whatIf({
      isin: "DE000TEST0A1",
      side: "buy",
      qty: "1",
      price: "x",
    });
    expect(bad.status).toBe(400);
  });

  it("answers 404 for an ISIN that is not held", async () => {
    const res = await whatIf({
      isin: "DE000TEST0D5",
      side: "buy",
      qty: "1",
      price: "1",
    });
    expect(res).toEqual({
      status: 404,
      body: { error: "Dieses Wertpapier ist nicht im Depotbestand" },
    });
  });
});
