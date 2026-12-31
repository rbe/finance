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
import {
  DEPOT_TRADE_MARKER,
  depotBookingOf,
  depotHoldingText,
  depotOrderDesc,
  type DepotPosition,
  type DepotPositionsDoc,
  type DepotStats,
} from "../shared/ledger/depot.ts";
import { DEPOT_CSV_HEADER, parseDepotCsv } from "../server/ledger/depotCsvParser.ts";
import { decodeCardCsv } from "../server/ledger/cardCsvParser.ts";
import { buildDepotStats } from "../server/ledger/depotStats.ts";
import type { Transaction } from "../shared/kernel/types.ts";

/**
 * Depot slice 3, „Details, Buchungen, Kosten, Saldo“ (ADR-0023). The depot
 * rows the cash-account import writes (ADR-0021) are read back by ISIN with
 * `depotBookingOf` and joined to the holdings snapshot. All securities,
 * amounts and order numbers are invented.
 */

const DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures/real-world");
const HEADER = DEPOT_CSV_HEADER.join(";");
const NO_RULES = { catRules: [], recurringRules: [] };
const parseRows = (rows: string[]) =>
  parseDepotCsv(`${HEADER}\n${rows.join("\n")}\n`, NO_RULES).transactions;
const cashFixture = () =>
  parseDepotCsv(decodeCardCsv(fs.readFileSync(join(DIR, "depot-cash.csv"))), NO_RULES).transactions;

// One export row per kind, in the bank's own text shapes.
const order = (
  n: string,
  side: string,
  name: string,
  isin: string,
  qty: string,
  amount: string,
  date = "02.10.2026",
) =>
  `${date};${date};${amount};;gebucht;Order Nr ${n} ISIN ${isin} - ${side}  (${name} ISIN ${isin} STK ${qty}${side === "Verkauf" ? " -" : ""});INTERN`;
const fraction = (side: string, name: string, isin: string, qty: string, amount: string) =>
  `02.10.2026;06.10.2026;${amount};;gebucht;Bruchstücke-Order zu ISIN ${isin} - ${side} (${name} ISIN ${isin} STK ${qty});INTERN`;
const settlement = (side: string, name: string, isin: string, qty: string, amount: string) =>
  `06.10.2026;06.10.2026;${amount};;gebucht;WP-Abrechnung ${side}: ${name} ISIN ${isin} STK ${qty}${side === "Verkauf" ? " -" : ""} 20000000001;`;
const dividend = (name: string, isin: string, qty: string, amount: string, date = "15.10.2026") =>
  `${date};${date};${amount};;gebucht;Coupons/Dividende: ${name} ISIN ${isin} STK ${qty} 30000001;`;
const DEPOSIT =
  "01.10.2026;01.10.2026;500,00;;gebucht;Gutschrift: MAX MUSTERMANN DE00500000000000000001 MUSTDEFFXXX Sparplan;";
const PAYOUT =
  "17.11.2026;17.11.2026;-100,00;;gebucht;Max Mustermann DE00500000000000000001 MUSTDEFFXXX Auszahlung auf Referenzkonto 1abc;DE00500000000000000001";

