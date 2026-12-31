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
import type { DepotStats, DepotWatchlistUploadResponse } from "../shared/ledger/depot.ts";
import {
  DEPOT_WATCHLIST_HEADER,
  parseDepotWatchlistCsv,
} from "../server/ledger/depotWatchlistParser.ts";

/**
 * Depot slice 6 „Watchlist“ (ADR-0023). The securities are the invented ones
 * of `fixtures/real-world/depot-watchlist.csv`: BEOBACHTET AG is watched and
 * not held, MUSTER AG is watched and held, MUSTER INDEX has no ISIN, and
 * OHNE EINSTAND ETF has no Einstandskurs.
 */

const DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures/real-world");
const watchlistBytes = () => fs.readFileSync(join(DIR, "depot-watchlist.csv"));
const HEADER = DEPOT_WATCHLIST_HEADER.join(";");
const row = (isin: string, price = "42,50", date = "21.11.2026") =>
  `NAME;${isin};AKTIE;40,00;${price};0,00;0,00;0,00;0,00;17:30:00;${date};`;

describe("parseDepotWatchlistCsv", () => {
  it("stores the ISIN rows sorted, skips and counts the others", () => {
    const { doc, skipped } = parseDepotWatchlistCsv(new TextDecoder().decode(watchlistBytes()));
    expect(skipped).toBe(1);
    expect(doc).toEqual({
      asOf: "2026-11-21",
      securities: [
        {
          isin: "DE000TEST0A1",
          name: "MUSTER AG",
          kind: "AKTIE",
          refPriceE4: 250_000,
          priceE4: 276_000,
          priceDate: "2026-11-21",
        },
        {
          isin: "DE000TEST0E3",
          name: "BEOBACHTET AG",
          kind: "AKTIE",
          refPriceE4: 400_000,
          priceE4: 425_000,
          priceDate: "2026-11-21",
        },
        {
          isin: "IE00TEST0E40",
          name: "OHNE EINSTAND ETF",
          kind: "ETF",
          refPriceE4: null,
          priceE4: 81_234,
          priceDate: "2026-11-20",
        },
      ],
    });
  });

  it.each([
    ["another header", "Name;ISIN\nX;DE000TEST0E3", "Unbekanntes Dateiformat"],
    ["a row with a missing field", `${HEADER}\nX;DE000TEST0E3;AKTIE`, "Zeile 2"],
    [
      "a duplicate ISIN",
      `${HEADER}\n${row("DE000TEST0E3")}\n${row("DE000TEST0E3")}`,
      "Zeile 3 der Beobachtungsliste: ISIN steht doppelt",
    ],
    [
      "a price with 5 decimals",
      `${HEADER}\n${row("DE000TEST0E3", "1,23456")}`,
      "Zeile 2 der Beobachtungsliste: Kurs nicht lesbar",
    ],
    ["no row with an ISIN", `${HEADER}\n${row("MUSTERX")}`, "kein Wertpapier mit ISIN"],
  ])("refuses %s, naming the line and never the content", (_, text, msg) => {
    expect(() => parseDepotWatchlistCsv(text)).toThrow(msg);
    try {
      parseDepotWatchlistCsv(text);
    } catch (e) {
      expect((e as Error).message).not.toContain("NAME");
    }
  });
});

