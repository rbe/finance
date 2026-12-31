// id: ADR-0007
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { toolListProblems } from "@rbe/orgme-contract";
import type { FinanceTool } from "../server/assistant/financeTool.ts";
import type { Category, Transaction, TxMeta } from "../shared/kernel/types.ts";

/**
 * The read tools for the assistant on small invented data. The bank rows
 * carry an IBAN, a remittance text, a mandate id and a bank reference on
 * purpose: none of it may appear in what a Haushaltsbuch tool returns.
 */

const IBAN = "DE00123456780000000099";
const REMIT = "REMIT-SECRET-4711 Verwendungszweck";
const MANDATE = "MANDATE-SECRET-77";
const BANKREF = "BANKREF-SECRET-88";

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
  {
    id: "other",
    label: "Sonstiges",
    icon: "O",
    budgetCents: 0,
    color: "#333333",
  },
];

const TXS: Transaction[] = [
  {
    txId: "tx_secret_1",
    date: "2026-03-02",
    desc: "Gehalt",
    amountCents: 200_000,
  },
  {
    txId: "tx_secret_2",
    date: "2026-03-05",
    desc: "Markt Nord",
    amountCents: -4_550,
    _remit: REMIT,
    _remitStrd: "RF18 5390 0754 7034",
    _mndtId: MANDATE,
    _e2eId: "E2E-SECRET-99",
    _bankRef: BANKREF,
    _cdtrNm: "Markt Nord GmbH",
    _addl: "ADDL-SECRET",
    counterpartyIban: IBAN,
  } as Transaction,
  {
    txId: "tx_secret_3",
    date: "2026-03-09",
    desc: "Umbuchung",
    amountCents: -50_000,
  },
];
const METAS: TxMeta[] = [
  {
    txId: "tx_secret_2",
    catOverride: "food",
    catSource: "manual",
    notes: "Wocheneinkauf",
  },
  { txId: "tx_secret_3", catOverride: "own", catSource: "manual" },
];

let root = "";
let tools: readonly FinanceTool[];

/** Runs one tool. The route sends its answer as JSON, so the test reads the JSON. */
function run(name: string, args: Record<string, unknown> = {}): string {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  return JSON.stringify(tool.invoke(args));
}

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "finance-read-tools-"));
  vi.resetModules();
  const finance = path.join(root, "finance");
  fs.mkdirSync(finance, { recursive: true });
  const { setLedgerDataRoot } = await import("../server/core/ledgerDataRoot.ts");
  setLedgerDataRoot(finance);
  const { kvSet } = await import("../server/core/kv.ts");
  kvSet("fdv2_cats", JSON.stringify(CATS));
  fs.writeFileSync(path.join(finance, "tx_2026-03.json"), JSON.stringify(TXS));
  fs.writeFileSync(path.join(finance, "meta_2026-03.json"), JSON.stringify(METAS));
  ({ FINANCE_TOOLS: tools } = await import("../server/assistant/financeTools.ts"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("the list of the tools", () => {
  it("has 25 tools in the form of the contract, 7 that read and 4 that delete", () => {
    const listed = tools.map(({ name, description, kind, input }) => ({
      name,
      description,
      kind,
      input,
      method: "POST",
      path: `/api/assistant/${name}`,
      external: false,
    }));
    expect(toolListProblems({ tools: listed })).toEqual([]);
    expect(tools).toHaveLength(25);
    const named = (kind: string) =>
      tools
        .filter((t) => t.kind === kind)
        .map((t) => t.name)
        .sort();
    expect(named("read")).toEqual([
      "get_depot_overview",
      "get_depot_position",
      "get_month_overview",
      "list_recurring",
      "list_recurring_rules",
      "list_transactions",
      "simulate_trade",
    ]);
    expect(named("delete")).toEqual([
      "delete_category",
      "delete_depot_price",
      "delete_keyword_rule",
      "delete_recurring_rule",
    ]);
  });

  it("names the wrong argument and not its value", () => {
    const answer = JSON.parse(run("list_transactions", { month: "SECRET" }));
    expect(answer).toEqual({ error: "month: Month as YYYY-MM" });
  });
});

describe("Haushaltsbuch tools", () => {
  it("get_month_overview reports totals and categories, neutral apart", () => {
    const o = JSON.parse(run("get_month_overview"));
    expect(o.month).toBe("2026-03");
    expect(o.income).toContain("2.000,00");
    expect(o.spending).toContain("45,50");
    const food = o.categories.find((c: { category: string }) => c.category === "Lebensmittel");
    expect(food.spent).toContain("45,50");
    expect(food.budget).toContain("300,00");
    expect(o.categories.some((c: { category: string }) => c.category === "Eigenes Konto")).toBe(
      false,
    );
    expect(o.neutralOut).toContain("500,00");
  });

  it("get_month_overview names the months for an unknown month", () => {
    const o = JSON.parse(run("get_month_overview", { month: "2020-01" }));
    expect(o.error).toBe("No data for 2020-01. Months with data: 2026-03.");
  });

  it("list_transactions returns ref, date, amount, category label, desc and note only", () => {
    const out = JSON.parse(run("list_transactions", { category: "lebensmittel" }));
    expect(out.transactions).toHaveLength(1);
    const row = out.transactions[0];
    expect(Object.keys(row).sort()).toEqual(["amount", "category", "date", "desc", "note", "ref"]);
    expect(row.category).toBe("Lebensmittel");
    expect(row.desc).toBe("Markt Nord");
    expect(row.note).toBe("Wocheneinkauf");
    expect(row.amount).toContain("45,50");
  });

  it("list_transactions filters by type and text", () => {
    const inc = JSON.parse(run("list_transactions", { type: "income" }));
    expect(inc.transactions.map((t: { desc: string }) => t.desc)).toEqual(["Gehalt"]);
    const q = JSON.parse(run("list_transactions", { query: "wochen" }));
    expect(q.transactions).toHaveLength(1);
  });

  it("list_transactions does not search the bank's remittance text", () => {
    const q = JSON.parse(run("list_transactions", { query: "REMIT-SECRET" }));
    expect(q.transactions).toHaveLength(0);
  });

  it("no Haushaltsbuch tool output contains an IBAN, a bank text or a transaction id", () => {
    const outputs = [
      run("get_month_overview"),
      run("list_transactions"),
      run("list_transactions", { type: "expense", query: "markt" }),
      run("list_recurring"),
    ];
    const all = outputs.join("\n");
    for (const secret of [
      IBAN,
      "REMIT-SECRET",
      "RF18",
      MANDATE,
      "E2E-SECRET",
      BANKREF,
      "ADDL-SECRET",
      "Markt Nord GmbH",
      "tx_secret",
      "txId",
      "_remit",
    ])
      expect(all).not.toContain(secret);
  });

  it("the row projection keeps only six known keys", async () => {
    const { transactionForAI } = await import("../server/ledger/aiTools.ts");
    const row = {
      ...TXS[1],
      cat: "food",
      notes: "n",
    } as import("../shared/kernel/types.ts").TxRow;
    const keys = Object.keys(transactionForAI(row, CATS));
    expect(
      keys.every((k) =>
        ["ref", "date", "amount", "category", "desc", "note", "neutral"].includes(k),
      ),
    ).toBe(true);
    expect(keys.some((k) => k.startsWith("_") || k === "txId")).toBe(false);
  });

  it("list_recurring answers with items and totals", () => {
    const r = JSON.parse(run("list_recurring"));
    expect(r.items).toEqual([]);
    expect(r.totalMonthly).toBeDefined();
  });
});
