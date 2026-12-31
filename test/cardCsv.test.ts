// id: ADR-0020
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
  CARD_BILL_MARKER,
  CardCsvParseError,
  decodeCardCsv,
  isCardCsv,
  parseCardCsv,
} from "../server/ledger/cardCsvParser.ts";
import type {
  DashboardStats,
  ParseMeta,
  Transaction,
  TransactionsStats,
} from "../shared/kernel/types.ts";

type ImportParseResult = { transactions: Transaction[]; meta: ParseMeta };

/**
 * The credit-card CSV export (ADR-0020). `fixtures/real-world/card-statement.csv`
 * is synthetic (invented merchants, amounts and card number) but has the
 * export's exact shape: Windows-1252, every field quoted, newest row first,
 * bills as positive „Lastschrift“ rows, a SEK purchase with its own fee row,
 * and two identical purchases on one day. Each bill equals the purchases
 * booked since the previous one: 24.99 on 5 Oct, 56.39 on 4 Nov.
 */

const DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures/real-world");
const bytes = () => fs.readFileSync(join(DIR, "card-statement.csv"));
const NO_RULES = { catRules: [], recurringRules: [] };
const parse = () => parseCardCsv(decodeCardCsv(bytes()), NO_RULES);
const sumOf = (rows: Transaction[]) => rows.reduce((s, t) => s + t.amountCents, 0);

describe("parseCardCsv", () => {
  it("reads every row, oldest first, dated by the Buchungsdatum", () => {
    const { transactions, meta } = parse();
    expect(transactions).toHaveLength(10);
    expect(transactions[0]!.date).toBe("2026-09-11");
    expect(transactions.at(-1)!.date).toBe("2026-11-19");
    expect(meta).toEqual({
      iban: "",
      bank: "Kreditkarte •••• 0001",
      openBal: null,
      closeBal: null,
    });
    // Purchases −111.38, bills +81.38: what is still open, the November one.
    expect(sumOf(transactions)).toBe(-3_000);
    expect(transactions.every((t) => t._payMethod === "Kreditkarte")).toBe(true);
  });

  it("decodes the Windows-1252 bytes", () => {
    const fee = parse().transactions.find((t) => t.amountCents === -4)!;
    expect(fee.desc).toBe("1,25% für Währungsumrechn");
    expect(bytes().includes(Buffer.from("für", "utf8"))).toBe(false);
  });

  it("gives the same ids for the same file read as UTF-8", () => {
    const utf8 = Buffer.from(decodeCardCsv(bytes()), "utf8");
    const again = parseCardCsv(decodeCardCsv(utf8), NO_RULES);
    expect(again.transactions.map((t) => t.txId)).toEqual(parse().transactions.map((t) => t.txId));
  });

  it("keeps two identical purchases as two rows with stable ids", () => {
    const a = parse().transactions;
    const b = parse().transactions;
    const coffees = a.filter((t) => t.desc === "CAFE AM MARKT");
    expect(coffees).toHaveLength(2);
    expect(coffees[0]!.txId).not.toBe(coffees[1]!.txId);
    expect(new Set(a.map((t) => t.txId)).size).toBe(10);
    expect(b.map((t) => t.txId)).toEqual(a.map((t) => t.txId));
    expect(a.every((t) => /^card_0001_[0-9a-f]{24}$/.test(t.txId))).toBe(true);
  });

  it("does not take the id from the Buchungsreferenz, which counts per export", () => {
    const text = decodeCardCsv(bytes());
    // The same rows in a later export: every reference shifted by 30.
    const shifted = text.replace(
      /;"(\d+)";"(\d*)";"";"";"";""$/gm,
      (_m, ref: string, mcc: string) => `;"${Number(ref) + 30}";"${mcc}";"";"";"";""`,
    );
    expect(shifted).not.toBe(text);
    expect(parseCardCsv(shifted, NO_RULES).transactions.map((t) => t.txId)).toEqual(
      parse().transactions.map((t) => t.txId),
    );
  });

  it("marks the bills paid from the Girokonto", () => {
    const bills = parse().transactions.filter((t) => t.amountCents > 0);
    expect(bills.map((t) => [t.date, t.amountCents])).toEqual([
      ["2026-10-05", 2_499],
      ["2026-11-04", 5_639],
    ]);
    for (const b of bills) {
      expect(b.desc).toBe("Kreditkartenabrechnung");
      expect(b._addl).toBe(CARD_BILL_MARKER);
    }
  });

  it("puts the purchase date and the foreign amount into the remittance", () => {
    const sek = parse().transactions.find((t) => t.desc === "PARKEN CITY")!;
    expect(sek.amountCents).toBe(-336);
    expect(sek._remit).toBe("STOCKHOLM · Belegdatum 10.10.2026 · -38,00 SEK, Kurs 11,30");
  });

  it("categorises the bill with the keyword rules", () => {
    const { transactions, metas } = parseCardCsv(decodeCardCsv(bytes()), {
      catRules: [{ cat: "transfer", kw: [CARD_BILL_MARKER] }],
      recurringRules: [],
    });
    const byId = new Map(metas.map((m) => [m.txId, m.catOverride]));
    expect(
      transactions.filter((t) => byId.get(t.txId) === "transfer").map((t) => t.amountCents),
    ).toEqual([2_499, 5_639]);
  });

  it("refuses a CSV with another header", () => {
    const other = '"Datum";"Betrag"\n"01.10.26";"-1,00"\n';
    expect(isCardCsv(other)).toBe(false);
    expect(() => parseCardCsv(other, NO_RULES)).toThrow(CardCsvParseError);
  });

  it("refuses a cut-off row and names only its line number", () => {
    const text = decodeCardCsv(bytes());
    const cut = text.slice(0, text.indexOf("\n", text.indexOf("\n") + 1) - 20);
    expect(() => parseCardCsv(cut, NO_RULES)).toThrow(
      /^Zeile 2 der Kreditkarten-Datei ist unvollständig/,
    );
  });
});