describe("depotBookingOf reads back what the depot import writes", () => {
  it.each([
    [
      "an order purchase",
      order("1", "Kauf", "MUSTER AG", "DE000TEST0A1", "10", "-250,00"),
      {
        kind: "purchase",
        name: "MUSTER AG",
        isin: "DE000TEST0A1",
        qtyMicro: 10_000_000,
      },
    ],
    [
      "an order sale",
      order("2", "Verkauf", "MUSTER AG", "DE000TEST0A1", "5", "130,00"),
      {
        kind: "sale",
        name: "MUSTER AG",
        isin: "DE000TEST0A1",
        qtyMicro: 5_000_000,
      },
    ],
    [
      "a fraction purchase",
      fraction("Kauf", "MUSTER WELT ETF", "IE00TEST0B22", "1,524", "-49,99"),
      {
        kind: "purchase",
        name: "MUSTER WELT ETF",
        isin: "IE00TEST0B22",
        qtyMicro: 1_524_000,
      },
    ],
    [
      "a fraction sale",
      fraction("Verkauf", "MUSTER WELT ETF", "IE00TEST0B22", "0,5", "20,00"),
      {
        kind: "sale",
        name: "MUSTER WELT ETF",
        isin: "IE00TEST0B22",
        qtyMicro: 500_000,
      },
    ],
    [
      "a purchase settlement",
      settlement("Kauf", "MUSTER AG", "DE000TEST0A1", "10", "0,35"),
      {
        kind: "settlement",
        name: "MUSTER AG",
        isin: "DE000TEST0A1",
        qtyMicro: 10_000_000,
      },
    ],
    [
      "a sale settlement",
      settlement("Verkauf", "MUSTER AG", "DE000TEST0A1", "5", "0,20"),
      {
        kind: "settlement",
        name: "MUSTER AG",
        isin: "DE000TEST0A1",
        qtyMicro: 5_000_000,
      },
    ],
    [
      "a dividend",
      dividend("MUSTER AG", "DE000TEST0A1", "1.000", "12,50"),
      {
        kind: "dividend",
        name: "MUSTER AG",
        isin: "DE000TEST0A1",
        qtyMicro: 1_000_000_000,
      },
    ],
    ["a deposit", DEPOSIT, { kind: "deposit", name: null, isin: null, qtyMicro: null }],
    ["a payout", PAYOUT, { kind: "payout", name: null, isin: null, qtyMicro: null }],
    [
      "a bare Steuerausgleich",
      "13.11.2026;13.11.2026;3,17;;gebucht;Steuerausgleich;",
      { kind: "taxRefund", name: null, isin: null, qtyMicro: null },
    ],
    [
      "a Steuerausgleich with text",
      "13.11.2026;13.11.2026;1,05;;gebucht;Steuerausgleich: 10 MUSTER;",
      { kind: "taxRefund", name: null, isin: null, qtyMicro: null },
    ],
    [
      "a text of no known kind",
      "20.11.2026;20.11.2026;-1,00;;gebucht;Depotgebühr 2026;",
      { kind: "other", name: null, isin: null, qtyMicro: null },
    ],
  ])("%s", (_, row, expected) => {
    const [tx] = parseRows([row]);
    expect(depotBookingOf(tx!)).toEqual(expected);
  });

  it("formats and parses back a quantity with thousands dots", () => {
    const tx = {
      desc: depotOrderDesc("Kauf", "MUSTER AG"),
      _remit: `${depotHoldingText("DE000TEST0A1", "1.234,5")} · Order 7`,
      _addl: DEPOT_TRADE_MARKER,
      _payMethod: "Depot",
    };
    expect(depotBookingOf(tx)).toMatchObject({
      kind: "purchase",
      isin: "DE000TEST0A1",
      qtyMicro: 1_234_500_000,
    });
  });

  it("reads no booking from a row of another account, and no trade without the marker", () => {
    expect(depotBookingOf({ desc: "Kauf MUSTER AG", _payMethod: "Lastschrift" })).toBeNull();
    expect(depotBookingOf({ desc: "Kauf MUSTER AG", _payMethod: "Depot" })?.kind).toBe("other");
  });

  it("keeps the kind and gives no ISIN when the _remit is damaged", () => {
    const [tx] = parseRows([order("1", "Kauf", "MUSTER AG", "DE000TEST0A1", "10", "-250,00")]);
    expect(depotBookingOf({ ...tx!, _remit: "ISIN DE000TEST0A1 · zehn Stück" })).toEqual({
      kind: "purchase",
      name: "MUSTER AG",
      isin: null,
      qtyMicro: null,
    });
  });
});

const position = (isin: string, name: string, qty: number, costCents: number): DepotPosition => ({
  isin,
  name,
  wkn: "",
  kind: "AKTIE",
  qtyMicro: qty * 1_000_000,
  costCents,
  priceE4: 100_000,
  priceDate: "2026-11-20",
});

