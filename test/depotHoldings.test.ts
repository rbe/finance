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
  avgPriceE4,
  fmtPriceE4,
  fmtQtyMicro,
  gainPct,
  parseGermanPriceToE4,
  parseGermanQtyToMicro,
  valueCents,
  type DepotPositionsUploadResponse,
  type DepotStats,
} from "../shared/ledger/depot.ts";
import {
  DEPOT_HOLDINGS_HEADER,
  DepotHoldingsParseError,
  isDepotHoldingsCsv,
  parseDepotHoldingsCsv,
} from "../server/ledger/depotHoldingsParser.ts";

/**
 * Depot slice 1, „Bestand sehen“ (ADR-0023).
 * `fixtures/real-world/depot-holdings.csv` is synthetic (invented securities,
 * quantities and prices) but has the export's exact shape: UTF-8 with BOM, LF,
 * unquoted fields. Three positions: a whole quantity, a fractional one, and
 * one whose value is an exact half cent.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(here, "fixtures/real-world/depot-holdings.csv");
const fixtureBytes = () => fs.readFileSync(FIXTURE);
const HEADER = DEPOT_HOLDINGS_HEADER.join(";");
const row = (fields: string[]) => fields.join(";");
const MUSTER = [
  "MUSTER AG",
  "DE000TEST0A1",
  "TEST0A",
  "AKTIE",
  "10",
  "10",
  "25,00",
  "250,00",
  "27,50",
  "17:35:02",
  "20.11.2026",
  "275,00",
  "10,00",
  "25,00",
  "",
];

describe("depot units: strict parsers that never round", () => {
  it("reads a quantity into millionths of a share", () => {
    expect(parseGermanQtyToMicro("10")).toBe(10_000_000);
    expect(parseGermanQtyToMicro("12,345")).toBe(12_345_000);
    expect(parseGermanQtyToMicro("1.000,5")).toBe(1_000_500_000);
    expect(parseGermanQtyToMicro("0,123456")).toBe(123_456);
  });

  it("refuses a quantity with more than 6 decimals, a sign or other text", () => {
    for (const bad of ["0,1234567", "-1", "+1", "1.5", "1,", "", "abc", "1 0"])
      expect(parseGermanQtyToMicro(bad)).toBeNull();
  });

  it("reads a price into ten-thousandths of a euro, at most 4 decimals", () => {
    expect(parseGermanPriceToE4("27,5")).toBe(275_000);
    expect(parseGermanPriceToE4("12,3456")).toBe(123_456);
    expect(parseGermanPriceToE4("1.234,5678")).toBe(12_345_678);
    expect(parseGermanPriceToE4("12,34567")).toBeNull();
    expect(parseGermanPriceToE4("-1,00")).toBeNull();
  });

  it("values a position in cents, rounding an exact half cent away from zero", () => {
    // 10 × 27,50 € = 275,00 €.
    expect(valueCents(10_000_000, 275_000)).toBe(27_500);
    // 1 × 2,005 € = 200,5 ct → 201 ct.
    expect(valueCents(1_000_000, 20_050)).toBe(201);
    // 12,345 × 101,2345 € = 1 249,7399025 € → 124 974 ct.
    expect(valueCents(12_345_000, 1_012_345)).toBe(124_974);
  });

  it("stays exact where the product of the units passes 2^53", () => {
    // 1 000 000 shares × 9 999,9999 € = 9 999 999 900,00 €; the raw product
    // 1e12 × 99 999 999 is about 1e20.
    expect(valueCents(1_000_000_000_000, 99_999_999)).toBe(999_999_990_000);
  });

  it("derives the average price and the percentage once, from integers", () => {
    expect(avgPriceE4(25_000, 10_000_000)).toBe(250_000);
    expect(avgPriceE4(1, 0)).toBeNull();
    expect(gainPct(2_500, 25_000)).toBe(10);
    expect(gainPct(1, 0)).toBeNull();
  });

  it("formats quantities and prices without arithmetic on the figure", () => {
    expect(fmtQtyMicro(12_345_000)).toBe("12,345");
    expect(fmtQtyMicro(1_000_000_000)).toBe("1.000");
    expect(fmtPriceE4(275_000)).toBe("27,50\u00a0€");
    expect(fmtPriceE4(1_012_345)).toBe("101,2345\u00a0€");
  });
});

describe("parseDepotHoldingsCsv", () => {
  it("recognises the export by its exact header, BOM or not", () => {
    const text = fixtureBytes().toString("utf8");
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(isDepotHoldingsCsv(text)).toBe(true);
    expect(isDepotHoldingsCsv(text.slice(1))).toBe(true);
    expect(isDepotHoldingsCsv(HEADER.replace("Kurs;", "Preis;"))).toBe(false);
  });

  it("stores the newest Kursdatum as asOf and the positions sorted by ISIN", () => {
    const doc = parseDepotHoldingsCsv(fixtureBytes().toString("utf8"));
    expect(doc.asOf).toBe("2026-11-21");
    expect(doc.positions.map((p) => p.isin)).toEqual([
      "DE000TEST0A1",
      "DE000TEST0B9",
      "DE000TEST0C7",
    ]);
    expect(doc.positions[1]).toEqual({
      isin: "DE000TEST0B9",
      name: "BEISPIEL WELT ETF",
      wkn: "TEST0B",
      kind: "ETF",
      qtyMicro: 12_345_000,
      costCents: 123_456,
      priceE4: 1_012_345,
      priceDate: "2026-11-21",
    });
  });

  it.each([
    ["a short row", row(MUSTER.slice(0, 14)), "falsche Anzahl Felder"],
    ["a stray semicolon", row([...MUSTER, "x"]), "falsche Anzahl Felder"],
    ["a quantity with 7 decimals", row(MUSTER.with(4, "1,1234567")), "Anzahl"],
    ["a price with 5 decimals", row(MUSTER.with(8, "27,50001")), "Kurs"],
    ["a Kaufwert with one decimal", row(MUSTER.with(7, "250,0")), "Kaufwert"],
    ["an impossible date", row(MUSTER.with(10, "31.02.2026")), "Kursdatum"],
    ["no ISIN", row(MUSTER.with(1, "MUSTER")), "ISIN"],
  ])("refuses %s, naming the line and no content", (_, line, what) => {
    const parse = () => parseDepotHoldingsCsv(`${HEADER}\n${line}\n`);
    expect(parse).toThrow(DepotHoldingsParseError);
    expect(parse).toThrow(`Zeile 2 des Depotbestands: `);
    expect(parse).toThrow(what);
    try {
      parse();
    } catch (e) {
      expect((e as Error).message).not.toContain("MUSTER");
      expect((e as Error).message).not.toContain("DE000TEST0A1");
    }
  });

  it("refuses a duplicate ISIN and a file without positions", () => {
    expect(() => parseDepotHoldingsCsv(`${HEADER}\n${row(MUSTER)}\n${row(MUSTER)}\n`)).toThrow(
      "Zeile 3 des Depotbestands: ISIN steht doppelt",
    );
    expect(() => parseDepotHoldingsCsv(`${HEADER}\n`)).toThrow("keine Position");
  });
});

describe("Depot over HTTP: PUT /api/depot/positions, GET /api/stats/depot", () => {
  let tmpDir: string;
  let server: Server;
  let base: string;
  const snapshotFile = () => path.join(tmpDir, "fdv2_depot_positions.json");

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-depot-"));
    vi.resetModules();
    const { setLedgerDataRoot } = await import("../server/core/ledgerDataRoot.ts");
    setLedgerDataRoot(tmpDir);
    const { depotRouter } = await import("../server/ledger/depotRoutes.ts");
    const { statsRouter } = await import("../server/ledger/statsRoutes.ts");
    const { importRouter } = await import("../server/ledger/importRoutes.ts");
    const { apiErrorHandler } = await import("../server/core/errorHandler.ts");
    const app = express();
    app.use(express.json());
    app.use("/api/depot", depotRouter);
    app.use("/api/stats", statsRouter);
    app.use("/api/import", importRouter);
    app.use(apiErrorHandler);
    server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const upload = (body: Uint8Array<ArrayBuffer> | string) =>
    fetch(`${base}/api/depot/positions`, {
      method: "PUT",
      headers: { "Content-Type": "text/csv" },
      body,
    });
  const stats = async () => {
    const res = await fetch(`${base}/api/stats/depot`);
    return { status: res.status, body: (await res.json()) as DepotStats };
  };

  it("answers an empty depot, not an error, before the first upload", async () => {
    const { status, body } = await stats();
    expect(status).toBe(200);
    expect(body).toEqual({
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
    });
  });

  it("uploads the fixture and answers hand-computed cents", async () => {
    const res = await upload(fixtureBytes());
    expect(res.status).toBe(200);
    expect((await res.json()) as DepotPositionsUploadResponse).toEqual({
      count: 3,
      asOf: "2026-11-21",
      previousAsOf: null,
      removedPrices: 0,
    });

    const { body } = await stats();
    expect(body.asOf).toBe("2026-11-21");
    // Sorted by name for the view.
    expect(body.positions.map((p) => p.name)).toEqual([
      "BEISPIEL WELT ETF",
      "MUSTER AG",
      "MUSTER KLEINWERT AG",
    ]);
    const [etf, muster, klein] = body.positions;
    // 10 × 27,50 € against a Kaufwert of 250,00 €: +25,00 € (+10 %).
    expect(muster).toMatchObject({
      qtyMicro: 10_000_000,
      costCents: 25_000,
      avgPriceE4: 250_000,
      priceE4: 275_000,
      priceDate: "2026-11-20",
      priceSource: "snapshot",
      valueCents: 27_500,
      gainCents: 2_500,
      gainPct: 10,
    });
    // Fractional: 12,345 × 101,2345 € = 1 249,7399025 € → 1 249,74 €.
    expect(etf).toMatchObject({
      qtyMicro: 12_345_000,
      costCents: 123_456,
      valueCents: 124_974,
      gainCents: 1_518,
      gainPct: 1.23,
    });
    // Exact half cent: 1 × 2,005 € = 200,5 ct → 201 ct, away from zero. The
    // bank's own Wert column says 2,00 €.
    expect(klein).toMatchObject({ valueCents: 201, gainCents: 1 });
    expect(body.totals).toEqual({
      costCents: 148_656,
      valueCents: 152_675,
      gainCents: 4_019,
      gainPct: 2.7,
      oldestPriceDate: "2026-11-19",
      // No depot rows in the ledger in this test.
      cashPaidCents: 0,
      dividendsCents: 0,
    });
  });

  it("changes no byte on disk when the same file is uploaded twice", async () => {
    await upload(fixtureBytes());
    const first = fs.readFileSync(snapshotFile());
    const res = await upload(fixtureBytes());
    expect(res.status).toBe(200);
    expect(((await res.json()) as DepotPositionsUploadResponse).previousAsOf).toBe("2026-11-21");
    expect(fs.readFileSync(snapshotFile()).equals(first)).toBe(true);
  });

  it.each([
    ["a wrong header", `${HEADER.replace("Kurs;", "Preis;")}\n${row(MUSTER)}\n`],
    ["a short row", `${HEADER}\n${row(MUSTER.slice(0, 10))}\n`],
    ["a duplicate ISIN", `${HEADER}\n${row(MUSTER)}\n${row(MUSTER)}\n`],
  ])("answers 422 for %s without row content and keeps the snapshot", async (_, csv) => {
    await upload(fixtureBytes());
    const before = fs.readFileSync(snapshotFile());
    const res = await upload(csv);
    expect(res.status).toBe(422);
    const { error } = (await res.json()) as { error: string };
    for (const leaked of ["MUSTER", "DE000TEST0A1", "250,00", "27,50"])
      expect(error).not.toContain(leaked);
    expect(fs.readFileSync(snapshotFile()).equals(before)).toBe(true);
  });

  it("answers 400 for an empty body", async () => {
    expect((await upload("")).status).toBe(400);
  });

  it("reports a stored snapshot of the wrong shape as unreadable, not empty", async () => {
    fs.writeFileSync(snapshotFile(), JSON.stringify({ positions: "x" }));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await fetch(`${base}/api/stats/depot`);
    errorSpy.mockRestore();
    expect(res.status).toBe(500);
    const { error } = (await res.json()) as { error: string };
    expect(error).toContain("fdv2_depot_positions.json");
  });

  it("sends the holdings export from the Import view to the Depot view", async () => {
    const res = await fetch(`${base}/api/import/parse`, {
      method: "POST",
      headers: { "Content-Type": "text/csv" },
      body: fixtureBytes(),
    });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe(
      "Das ist der Depotbestand. Bitte in der Ansicht Depot hochladen.",
    );
  });
});
