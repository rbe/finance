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
  depotPricesAfterUpload,
  effectiveDepotPrice,
  isDepotPricesDoc,
  type DepotPositionsDoc,
  type DepotPositionsUploadResponse,
  type DepotPriceResponse,
  type DepotStats,
} from "../shared/ledger/depot.ts";
import { DEPOT_HOLDINGS_HEADER } from "../server/ledger/depotHoldingsParser.ts";

/**
 * Depot slice 2, „Kurse eingeben“ (ADR-0023). The owner's entered prices live
 * in `finance/fdv2_depot_prices.json`; a snapshot upload removes every entry
 * dated on or before the new Kursdatum of its ISIN. Fixture and rows are
 * invented (see `depotHoldings.test.ts`). MUSTER AG: 10 shares, Kaufwert
 * 250,00 €, Kurs 27,50 € on 2026-11-20.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(here, "fixtures/real-world/depot-holdings.csv");
const fixtureBytes = () => fs.readFileSync(FIXTURE);
const HEADER = DEPOT_HOLDINGS_HEADER.join(";");
const MUSTER_ISIN = "DE000TEST0A1";

/** A one-position holdings export for MUSTER AG at `kurs` on `kursdatum` (dd.mm.yyyy). */
function musterCsv(kurs: string, kursdatum: string): string {
  const fields = [
    "MUSTER AG",
    MUSTER_ISIN,
    "TEST0A",
    "AKTIE",
    "10",
    "10",
    "25,00",
    "250,00",
    kurs,
    "17:35:02",
    kursdatum,
    "0,00",
    "0,00",
    "0,00",
    "",
  ];
  return `\ufeff${HEADER}\n${fields.join(";")}\n`;
}

describe("entered prices against the snapshot: pure rules", () => {
  const position = { priceE4: 275_000, priceDate: "2026-11-20" };

  it("uses an entry dated on or after the Kursdatum, else the snapshot", () => {
    expect(effectiveDepotPrice(position, undefined)).toEqual({
      priceE4: 275_000,
      priceDate: "2026-11-20",
      priceSource: "snapshot",
    });
    expect(effectiveDepotPrice(position, { priceE4: 300_000, date: "2026-11-20" })).toEqual({
      priceE4: 300_000,
      priceDate: "2026-11-20",
      priceSource: "manual",
    });
    expect(
      effectiveDepotPrice(position, { priceE4: 300_000, date: "2026-11-19" }).priceSource,
    ).toBe("snapshot");
  });

  it("removes on upload every entry dated on or before the new Kursdatum of its ISIN", () => {
    const snapshot: DepotPositionsDoc = {
      asOf: "2026-11-21",
      positions: [
        { ...pos("DE000TEST0A1"), priceDate: "2026-11-21" },
        { ...pos("DE000TEST0B9"), priceDate: "2026-11-21" },
        { ...pos("DE000TEST0C7"), priceDate: "2026-11-21" },
      ],
    };
    const kept = depotPricesAfterUpload(
      {
        DE000TEST0A1: { priceE4: 1, date: "2026-11-20" }, // older: removed
        DE000TEST0B9: { priceE4: 1, date: "2026-11-21" }, // same day: removed
        DE000TEST0C7: { priceE4: 1, date: "2026-11-22" }, // newer: kept
        DE000TEST0D5: { priceE4: 1, date: "2026-11-01" }, // not held: kept
      },
      snapshot,
    );
    expect(Object.keys(kept)).toEqual(["DE000TEST0C7", "DE000TEST0D5"]);
  });

  it("checks the shape of the stored prices", () => {
    expect(isDepotPricesDoc({})).toBe(true);
    expect(isDepotPricesDoc({ DE000TEST0A1: { priceE4: 1, date: "2026-11-20" } })).toBe(true);
    for (const bad of [
      [],
      null,
      { MUSTER: { priceE4: 1, date: "2026-11-20" } },
      { DE000TEST0A1: { priceE4: 1.5, date: "2026-11-20" } },
      { DE000TEST0A1: { priceE4: 0, date: "2026-11-20" } },
      { DE000TEST0A1: { priceE4: 1, date: "20.11.2026" } },
    ])
      expect(isDepotPricesDoc(bad)).toBe(false);
  });
});