describe("buildDepotStats: one ISIN per reconciliation rule", () => {
  const snapshot: DepotPositionsDoc = {
    asOf: "2026-11-20",
    positions: [
      position("DE000TEST0A1", "A MATCHES AG", 10, 25_100),
      position("DE000TEST0B9", "B DIFFERS AG", 12, 30_000),
      position("DE000TEST0C7", "C DIVIDEND AG", 3, 9_000),
      position("DE000TEST0D5", "D NOTHING AG", 5, 5_000),
      position("DE000TEST0G3", "G SOLD AG", 5, 12_500),
    ],
  };
  const rows: Transaction[] = [
    ...parseRows([
      // matches, no sale: Kaufwert 251,00 € against 250,00 € paid.
      order("1", "Kauf", "A MATCHES AG", "DE000TEST0A1", "10", "-250,00"),
      // A settlement names 10 shares and changes no ordered quantity.
      settlement("Kauf", "A MATCHES AG", "DE000TEST0A1", "10", "0,35"),
      // differs: 10 bought, 12 held.
      order("2", "Kauf", "B DIFFERS AG", "DE000TEST0B9", "10", "-240,00"),
      // noOrders with a dividend row, which names 3 shares.
      dividend("C DIVIDEND AG", "DE000TEST0C7", "3", "4,50", "15.10.2025"),
      dividend("C DIVIDEND AG", "DE000TEST0C7", "3", "5,00"),
      // bookedOnly with purchases (order and fraction order).
      order("3", "Kauf", "E GONE AG", "IE00TEST0E11", "4", "-80,00"),
      fraction("Kauf", "E GONE AG", "IE00TEST0E11", "0,25", "-5,00"),
      // bookedOnly with a settlement only.
      settlement("Kauf", "F SETTLED AG", "LU00TEST0F12", "2", "0,10"),
      // matches after a sale: 10 bought, 5 sold, 5 held.
      order("4", "Kauf", "G SOLD AG", "DE000TEST0G3", "10", "-250,00"),
      order("5", "Verkauf", "G SOLD AG", "DE000TEST0G3", "5", "130,00", "10.11.2026"),
      DEPOSIT,
      PAYOUT,
      "20.11.2026;20.11.2026;-1,00;;gebucht;Depotgebühr 2026;",
    ]),
  ];
  // A security row whose _remit was damaged (for example edited by hand).
  const damaged: Transaction = {
    ...parseRows([order("6", "Kauf", "H DAMAGED AG", "DE000TEST0H1", "1", "-10,00")])[0]!,
    txId: "depot_damaged",
    _remit: "ISIN ? · ? Stück",
  };
  const stats = buildDepotStats(snapshot, {}, [...rows, damaged]);
  const pos = (isin: string) => stats.positions.find((p) => p.isin === isin)!;

  it("gives each held ISIN its status and ordered quantity", () => {
    expect(pos("DE000TEST0A1")).toMatchObject({
      reconciliation: "matches",
      orderedQtyMicro: 10_000_000,
    });
    expect(pos("DE000TEST0B9")).toMatchObject({
      reconciliation: "differs",
      orderedQtyMicro: 10_000_000,
    });
    expect(pos("DE000TEST0C7")).toMatchObject({
      reconciliation: "noOrders",
      orderedQtyMicro: 0,
      dividendsCents: 950,
    });
    expect(pos("DE000TEST0D5")).toMatchObject({
      reconciliation: "noOrders",
      orderedQtyMicro: 0,
      bookings: [],
    });
    expect(pos("DE000TEST0G3")).toMatchObject({
      reconciliation: "matches",
      orderedQtyMicro: 5_000_000,
    });
  });

  it("lists the securities with bookings and no position as bookedOnly", () => {
    expect(stats.bookedOnly).toEqual([
      {
        isin: "IE00TEST0E11",
        name: "E GONE AG",
        reconciliation: "bookedOnly",
        orderedQtyMicro: 4_250_000,
        cashPaidCents: 8_500,
        dividendsCents: 0,
        bookings: [
          expect.objectContaining({
            kind: "purchase",
            qtyMicro: 4_000_000,
            amountCents: -8_000,
          }),
          expect.objectContaining({
            kind: "purchase",
            qtyMicro: 250_000,
            amountCents: -500,
          }),
        ],
      },
      {
        isin: "LU00TEST0F12",
        name: "F SETTLED AG",
        reconciliation: "bookedOnly",
        orderedQtyMicro: 0,
        cashPaidCents: 0,
        dividendsCents: 0,
        bookings: [expect.objectContaining({ kind: "settlement", amountCents: 10 })],
      },
    ]);
  });

  it("shows the Kaufwert difference for an unsold matches position only", () => {
    expect(pos("DE000TEST0A1")).toMatchObject({
      cashPaidCents: 25_000,
      costDiffCents: 100,
    });
    expect(pos("DE000TEST0G3")).toMatchObject({
      cashPaidCents: 25_000,
      costDiffCents: null,
    });
    expect(pos("DE000TEST0B9").costDiffCents).toBeNull();
    expect(pos("DE000TEST0C7").costDiffCents).toBeNull();
  });

  it("adds dividends per year and to the Erfolg", () => {
    const c = pos("DE000TEST0C7");
    expect(c.dividendsByYear).toEqual([
      { year: "2025", cents: 450 },
      { year: "2026", cents: 500 },
    ]);
    // 3 × 10,00 € = 30,00 € against 90,00 €: −60,00 €, plus 9,50 € dividends.
    expect(c.gainWithDividendsCents).toBe(-6_000 + 950);
  });

  it("lists a damaged row under Nicht zugeordnet and a row of no known kind under Sonstige", () => {
    expect(stats.unassigned).toEqual([
      expect.objectContaining({
        txId: "depot_damaged",
        kind: "purchase",
        desc: "Kauf H DAMAGED AG",
        amountCents: -1_000,
      }),
    ]);
    const y2026 = stats.cashFlows.find((y) => y.year === "2026")!;
    expect(y2026.otherCents).toBe(-100);
    // The damaged purchase still counts as a purchase in the cash flows.
    expect(y2026.purchasesCents).toBe(-25_000 - 24_000 - 8_000 - 500 - 25_000 - 1_000);
  });

  it("adds every depot row to Saldo laut Buchungen and to its year", () => {
    const all = [...rows, damaged].reduce((s, t) => s + t.amountCents, 0);
    expect(stats.cashBalanceCents).toBe(all);
    expect(stats.cashFlows.reduce((s, y) => s + y.totalCents, 0)).toBe(all);
    expect(stats.bookingCount).toBe(rows.length + 1);
  });
});

