// id: ADR-0003, ADR-0013, ADR-0019
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseCAMTV8 } from "../server/ledger/camtParser.ts";
import type { DashboardStats, Transaction, TransactionsStats } from "../shared/kernel/types.ts";
import { DAY_REPORTS, dayReportXml, OWN_CARD, OWN_SAVINGS } from "./inventedGirokonto.ts";

/** One camt.052 report for each booking day, as a bank exports a longer range. */

const parsed = DAY_REPORTS.map((report) => parseCAMTV8(dayReportXml(report), []));
const rows = parsed.flatMap((p) => p.transactions);
const march = rows.filter((t) => t.date.startsWith("2026-03"));
const sumOf = (list: Transaction[]) => list.reduce((sum, t) => sum + t.amountCents, 0);
const byKind = (kind: string) => rows.filter((t) => t._addl === kind);

describe("daily camt.052 reports of one Girokonto", () => {
  it.each(DAY_REPORTS.map((r, i) => [r.day, i] as const))(
    "%s: opening balance + rows = closing balance",
    (_day, i) => {
      const { meta, transactions } = parsed[i]!;
      expect(meta.openBal!.valCents + sumOf(transactions)).toBe(meta.closeBal!.valCents);
    },
  );

  it("chains the days: each report opens where the previous one closed", () => {
    const opens = parsed.map((p) => p.meta.openBal!.valCents);
    const closes = parsed.map((p) => p.meta.closeBal!.valCents);
    expect(opens.slice(1)).toEqual(closes.slice(0, -1));
  });

  it("gives every booking its own id, also two equal purchases on one day", () => {
    expect(rows).toHaveLength(16);
    expect(new Set(rows.map((t) => t.txId)).size).toBe(16);
    expect(byKind("DIGITALE KARTE (APPLE PAY)")).toHaveLength(2);
  });

  it("names the shop behind a payment service, and a row without a party by its purpose", () => {
    expect(rows.map((t) => t.desc)).toContain("Buchladen Beispiel");
    expect(byKind("WERTPAPIERE")[0]!.desc).toBe("Kauf MUSTER WELT ETF");
    expect(byKind("ENTGELTABSCHLUSS")[0]!.desc).toBe("Entgelt Kontofuehrung");
  });

  it("does not take the bank's own reference for a creditor reference", () => {
    expect(rows.filter((t) => t._remitStrd)).toEqual([]);
  });

  it("keeps a booking in the month of its booking date, not of its value date", () => {
    const april = rows.at(-1)!;
    expect([april.date, april._valDate]).toEqual(["2026-04-01", "2026-03-31"]);
  });
});

describe("the reports in the Haushaltsbuch with neutral categories", () => {
  const category = (id: string, label: string, neutral?: boolean) => ({
    id,
    label,
    icon: "U",
    budgetCents: 0,
    color: "#000000",
    neutral,
  });
  let root: string;
  let server: Server;
  let baseUrl: string;

  async function post(route: string, type: string, body: string): Promise<unknown> {
    const res = await fetch(`${baseUrl}/api/import/${route}`, {
      method: "POST",
      headers: { "content-type": type },
      body,
    });
    expect(res.status).toBe(200);
    return res.json();
  }

  /** Imports one report. The owner picks "Kaution" for the deposit in the preview. */
  async function importReport(xml: string) {
    const { transactions } = (await post("parse", "application/xml", xml)) as {
      transactions: Transaction[];
    };
    const deposits = transactions.filter((t) => t._remit === "Kaution");
    const picks = Object.fromEntries(deposits.map((t) => [t.txId, "deposit"]));
    await post("commit", "application/json", JSON.stringify({ transactions, picks }));
  }

  const stats = async <T>(name: string) =>
    (await (await fetch(`${baseUrl}/api/stats/${name}?month=2026-03`)).json()) as T;

  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "finance-daily-reports-"));
    vi.resetModules();
    const { setLedgerDataRoot } = await import("../server/core/ledgerDataRoot.ts");
    setLedgerDataRoot(root);
    const { kvSet } = await import("../server/core/kv.ts");
    const cats = [
      category("transfer", "Umbuchung", true),
      category("deposit", "Kaution", true),
      category("other", "Sonstiges"),
    ];
    kvSet("fdv2_cats", JSON.stringify(cats));
    kvSet("fdv2_cat_rules", JSON.stringify([{ cat: "transfer", kw: [OWN_SAVINGS, OWN_CARD] }]));
    const { importRouter } = await import("../server/ledger/importRoutes.ts");
    const { statsRouter } = await import("../server/ledger/statsRoutes.ts");
    const app = express();
    app.use(express.json());
    app.use("/api/import", importRouter);
    app.use("/api/stats", statsRouter);
    server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const report of DAY_REPORTS) await importReport(dayReportXml(report));
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("leaves own transfers, the card bill, and the deposit out of income and expense", async () => {
    const month = await stats<DashboardStats>("dashboard");
    // In: 2222.22 + 77.77. Neutral in: 333.33.
    expect(month.incomeCents).toBe(229_999);
    expect(month.neutralInCents).toBe(33_333);
    // Neutral out: 111.11 + 600.00 + 66.66.
    expect(month.neutralOutCents).toBe(-77_777);
    expect(month.expenseCents).toBe(-125_220);
    // The bank says 1000.00 at the start of March and 1603.35 at its end.
    expect(month.balanceCents + month.neutralInCents + month.neutralOutCents).toBe(60_335);
  });

  it("still lists every booking of the month, with the neutral ones marked", async () => {
    const list = await stats<TransactionsStats>("transactions");
    const listed = list.groups.flatMap((g) => g.transactions);
    expect(listed).toHaveLength(march.length);
    const neutral = listed.filter((t) => t.neutral).map((t) => [t.cat, t.amountCents]);
    expect(neutral.sort()).toEqual([
      ["deposit", -60_000],
      ["transfer", -11_111],
      ["transfer", -6_666],
      ["transfer", 33_333],
    ]);
  });
});
