// id: ADR-0003
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCAMTV8 } from "../server/ledger/camtParser.ts";
import { autoCategory, counterpartyIban } from "../shared/ledger/categorize.ts";
import type { DashboardStats, Transaction, TransactionsStats } from "../shared/kernel/types.ts";

/**
 * Bank-shaped CAMT files (ORGME-TEST-GAPS): a month statement, a file with
 * several daily statements, an intraday camt.052 report with pending entries
 * and its day-end statement, and two date-range downloads that overlap. The
 * files under `fixtures/real-world/` are synthetic (invented names and IBANs)
 * but built the way German bank exports are, and each states its balance
 * arithmetic in a comment.
 *
 * The main check is the one a bank statement makes itself: opening balance
 * plus the imported rows must equal the closing balance. A row dropped or
 * counted twice breaks it, and that is what makes the Haushaltsbuch show
 * more spending than the account really had.
 */

const DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures/real-world");
const xml = (name: string) => fs.readFileSync(join(DIR, name), "utf8");
const parse = (name: string) => parseCAMTV8(xml(name), []);
const sumOf = (rows: Transaction[]) => rows.reduce((s, t) => s + t.amountCents, 0);

/** Every `<Bal>` of one code in document order, in signed cents. */
function balances(name: string, code: "OPBD" | "CLBD"): number[] {
  const out: number[] = [];
  for (const m of xml(name).matchAll(/<Bal>([\s\S]*?)<\/Bal>/g)) {
    if (!m[1].includes(`<Cd>${code}</Cd>`)) continue;
    const amt = /<Amt Ccy="EUR">(\d+)\.(\d{2})<\/Amt>/.exec(m[1])!;
    const cents = Number(amt[1]) * 100 + Number(amt[2]);
    out.push(m[1].includes("<CdtDbtInd>DBIT</CdtDbtInd>") ? -cents : cents);
  }
  return out;
}

describe("bank-shaped CAMT files: rows add up to the bank's balances", () => {
  it.each([
    "month-statement.camt053.xml",
    "daily-statements.camt053.xml",
    "intraday-day-end.camt053.xml",
    "range-export-oct10-15.camt053.xml",
    "range-export-oct12-20.camt053.xml",
    "savings-account.camt053.xml",
    "girokonto-card-bill.camt053.xml",
  ])("%s: first opening + rows = last closing balance", (name) => {
    const opening = balances(name, "OPBD")[0];
    const closing = balances(name, "CLBD").at(-1)!;
    expect(sumOf(parse(name).transactions)).toBe(closing - opening);
  });

  it("shows the whole file's balances in the preview (ORGME-CAMT-MULTI-BALANCE)", () => {
    // The preview's Anfangssaldo used to be the LAST statement's opening
    // balance, so Anfangssaldo plus the file's rows did not give its Endsaldo.
    const name = "daily-statements.camt053.xml";
    const { meta, transactions } = parse(name);
    expect(meta.openBal?.valCents).toBe(balances(name, "OPBD")[0]);
    expect(meta.closeBal?.valCents).toBe(balances(name, "CLBD").at(-1));
    expect(meta.openBal!.valCents + sumOf(transactions)).toBe(meta.closeBal!.valCents);
  });

  it("chains the daily statements: each day closes where the next opens", () => {
    const name = "daily-statements.camt053.xml";
    expect(balances(name, "OPBD").slice(1)).toEqual(balances(name, "CLBD").slice(0, -1));
  });
});