describe("the watchlist over HTTP", () => {
  let tmpDir: string;
  let server: Server;
  let base: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 25, 12, 0, 0));
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-depot-watch-"));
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

  const uploadWatchlist = async (body: Uint8Array<ArrayBuffer> | string) => {
    const res = await fetch(`${base}/api/depot/watchlist`, {
      method: "PUT",
      headers: { "Content-Type": "text/csv" },
      body,
    });
    return { status: res.status, body: await res.json() };
  };
  const stats = async () => (await (await fetch(`${base}/api/stats/depot`)).json()) as DepotStats;
  const putPrice = async (isin: string, price: string, date: string) => {
    const res = await fetch(`${base}/api/depot/prices/${isin}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ price, date }),
    });
    return { status: res.status, body: await res.json() };
  };
  const whatIf = async (params: Record<string, string>) => {
    const res = await fetch(`${base}/api/stats/depot/what-if?${new URLSearchParams(params)}`);
    return { status: res.status, body: await res.json() };
  };

  it("replaces the watchlist whole and answers count and skipped rows", async () => {
    const first = await uploadWatchlist(watchlistBytes());
    expect(first).toEqual({
      status: 200,
      body: {
        count: 3,
        skipped: 1,
        asOf: "2026-11-21",
        previousAsOf: null,
        removedPrices: 0,
      } satisfies DepotWatchlistUploadResponse,
    });
    const second = await uploadWatchlist(
      `${HEADER}\n${row("DE000TEST0E3", "43,00", "22.11.2026")}\n`,
    );
    expect(second.body).toMatchObject({
      count: 1,
      previousAsOf: "2026-11-21",
    });
    const s = await stats();
    expect(s.watchAsOf).toBe("2026-11-22");
    expect(s.watched.map((w) => w.isin)).toEqual(["DE000TEST0E3"]);
  });

  it("shows each watched security at its effective price with the change since Einstandskurs", async () => {
    await uploadWatchlist(watchlistBytes());
    const s = await stats();
    expect(s.watched.map((w) => [w.name, w.held, w.priceE4, w.changePct])).toEqual([
      // (42,50 − 40,00) ÷ 40,00 = 6,25 %
      ["BEOBACHTET AG", false, 425_000, 6.25],
      // Held: the position's Kurs 27,50 € of the snapshot, not the list's
      // 27,60 €. (27,50 − 25,00) ÷ 25,00 = 10 %.
      ["MUSTER AG", true, 275_000, 10],
      ["OHNE EINSTAND ETF", false, 81_234, null],
    ]);
  });

  it("accepts a price for a watched security that is not held, and refuses an older one", async () => {
    await uploadWatchlist(watchlistBytes());
    expect(await putPrice("DE000TEST0E3", "44", "2026-11-24")).toEqual({
      status: 200,
      body: { isin: "DE000TEST0E3", priceE4: 440_000, date: "2026-11-24" },
    });
    const w = (await stats()).watched.find((x) => x.isin === "DE000TEST0E3")!;
    // (44,00 − 40,00) ÷ 40,00 = 10 %
    expect([w.priceE4, w.priceSource, w.changePct]).toEqual([440_000, "manual", 10]);
    expect(await putPrice("DE000TEST0E3", "44", "2026-11-20")).toEqual({
      status: 400,
      body: {
        error:
          "Die Bank hat einen neueren Kurs vom 21.11.2026 — bitte ein Datum ab diesem Tag wählen",
      },
    });
    expect((await putPrice("DE000TEST0F1", "44", "2026-11-24")).status).toBe(404);
  });

  it("removes a watched security's entered price that a newer watchlist supersedes", async () => {
    await uploadWatchlist(watchlistBytes());
    await putPrice("DE000TEST0E3", "44", "2026-11-22");
    const next = await uploadWatchlist(
      `${HEADER}\n${row("DE000TEST0E3", "45,00", "22.11.2026")}\n`,
    );
    expect(next.body).toMatchObject({ removedPrices: 1 });
    const w = (await stats()).watched[0]!;
    expect([w.priceE4, w.priceSource]).toEqual([450_000, "snapshot"]);
  });

  it("computes a first purchase of a watched security, and no sale of it", async () => {
    await uploadWatchlist(watchlistBytes());
    // 2 × 42,50 € = 85,00 €, plus 1,00 € fee = 86,00 €; 86,00 € ÷ 2 = 43,00 €.
    expect(
      await whatIf({
        isin: "DE000TEST0E3",
        side: "buy",
        qty: "2",
        price: "42,50",
        fee: "1,00",
      }),
    ).toMatchObject({
      status: 200,
      body: {
        tradeValueCents: 8_500,
        cashCents: 8_600,
        qtyAfterMicro: 2_000_000,
        costAfterCents: 8_600,
        avgPriceAfterE4: 430_000,
      },
    });
    expect(
      await whatIf({
        isin: "DE000TEST0E3",
        side: "sell",
        qty: "1",
        price: "42,50",
      }),
    ).toEqual({
      status: 404,
      body: { error: "Dieses Wertpapier ist nicht im Depotbestand" },
    });
    expect(
      (
        await whatIf({
          isin: "DE000TEST0F1",
          side: "buy",
          qty: "1",
          price: "1",
        })
      ).status,
    ).toBe(404);
  });

  it("refuses a bad file with 422 and keeps the stored watchlist", async () => {
    await uploadWatchlist(watchlistBytes());
    const bad = await uploadWatchlist(`${HEADER}\nX;DE000TEST0E3;AKTIE\n`);
    expect(bad.status).toBe(422);
    expect((await stats()).watched).toHaveLength(3);
  });

  it("sends the watchlist export from the Import view to the Depot view", async () => {
    const res = await fetch(`${base}/api/import/parse`, {
      method: "POST",
      headers: { "Content-Type": "text/csv" },
      body: watchlistBytes(),
    });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe(
      "Das ist die Beobachtungsliste des Depots. Bitte in der Ansicht Depot hochladen.",
    );
  });
});
