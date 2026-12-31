// id: ADR-0001
// id: ADR-0008
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import express from "express";
import type { AddressInfo } from "net";
import type { Server } from "http";
import type { Category, RecurringItem, Transaction, TxMeta } from "../../shared/kernel/types.ts";

/**
 * The stats query functions are what `/api/stats/*` and the assistant tools
 * both call, so a total in the chat is the total on screen. Invented data only.
 */

const CATS: Category[] = [
  {
    id: "food",
    label: "Lebensmittel",
    icon: "F",
    budgetCents: 30_000,
    color: "#111111",
  },
  {
    id: "own",
    label: "Eigenes Konto",
    icon: "E",
    budgetCents: 0,
    color: "#222222",
    neutral: true,
  },
  { id: "other", label: "Sonstiges", icon: "O", budgetCents: 0, color: "#333" },
];

const TXS: Transaction[] = [
  { txId: "t1", date: "2026-03-02", desc: "Gehalt", amountCents: 200_000 },
  { txId: "t2", date: "2026-03-05", desc: "Markt Nord", amountCents: -4_550 },
  { txId: "t3", date: "2026-03-09", desc: "Umbuchung", amountCents: -50_000 },
];
const METAS: TxMeta[] = [
  {
    txId: "t2",
    catOverride: "food",
    catSource: "manual",
    notes: "Wocheneinkauf",
  },
  { txId: "t3", catOverride: "own", catSource: "manual" },
];

let root = "";
let queries: typeof import("./statsQueries.ts");

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "finance-statsq-"));
  vi.resetModules();
  const { setLedgerDataRoot } = await import("../core/ledgerDataRoot.ts");
  setLedgerDataRoot(root);
  const { kvSet } = await import("../core/kv.ts");
  kvSet("fdv2_cats", JSON.stringify(CATS));
  fs.writeFileSync(path.join(root, "tx_2026-03.json"), JSON.stringify(TXS));
  fs.writeFileSync(path.join(root, "meta_2026-03.json"), JSON.stringify(METAS));
  queries = await import("./statsQueries.ts");
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("statsQueries", () => {
  it("dashboardStats leaves neutral rows out of every total (ADR-0019)", () => {
    const d = queries.dashboardStats("2026-03");
    expect(d.incomeCents).toBe(200_000);
    expect(d.expenseCents).toBe(-4_550);
    expect(d.neutralOutCents).toBe(-50_000);
    expect(Number.isInteger(d.balanceCents)).toBe(true);
  });

  it("dashboardStats falls back to the newest month for an unknown month", () => {
    expect(queries.dashboardStats("1999-01").months[0]).toBe("2026-03");
    expect(queries.dashboardStats("1999-01").incomeCents).toBe(200_000);
  });

  it("transactionsStats filters by type and category", () => {
    const all = queries.transactionsStats("2026-03", {
      type: "all",
      cat: null,
      q: null,
    });
    expect(all.totalCount).toBe(3);
    const food = queries.transactionsStats("2026-03", {
      type: "all",
      cat: "food",
      q: null,
    });
    expect(food.totalCount).toBe(1);
    const income = queries.transactionsStats("2026-03", {
      type: "income",
      cat: null,
      q: null,
    });
    expect(income.groups.flatMap((g) => g.transactions)).toHaveLength(1);
  });

  it("normalizeToMonthlyCents counts 52 / 12 weeks a month, not 4 (ORGME-ABO-INTERVAL)", () => {
    const weekly = {
      freq: "weekly",
      avgCents: -1_000,
      periodCents: -1_000,
      yearlyCents: -52_000,
    } as RecurringItem;
    expect(queries.normalizeToMonthlyCents(weekly)).toBe(-4_333);
  });

  it("recurringStats of a ledger without series is empty", () => {
    const r = queries.recurringStats(null);
    expect(r.items).toEqual([]);
    expect(r.totalMonthlyCents).toBe(0);
  });

  it("the routes answer what the query functions return", async () => {
    const { statsRouter } = await import("./statsRoutes.ts");
    const app = express();
    app.use("/api/stats", statsRouter);
    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const dash = await (await fetch(`${base}/api/stats/dashboard?month=2026-03`)).json();
      expect(dash).toEqual(JSON.parse(JSON.stringify(queries.dashboardStats("2026-03"))));
      const tx = await (
        await fetch(`${base}/api/stats/transactions?month=2026-03&type=expense`)
      ).json();
      expect(tx).toEqual(
        JSON.parse(
          JSON.stringify(
            queries.transactionsStats("2026-03", {
              type: "expense",
              cat: null,
              q: null,
            }),
          ),
        ),
      );
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