describe("month statement: the usual Girokonto entries", () => {
  const rows = parse("month-statement.camt053.xml").transactions;
  const byDesc = (desc: string) => rows.filter((t) => t.desc === desc);

  it("reads every entry, income positive and spending negative", () => {
    expect(rows).toHaveLength(10);
    expect(sumOf(rows.filter((t) => t.amountCents > 0))).toBe(323_400);
    expect(sumOf(rows.filter((t) => t.amountCents < 0))).toBe(-139_182);
  });

  it("names the employer for the salary and keeps both remittance lines", () => {
    const [salary] = byDesc("Muster GmbH");
    expect(salary.amountCents).toBe(321_055);
    expect(salary._purp).toBe("SALA");
    expect(salary._remit).toBe("LOHN/GEHALT 10/2026 PERS.NR. 4711");
    expect(salary.txId).toBe("camt_DE00500000000000000001_2026102800045678");
  });

  it("keeps two identical card payments on one day as two rows", () => {
    const card = byDesc("Supermarkt Muster").filter((t) => t.amountCents < 0);
    expect(card).toHaveLength(2);
    expect(card[0].txId).not.toBe(card[1].txId);
  });

  it("books a foreign card payment in euros, the amount the account moved", () => {
    const [store] = byDesc("Online Store Inc");
    expect(store.amountCents).toBe(-1_832);
    expect(store._ccy).toBeUndefined();
  });

  it("reads a date-time booking date and the payment method", () => {
    const [bakery] = byDesc("Baeckerei Korn");
    expect(bakery.date).toBe("2026-10-07");
    expect(bakery._payMethod).toBe("Apple Pay");
    expect(byDesc("Stadtwerke Musterstadt")[0]._payMethod).toBe("Lastschrift");
  });

  it("files a transfer to the holder's own savings account under a neutral category by its IBAN", () => {
    // The money stays the holder's. A keyword on the own account's IBAN puts
    // the row into a neutral category, which counts in no total (ADR-0019).
    const [savings] = byDesc("Max Mustermann");
    expect(savings.amountCents).toBe(-30_000);
    const rules = [{ cat: "transfer", kw: ["DE00 5000 0000 0000 0000 02"] }];
    expect(
      autoCategory(
        savings.desc,
        savings._remit ?? "",
        savings._addl,
        rules,
        counterpartyIban(savings),
      ),
    ).toBe("transfer");
  });

  it("describes a fee without a counterparty by its remittance", () => {
    const fee = rows.find((t) => t.txId === "camt_DE00500000000000000001_2026103100056789")!;
    expect(fee.desc).toBe("Entgelt Kontofuehrung 10/2026");
    expect(fee._txCd).toBe("NCHG+805+00000");
  });
});

describe("camt.052 intraday report", () => {
  it("keeps the booked entry and leaves the two pending card payments out", () => {
    const { transactions, meta } = parse("intraday.camt052.xml");
    expect(transactions.map((t) => t.txId)).toEqual([
      "camt_DE00500000000000000001_2026110400089012",
    ]);
    expect(meta.skippedPendingCount).toBe(2);
  });
});