function pos(isin: string) {
  return {
    isin,
    name: isin,
    wkn: "",
    kind: "AKTIE",
    qtyMicro: 1_000_000,
    costCents: 100,
    priceE4: 10_000,
    priceDate: "2026-11-20",
  };
}

describe("Depot prices over HTTP: PUT and DELETE /api/depot/prices/:isin", () => {
  let tmpDir: string;
  let server: Server;
  let base: string;
  const pricesFile = () => path.join(tmpDir, "fdv2_depot_prices.json");
  const snapshotFile = () => path.join(tmpDir, "fdv2_depot_positions.json");

  beforeEach(async () => {
    // "Today" is 2026-11-25 local time; only Date is faked, timers run.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 25, 12, 0, 0));
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-depot-prices-"));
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
  });

  afterEach(async () => {
    vi.useRealTimers();
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const upload = async (body: Uint8Array<ArrayBuffer> | string) => {
    const res = await fetch(`${base}/api/depot/positions`, {
      method: "PUT",
      headers: { "Content-Type": "text/csv" },
      body,
    });
    return {
      status: res.status,
      body: (await res.json()) as DepotPositionsUploadResponse,
    };
  };
  const putPrice = async (isin: string, price: string, date: string) => {
    const res = await fetch(`${base}/api/depot/prices/${isin}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ price, date }),
    });
    return {
      status: res.status,
      body: (await res.json()) as DepotPriceResponse & { error?: string },
    };
  };
  const deletePrice = (isin: string) =>
    fetch(`${base}/api/depot/prices/${isin}`, { method: "DELETE" });
  const muster = async () => {
    const res = await fetch(`${base}/api/stats/depot`);
    const body = (await res.json()) as DepotStats;
    return body.positions.find((p) => p.isin === MUSTER_ISIN)!;
  };

  it("values a position at an entered price newer than the snapshot, shown as manuell", async () => {
    await upload(fixtureBytes());
    const put = await putPrice(MUSTER_ISIN, "30", "2026-11-24");
    expect(put).toEqual({
      status: 200,
      body: { isin: MUSTER_ISIN, priceE4: 300_000, date: "2026-11-24" },
    });
    // 10 × 30,00 € = 300,00 € against a Kaufwert of 250,00 €: +50,00 € (+20 %).
    expect(await muster()).toMatchObject({
      priceE4: 300_000,
      priceDate: "2026-11-24",
      priceSource: "manual",
      snapshotPriceE4: 275_000,
      snapshotPriceDate: "2026-11-20",
      valueCents: 30_000,
      gainCents: 5_000,
      gainPct: 20,
    });
    const res = await fetch(`${base}/api/stats/depot`);
    const { totals } = (await res.json()) as DepotStats;
    // Fixture totals were 152 675 ct; MUSTER's value rises by 25,00 €.
    expect(totals.valueCents).toBe(155_175);
  });

  it("lets a later snapshot with a newer Kursdatum take over and remove the entry", async () => {
    await upload(fixtureBytes());
    await putPrice(MUSTER_ISIN, "30", "2026-11-24");
    const up = await upload(musterCsv("31,00", "25.11.2026"));
    expect(up.body.removedPrices).toBe(1);
    expect(await muster()).toMatchObject({
      priceE4: 310_000,
      priceDate: "2026-11-25",
      priceSource: "snapshot",
    });
    expect(JSON.parse(fs.readFileSync(pricesFile(), "utf8"))).toEqual({});
  });

  it("lets a snapshot with the same Kursdatum take over and remove the entry", async () => {
    await upload(fixtureBytes());
    await putPrice(MUSTER_ISIN, "30", "2026-11-24");
    const up = await upload(musterCsv("29,00", "24.11.2026"));
    expect(up.body.removedPrices).toBe(1);
    expect(await muster()).toMatchObject({
      priceE4: 290_000,
      priceSource: "snapshot",
    });
  });

  it("keeps the entry in place and in effect after a snapshot with an older Kursdatum", async () => {
    await upload(fixtureBytes());
    await putPrice(MUSTER_ISIN, "30", "2026-11-24");
    const up = await upload(musterCsv("26,00", "23.11.2026"));
    expect(up.body).toMatchObject({ removedPrices: 0, asOf: "2026-11-23" });
    expect(await muster()).toMatchObject({
      priceE4: 300_000,
      priceDate: "2026-11-24",
      priceSource: "manual",
      snapshotPriceE4: 260_000,
    });
  });

  it("lets a price typed after the upload with the snapshot's own date win", async () => {
    await upload(fixtureBytes());
    expect((await putPrice(MUSTER_ISIN, "28", "2026-11-20")).status).toBe(200);
    expect(await muster()).toMatchObject({
      priceE4: 280_000,
      priceDate: "2026-11-20",
      priceSource: "manual",
    });
  });

  it("accepts „12,3456“ and refuses „12,34567“ with German copy", async () => {
    await upload(fixtureBytes());
    const ok = await putPrice(MUSTER_ISIN, "12,3456", "2026-11-24");
    expect(ok.body.priceE4).toBe(123_456);
    const before = fs.readFileSync(pricesFile());
    const bad = await putPrice(MUSTER_ISIN, "12,34567", "2026-11-24");
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe(
      "Kurs nicht lesbar — bitte als Zahl mit höchstens 4 Nachkommastellen eingeben, z. B. 12,3456",
    );
    expect(fs.readFileSync(pricesFile()).equals(before)).toBe(true);
  });

  it.each([
    ["a price of 0", "0", "2026-11-24", "Kurs muss größer als 0 sein"],
    ["a negative price", "-1", "2026-11-24", "Kurs nicht lesbar"],
    ["an impossible date", "30", "2026-02-30", "Datum nicht lesbar"],
    ["a date after today", "30", "2026-11-26", "nicht in der Zukunft"],
    ["a date before the snapshot's Kursdatum", "30", "2026-11-19", "neueren Kurs vom 20.11.2026"],
  ])("answers 400 for %s and stores nothing", async (_, price, date, msg) => {
    await upload(fixtureBytes());
    const res = await putPrice(MUSTER_ISIN, price, date);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(msg);
    expect(fs.existsSync(pricesFile())).toBe(false);
  });

  it("answers 400 for a malformed ISIN and 404 for one that is neither held nor watched", async () => {
    await upload(fixtureBytes());
    expect((await putPrice("MUSTER", "30", "2026-11-24")).status).toBe(400);
    const notHeld = await putPrice("DE000TEST0D5", "30", "2026-11-24");
    expect(notHeld.status).toBe(404);
    expect(notHeld.body.error).toBe(
      "Dieses Wertpapier ist weder im Depotbestand noch auf der Beobachtungsliste",
    );
  });

  it("returns to the snapshot's price on DELETE, and answers 404 when nothing is entered", async () => {
    await upload(fixtureBytes());
    await putPrice(MUSTER_ISIN, "30", "2026-11-24");
    expect((await deletePrice(MUSTER_ISIN)).status).toBe(204);
    expect(await muster()).toMatchObject({
      priceE4: 275_000,
      priceDate: "2026-11-20",
      priceSource: "snapshot",
      valueCents: 27_500,
    });
    expect((await deletePrice(MUSTER_ISIN)).status).toBe(404);
  });

  it("stores entries sorted by ISIN, so the same entries give the same bytes", async () => {
    await upload(fixtureBytes());
    await putPrice("DE000TEST0C7", "2,10", "2026-11-24");
    await putPrice(MUSTER_ISIN, "30", "2026-11-24");
    expect(Object.keys(JSON.parse(fs.readFileSync(pricesFile(), "utf8")))).toEqual([
      "DE000TEST0A1",
      "DE000TEST0C7",
    ]);
  });

  it("reports a prices file of the wrong shape as unreadable and refuses the upload without writing", async () => {
    await upload(fixtureBytes());
    fs.writeFileSync(pricesFile(), JSON.stringify({ MUSTER: 1 }));
    const snapshotBefore = fs.readFileSync(snapshotFile());
    const pricesBefore = fs.readFileSync(pricesFile());
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const stats = await fetch(`${base}/api/stats/depot`);
    expect(stats.status).toBe(500);
    expect(((await stats.json()) as { error: string }).error).toContain("fdv2_depot_prices.json");

    const up = await upload(musterCsv("31,00", "25.11.2026"));
    errorSpy.mockRestore();
    expect(up.status).toBe(500);
    expect(fs.readFileSync(snapshotFile()).equals(snapshotBefore)).toBe(true);
    expect(fs.readFileSync(pricesFile()).equals(pricesBefore)).toBe(true);
  });
});