describe("Depot bookings over HTTP with the invented cash and holdings fixtures", () => {
  let tmpDir: string;
  let server: Server;
  let base: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 25, 12, 0, 0));
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-depot-bookings-"));
    vi.resetModules();
    const { setLedgerDataRoot } = await import("../server/core/ledgerDataRoot.ts");
    setLedgerDataRoot(tmpDir);
    // The imported cash rows, written as the import commit would.
    const { writeTxMonth } = await import("../server/ledger/tx.ts");
    const byMonth = new Map<string, Transaction[]>();
    for (const tx of cashFixture()) {
      const m = tx.date.slice(0, 7);
      byMonth.set(m, [...(byMonth.get(m) ?? []), tx]);
    }
    for (const [m, txs] of byMonth) writeTxMonth(m, txs);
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
      body: fs.readFileSync(join(DIR, "depot-holdings.csv")),
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const stats = async () => (await (await fetch(`${base}/api/stats/depot`)).json()) as DepotStats;

  it("lists exactly the ISIN's bookings and its dividends equal the ledger rows", async () => {
    const muster = (await stats()).positions.find((p) => p.isin === "DE000TEST0A1")!;
    expect(muster.bookings.map((b) => [b.date, b.kind, b.qtyMicro, b.amountCents])).toEqual([
      ["2026-10-02", "purchase", 10_000_000, -25_000],
      ["2026-10-06", "settlement", 10_000_000, 35],
      ["2026-10-15", "dividend", 10_000_000, 1_250],
      ["2026-11-10", "sale", 5_000_000, 13_000],
      ["2026-11-12", "settlement", 5_000_000, 20],
    ]);
    const ledgerDividends = cashFixture()
      .filter((t) => t.desc.startsWith("Dividende ") && t._remit?.includes("DE000TEST0A1"))
      .reduce((s, t) => s + t.amountCents, 0);
    expect(muster.dividendsCents).toBe(ledgerDividends);
    // 10 bought, 5 sold; the snapshot holds 10.
    expect(muster).toMatchObject({
      reconciliation: "differs",
      orderedQtyMicro: 5_000_000,
      costDiffCents: null,
    });
  });

  it("lists the fixture's ETF that the snapshot does not hold under bookedOnly", async () => {
    const { bookedOnly, positions } = await stats();
    expect(bookedOnly.map((b) => [b.isin, b.orderedQtyMicro, b.cashPaidCents])).toEqual([
      ["IE00TEST0B22", 33_048_000, 114_998],
    ]);
    expect(positions.find((p) => p.isin === "DE000TEST0B9")).toMatchObject({
      reconciliation: "noOrders",
      bookings: [],
    });
  });

  it("answers Saldo laut Buchungen as the hand-computed sum of the cash fixture", async () => {
    const s = await stats();
    // +500,00 +1.200,00 −250,00 −49,99 −49,99 −1.050,00 +130,00 +0,35 +0,20
    // +12,50 +3,17 +1,05 −100,00 −50,00 = 297,29 €.
    expect(s.cashBalanceCents).toBe(29_729);
    expect(s.bookingCount).toBe(14);
    expect(s.cashFlows).toEqual([
      {
        year: "2026",
        depositsCents: 170_000,
        payoutsCents: -15_000,
        purchasesCents: -139_998,
        salesCents: 13_000,
        settlementsCents: 55,
        dividendsCents: 1_250,
        taxRefundsCents: 422,
        otherCents: 0,
        totalCents: 29_729,
      },
    ]);
    expect(s.totals).toMatchObject({
      cashPaidCents: 139_998,
      dividendsCents: 1_250,
    });
    expect(s.unassigned).toEqual([]);
  });

  it("writes no tx_ or meta_ file on any depot request", async () => {
    const snapshotOf = () =>
      Object.fromEntries(
        fs
          .readdirSync(tmpDir)
          .filter((f) => /^(tx|meta)_/.test(f))
          .map((f) => [f, fs.readFileSync(path.join(tmpDir, f), "utf8")]),
      );
    const before = snapshotOf();
    await stats();
    await fetch(`${base}/api/depot/prices/DE000TEST0A1`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ price: "30", date: "2026-11-24" }),
    });
    await fetch(`${base}/api/depot/prices/DE000TEST0A1`, { method: "DELETE" });
    await fetch(`${base}/api/depot/positions`, {
      method: "PUT",
      headers: { "Content-Type": "text/csv" },
      body: fs.readFileSync(join(DIR, "depot-holdings.csv")),
    });
    expect(snapshotOf()).toEqual(before);
  });
});