describe("card bill on both accounts (ADR-0019, ADR-0020)", () => {
  // The Girokonto pays the card bill on 4 Nov; the card shows it as a credit.
  // A neutral „Umbuchung“ keyed on the bill marker takes both sides out, so
  // each purchase counts once: on the card, when it was made.
  let root: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "finance-card-csv-"));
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
    kvSet("fdv2_cat_rules", JSON.stringify([{ cat: "transfer", kw: [CARD_BILL_MARKER] }]));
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

  const parseOver = (body: Uint8Array | string, contentType: string) =>
    fetch(`${baseUrl}/api/import/parse`, {
      method: "POST",
      headers: { "content-type": contentType },
      // A Node `Buffer` is a `Uint8Array`, which `fetch` sends as is.
      body: body as BodyInit,
    });

  async function importFile(body: Uint8Array | string, contentType: string) {
    const res = await parseOver(body, contentType);
    expect(res.status).toBe(200);
    const parsed = (await res.json()) as ImportParseResult;
    const commit = await fetch(`${baseUrl}/api/import/commit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ transactions: parsed.transactions }),
    });
    expect(commit.status).toBe(200);
    return (await commit.json()) as { added: number; skipped: number };
  }

  const giro = () => fs.readFileSync(join(DIR, "girokonto-card-bill.camt053.xml"), "utf8");

  it("parses the export's raw bytes sent as text/csv", async () => {
    const res = await parseOver(bytes(), "text/csv");
    expect(res.status).toBe(200);
    const body = (await res.json()) as ImportParseResult;
    expect(body.transactions).toHaveLength(10);
    expect(body.meta.bank).toBe("Kreditkarte •••• 0001");
    expect(body.transactions.some((t) => t.desc.includes("für"))).toBe(true);
  });

  it("answers an empty or foreign CSV in German, without its content", async () => {
    const empty = await parseOver(new Uint8Array(), "text/csv");
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { error: string }).error).toMatch(/^Leere CSV-Datei/);
    const other = await parseOver(Buffer.from('"Datum";"Empfänger Geheim"\n'), "text/csv");
    expect(other.status).toBe(422);
    const msg = ((await other.json()) as { error: string }).error;
    expect(msg).toMatch(/^Unbekanntes CSV-Format/);
    expect(msg).not.toMatch(/Geheim/);
  });

  it("imports idempotently: a second import adds nothing", async () => {
    expect(await importFile(bytes(), "text/csv")).toMatchObject({ added: 10 });
    expect(await importFile(bytes(), "text/csv")).toMatchObject({ added: 0 });
  });

  it("counts each purchase once when the Girokonto pays the bill", async () => {
    await importFile(giro(), "application/xml");
    await importFile(bytes(), "text/csv");

    const dash = (await (
      await fetch(`${baseUrl}/api/stats/dashboard?month=2026-11`)
    ).json()) as DashboardStats;
    // November: the card's −30.00 purchase and the Girokonto's −20.00
    // groceries. Without the neutral category the bill would add −56.39 on
    // the Girokonto and +56.39 on the card, for October's purchases.
    expect(dash.incomeCents).toBe(0);
    expect(dash.expenseCents).toBe(-5_000);
    expect(dash.neutralInCents).toBe(5_639);
    expect(dash.neutralOutCents).toBe(-5_639);

    const oct = (await (
      await fetch(`${baseUrl}/api/stats/dashboard?month=2026-10`)
    ).json()) as DashboardStats;
    // October's card purchases, counted when they were booked.
    expect(oct.expenseCents).toBe(-5_639);

    const list = (await (
      await fetch(`${baseUrl}/api/stats/transactions?month=2026-11`)
    ).json()) as TransactionsStats;
    const rows = list.groups.flatMap((g) => g.transactions);
    expect(
      rows
        .filter((r) => r.neutral)
        .map((r) => r.amountCents)
        .sort(),
    ).toEqual([-5_639, 5_639]);
  });
});