async function startServer(root: string) {
  vi.resetModules();
  const { setLedgerDataRoot } = await import("../server/core/ledgerDataRoot.ts");
  setLedgerDataRoot(root);
  const { importRouter } = await import("../server/ledger/importRoutes.ts");
  const { apiErrorHandler } = await import("../server/core/errorHandler.ts");
  const app = express();
  app.use(express.json({ limit: "5mb" }));
  app.use("/api/import", importRouter);
  app.use(apiErrorHandler);
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe("importing several bank files, as the import view does", () => {
  let root: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "finance-camt-real-"));
    ({ server, baseUrl } = await startServer(root));
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(root, { recursive: true, force: true });
  });

  /** Parse a file, then commit every row: "Alle importieren". */
  async function importFile(name: string) {
    const parsed = (await (
      await fetch(`${baseUrl}/api/import/parse`, {
        method: "POST",
        headers: { "content-type": "application/xml" },
        body: xml(name),
      })
    ).json()) as { transactions: Transaction[] };
    const res = await fetch(`${baseUrl}/api/import/commit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ transactions: parsed.transactions }),
    });
    expect(res.status).toBe(200);
  }

  const stored = (month: string): Transaction[] => {
    const file = path.join(root, `tx_${month}.json`);
    return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Transaction[]) : [];
  };

  it("counts each payment once after the intraday report and the day-end statement", async () => {
    await importFile("intraday.camt052.xml");
    await importFile("intraday-day-end.camt053.xml");

    const day = stored("2026-11").filter((t) => t.date === "2026-11-04");
    expect(day).toHaveLength(3);
    const name = "intraday-day-end.camt053.xml";
    expect(sumOf(day)).toBe(balances(name, "CLBD")[0] - balances(name, "OPBD")[0]);
  });

  it("stores a statement only once when the same file is imported twice", async () => {
    await importFile("month-statement.camt053.xml");
    await importFile("month-statement.camt053.xml");
    expect(stored("2026-10")).toHaveLength(10);
  });

  it("ORGME-CAMT-OVERLAP: stores a card payment once when two downloads overlap", async () => {
    // The card payment of 12 Oct has no AcctSvcrRef. Its id hashes the
    // account IBAN, not the statement id (P-1 choice A), so both downloads
    // give it the same id and the commit stores it once. The direct debit of
    // 14 Oct carries an AcctSvcrRef and was always stored once.
    await importFile("range-export-oct10-15.camt053.xml");
    await importFile("range-export-oct12-20.camt053.xml");

    const rows = stored("2026-10");
    expect(rows.filter((t) => t.desc === "Supermarkt Muster")).toHaveLength(1);
    expect(rows.filter((t) => t.desc === "Versicherung Muster AG")).toHaveLength(1);
    // The bank says the account lost 76.19 over 10–20 Oct; the stored rows
    // now say the same.
    const opening = balances("range-export-oct10-15.camt053.xml", "OPBD")[0];
    const closing = balances("range-export-oct12-20.camt053.xml", "CLBD")[0];
    expect(closing - opening).toBe(-7_619);
    expect(sumOf(rows)).toBe(closing - opening);
  });
});

describe("two own accounts in one ledger (ADR-0019, proposal slice 3)", () => {
  // The Girokonto statement sends 300.00 to the savings account on 15 Oct;
  // the savings statement receives it. With both imported, a neutral
  // „Umbuchung“ keyed on the two own IBANs takes both sides out of the totals.
  let root: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "finance-camt-two-accounts-"));
    vi.resetModules();
    const { setLedgerDataRoot } = await import("../server/core/ledgerDataRoot.ts");
    setLedgerDataRoot(root);
    const { kvSet } = await import("../server/core/kv.ts");
    kvSet(
      "fdv2_cats",
      JSON.stringify([
        {
          id: "transfer",
          label: "Umbuchung",
          icon: "U",
          budgetCents: 0,
          color: "#000000",
          neutral: true,
        },
        {
          id: "other",
          label: "Sonstiges",
          icon: "O",
          budgetCents: 0,
          color: "#000000",
        },
      ]),
    );
    kvSet(
      "fdv2_cat_rules",
      JSON.stringify([
        {
          cat: "transfer",
          kw: ["DE00 5000 0000 0000 0000 01", "DE00 5000 0000 0000 0000 02"],
        },
      ]),
    );
    const { importRouter } = await import("../server/ledger/importRoutes.ts");
    const { statsRouter } = await import("../server/ledger/statsRoutes.ts");
    const { apiErrorHandler } = await import("../server/core/errorHandler.ts");
    const app = express();
    app.use(express.json({ limit: "5mb" }));
    app.use("/api/import", importRouter);
    app.use("/api/stats", statsRouter);
    app.use(apiErrorHandler);
    server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function importXml(body: string) {
    const parsed = (await (
      await fetch(`${baseUrl}/api/import/parse`, {
        method: "POST",
        headers: { "content-type": "application/xml" },
        body,
      })
    ).json()) as { transactions: Transaction[] };
    const res = await fetch(`${baseUrl}/api/import/commit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ transactions: parsed.transactions }),
    });
    expect(res.status).toBe(200);
  }

  it("takes both sides of the transfer out of the totals and keeps the interest", async () => {
    await importXml(xml("month-statement.camt053.xml"));
    await importXml(xml("savings-account.camt053.xml"));

    const dash = (await (
      await fetch(`${baseUrl}/api/stats/dashboard?month=2026-10`)
    ).json()) as DashboardStats;
    // Girokonto alone: +3,234.00 in, −1,391.82 out, of which −300.00 is the
    // transfer. The savings account adds the transfer's +300.00 and +0.42
    // interest. Without the neutral category the month would show
    // +3,534.42 in and −1,391.82 out.
    expect(dash.incomeCents).toBe(323_442);
    expect(dash.expenseCents).toBe(-109_182);
    expect(dash.neutralInCents).toBe(30_000);
    expect(dash.neutralOutCents).toBe(-30_000);
    // Both accounts together gained what both statements say they gained.
    const gained =
      balances("month-statement.camt053.xml", "CLBD")[0] -
      balances("month-statement.camt053.xml", "OPBD")[0] +
      balances("savings-account.camt053.xml", "CLBD")[0] -
      balances("savings-account.camt053.xml", "OPBD")[0];
    expect(dash.balanceCents).toBe(gained);

    const list = (await (
      await fetch(`${baseUrl}/api/stats/transactions?month=2026-10`)
    ).json()) as TransactionsStats;
    const transfer = list.groups
      .flatMap((g) => g.transactions)
      .filter((t) => t.neutral)
      .map((t) => t.amountCents)
      .sort((a, b) => a - b);
    expect(transfer).toEqual([-30_000, 30_000]);
  });

  it("keeps a second account's booking whose AcctSvcrRef the first already used (ORGME-CAMT-CROSS-ACCOUNT-REF)", async () => {
    // The reference is unique per account only: some banks stamp it from the
    // booking time, so two accounts at one bank can share one. The id carries
    // the statement's IBAN (ADR-0013 decision 3); before, the savings side of
    // the transfer was skipped without a message.
    await importXml(xml("month-statement.camt053.xml"));
    await importXml(
      xml("savings-account.camt053.xml").replace(
        "<AcctSvcrRef>TG7731000001</AcctSvcrRef>",
        "<AcctSvcrRef>2026101500034567</AcctSvcrRef>",
      ),
    );
    const stored = JSON.parse(
      fs.readFileSync(path.join(root, "tx_2026-10.json"), "utf8"),
    ) as Transaction[];
    expect(stored.filter((t) => t.amountCents === 30_000)).toHaveLength(1);
    expect(stored).toHaveLength(12);
  });
});
