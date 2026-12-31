// id: ADR-0021
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeCardCsv, isCardCsv } from "../server/ledger/cardCsvParser.ts";
import {
  DEPOT_CSV_HEADER,
  DEPOT_TRADE_MARKER,
  DepotCsvParseError,
  isDepotCsv,
  parseDepotCsv,
} from "../server/ledger/depotCsvParser.ts";
import type {
  DashboardStats,
  ImportCommitResponse,
  ParseMeta,
  Transaction,
  TransactionsStats,
  TxMeta,
} from "../shared/kernel/types.ts";

type ImportParseResult = {
  transactions: Transaction[];
  metas: TxMeta[];
  meta: ParseMeta;
};

/**
 * The depot cash-account CSV export (ADR-0021).
 * `fixtures/real-world/depot-cash.csv` is synthetic (invented securities,
 * amounts, order numbers and holder) but has the export's exact shape: UTF-8
 * with BOM, LF, unquoted fields, oldest row first, padded with runs of spaces.
 * 15 rows: 14 „gebucht“ and one „storniert“ deposit that the bank booked
 * again two days later. The reference account is the Girokonto of
 * `month-statement.camt053.xml`.
 *
 * October: deposits +500.00 and +1,200.00, purchases −250.00 and 2 × −49.99,
 * settlement +0.35, dividend +12.50. November: purchase −1,050.00, sale
 * +130.00, settlement +0.20, tax +3.17 and +1.05, payouts −100.00 and −50.00.
 */

const DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures/real-world");
const GIRO = "DE00500000000000000001";
const HEADER = DEPOT_CSV_HEADER.join(";");
const BOM = String.fromCharCode(0xfeff);
const bytes = () => fs.readFileSync(join(DIR, "depot-cash.csv"));
const text = () => decodeCardCsv(bytes());
const NO_RULES = { catRules: [], recurringRules: [] };
const parse = (csv = text()) => parseDepotCsv(csv, NO_RULES);
const one = (row: string) => parse(`${HEADER}\n${row}\n`).transactions[0]!;
const sumOf = (rows: Transaction[]) => rows.reduce((s, t) => s + t.amountCents, 0);
const byDesc = (desc: string) => parse().transactions.filter((t) => t.desc === desc);

describe("parseDepotCsv", () => {
  it("is recognised by its exact header, with or without the BOM", () => {
    const raw = bytes();
    expect([raw[0], raw[1], raw[2]]).toEqual([0xef, 0xbb, 0xbf]);
    expect(isDepotCsv(raw.toString("utf8"))).toBe(true);
    expect(isDepotCsv(text())).toBe(true);
    expect(isCardCsv(text())).toBe(false);
    expect(isDepotCsv(`${HEADER};Saldo\n`)).toBe(false);
  });

  it("reads every booked row, oldest first, and skips the cancelled one", () => {
    const { transactions, meta } = parse();
    expect(transactions).toHaveLength(14);
    expect(transactions[0]!.date).toBe("2026-10-01");
    expect(transactions.at(-1)!.date).toBe("2026-11-18");
    expect(sumOf(transactions)).toBe(29_729);
    expect(transactions.every((t) => Number.isInteger(t.amountCents))).toBe(true);
    expect(transactions.every((t) => t._payMethod === "Depot")).toBe(true);
    expect(meta).toEqual({
      iban: "",
      bank: "Depot-Verrechnungskonto",
      openBal: null,
      closeBal: null,
    });
    // The storniert deposit of 20 Oct is gone; its re-booking of 22 Oct stays.
    expect(transactions.some((t) => t.date === "2026-10-20")).toBe(false);
    expect(transactions.filter((t) => t.amountCents === 120_000).map((t) => t.date)).toEqual([
      "2026-10-22",
    ]);
  });

  it("maps a deposit from the reference account", () => {
    const [first, second] = byDesc("Einzahlung vom Referenzkonto");
    expect(first).toMatchObject({
      date: "2026-10-01",
      amountCents: 50_000,
      _dbtrIban: GIRO,
      _remit: "Sparplan Depot",
    });
    expect(first!._cdtrIban).toBeUndefined();
    expect(first!._addl).toBeUndefined();
    expect(second!._remit).toBe("Einzahlung/Depot");
  });

  it("maps a payout to the reference account, with or without the colon", () => {
    const payouts = byDesc("Auszahlung auf Referenzkonto");
    expect(payouts.map((t) => [t.amountCents, t._cdtrIban, t._remit])).toEqual([
      [-10_000, GIRO, "1abc End to end Referenz: 1234567"],
      [-5_000, GIRO, "2def End to end Referenz: 1234568"],
    ]);
    // Without the IBAN column, the IBAN in the text is the counterparty.
    const row = `17.11.2026;17.11.2026;-1,00;;gebucht;Max Mustermann ${GIRO} MUSTDEFFXXX Auszahlung auf Referenzkonto 1abc End to end Referenz: 1;`;
    expect(one(row)._cdtrIban).toBe(GIRO);
  });

  it("maps purchases and a sale, and marks them as trades", () => {
    const buy = byDesc("Kauf MUSTER AG")[0]!;
    expect(buy).toMatchObject({
      date: "2026-10-02",
      amountCents: -25_000,
      _valDate: "2026-10-06",
      _remit: "ISIN DE000TEST0A1 · 10 Stück · Order 100000001",
      _addl: DEPOT_TRADE_MARKER,
    });
    const sell = byDesc("Verkauf MUSTER AG")[0]!;
    expect(sell).toMatchObject({
      amountCents: 13_000,
      _remit: "ISIN DE000TEST0A1 · 5 Stück · Order 10000003",
      _addl: DEPOT_TRADE_MARKER,
    });
    expect(buy._cdtrIban ?? buy._dbtrIban).toBeUndefined();
  });

  it("maps a fraction order with its decimal quantity", () => {
    const fractions = parse().transactions.filter((t) => t._remit?.endsWith("Bruchstücke"));
    expect(fractions).toHaveLength(2);
    expect(fractions[0]).toMatchObject({
      desc: "Kauf MUSTER WELT ETF",
      amountCents: -4_999,
      _remit: "ISIN IE00TEST0B22 · 1,524 Stück · Bruchstücke",
      _addl: DEPOT_TRADE_MARKER,
    });
  });

  it("maps the securities settlements as trades", () => {
    expect(byDesc("WP-Abrechnung Kauf MUSTER AG")[0]).toMatchObject({
      amountCents: 35,
      _remit: "ISIN DE000TEST0A1 · 10 Stück",
      _addl: DEPOT_TRADE_MARKER,
    });
    expect(byDesc("WP-Abrechnung Verkauf MUSTER AG")[0]).toMatchObject({
      amountCents: 20,
      _remit: "ISIN DE000TEST0A1 · 5 Stück",
      _addl: DEPOT_TRADE_MARKER,
    });
  });

  it("maps a dividend and the tax refunds as income, without the marker", () => {
    const dividend = byDesc("Dividende MUSTER AG")[0]!;
    expect(dividend).toMatchObject({
      amountCents: 1_250,
      _remit: "ISIN DE000TEST0A1 · 10 Stück",
    });
    expect(dividend._addl).toBeUndefined();
    const tax = parse().transactions.filter((t) => t.desc.startsWith("Steuerausgleich"));
    expect(tax.map((t) => [t.desc, t.amountCents, t._addl])).toEqual([
      ["Steuerausgleich", 317, undefined],
      ["Steuerausgleich: 10 MUSTER", 105, undefined],
    ]);
    expect(parse().transactions.filter((t) => t._addl === DEPOT_TRADE_MARKER)).toHaveLength(7);
  });

  it("keeps an unknown kind of booking, with its text collapsed", () => {
    const tx = one("19.11.2026;19.11.2026;-2,50;;gebucht;Depotgebühr     4. Quartal;");
    expect(tx).toMatchObject({
      desc: "Depotgebühr 4. Quartal",
      amountCents: -250,
    });
    expect(tx._addl).toBeUndefined();
    expect(tx._remit).toBeUndefined();
  });

  it("reads the thousands dot and a `;` inside the purpose", () => {
    const tx = one(
      `01.12.2026;01.12.2026;1.234,56;;gebucht;Gutschrift: MAX MUSTERMANN ${GIRO} MUSTDEFFXXX Dezember; Sparen;`,
    );
    expect(tx.amountCents).toBe(123_456);
    expect(tx._remit).toBe("Dezember; Sparen");
  });

  it("keeps two identical rows of one day as two rows with stable ids", () => {
    const a = parse().transactions;
    const b = parse().transactions;
    const twins = a.filter((t) => t._remit?.endsWith("Bruchstücke"));
    expect(twins[0]!.txId).not.toBe(twins[1]!.txId);
    expect(new Set(a.map((t) => t.txId)).size).toBe(14);
    expect(b.map((t) => t.txId)).toEqual(a.map((t) => t.txId));
    expect(a.every((t) => /^depot_[0-9a-f]{24}$/.test(t.txId))).toBe(true);
  });

  it("gives a row the same id wherever the other rows stand", () => {
    const [, ...rows] = text().trimEnd().split("\n");
    // A later export: the three oldest rows gone, the rest newest first,
    // CRLF line ends and a new row on top.
    const later = [
      HEADER,
      "24.11.2026;24.11.2026;7,00;;gebucht;Steuerausgleich;",
      ...rows.slice(3).reverse(),
    ].join("\r\n");
    const before = new Map(parse().transactions.map((t) => [t.txId, t]));
    const after = parse(later).transactions;
    expect(after).toHaveLength(12);
    const known = after.filter((t) => before.has(t.txId));
    expect(known).toHaveLength(11);
    for (const t of known) expect(t).toEqual(before.get(t.txId));
    // The input was newest first; the result is oldest first.
    const dates = after.map((t) => t.date);
    expect(dates).toEqual([...dates].sort());
    expect(dates[0]).toBe("2026-10-02");
    expect(dates.at(-1)).toBe("2026-11-24");
  });

  it("builds the id from Datum, Valuta, amount with its sign, and the IBAN column", () => {
    const base = "01.12.2026;01.12.2026;5,00;;gebucht;Steuerausgleich;";
    const variants = [
      base,
      "02.12.2026;01.12.2026;5,00;;gebucht;Steuerausgleich;", // Datum
      "01.12.2026;03.12.2026;5,00;;gebucht;Steuerausgleich;", // Valuta
      "01.12.2026;01.12.2026;6,00;;gebucht;Steuerausgleich;", // amount
      "01.12.2026;01.12.2026;-5,00;;gebucht;Steuerausgleich;", // sign
      "01.12.2026;01.12.2026;5,00;;gebucht;Steuerausgleich;INTERN", // IBAN column
    ];
    // Each row alone: six different ids.
    const alone = variants.map((row) => one(row).txId);
    expect(new Set(alone).size).toBe(variants.length);
    // In one file, in either order, every row keeps the id it has alone.
    const idsOf = (rows: string[]) =>
      parse([HEADER, ...rows].join("\n"))
        .transactions.map((t) => t.txId)
        .sort();
    expect(idsOf(variants)).toEqual([...alone].sort());
    expect(idsOf([...variants].reverse())).toEqual([...alone].sort());
  });

  it("gives a padded row the id of the same row with single spaces, LF or CRLF", () => {
    const padded =
      "02.10.2026;06.10.2026;-250,00;;gebucht;Order Nr 100000001 ISIN DE000TEST0A1 - Kauf  (MUSTER AG              ISIN DE000TEST0A1 STK              10);INTERN";
    const collapsed = padded.replace(/ {2,}/g, " ");
    expect(collapsed).not.toBe(padded);
    const id = one(padded).txId;
    expect(one(collapsed).txId).toBe(id);
    expect(parse(`${HEADER}\r\n${padded}\r\n`).transactions[0]!.txId).toBe(id);
    expect(parse().transactions.map((t) => t.txId)).toContain(id);
  });

  it("categorises through the keyword rules", () => {
    const { transactions, metas } = parseDepotCsv(text(), {
      catRules: [{ cat: "transfer", kw: [DEPOT_TRADE_MARKER] }],
      recurringRules: [],
    });
    const cat = new Map(metas.map((m) => [m.txId, m.catOverride]));
    expect(transactions.filter((t) => cat.get(t.txId) === "transfer")).toHaveLength(7);
  });

  it("refuses a CSV with another header", () => {
    const other = "Datum;Betrag\n01.10.2026;-1,00\n";
    expect(isDepotCsv(other)).toBe(false);
    expect(() => parse(other)).toThrow(DepotCsvParseError);
    expect(() => parse(other)).toThrow(/^Unbekanntes CSV-Format/);
  });

  it("refuses an unreadable amount and names only its line number", () => {
    const bad = `${HEADER}\n01.10.2026;01.10.2026;1,00;;gebucht;Steuerausgleich;\n02.10.2026;02.10.2026;zwölf;;gebucht;Geheimtext;\n`;
    expect(() => parse(bad)).toThrow(DepotCsvParseError);
    expect(() => parse(bad)).toThrow(/^Zeile 3: Betrag nicht lesbar/);
    expect(() => parse(bad)).not.toThrow(/Geheimtext|zwölf/);
    // A booked row needs its Betrag; „Betrag storniert“ does not replace it.
    const empty = `${HEADER}\n02.10.2026;02.10.2026;;5,00;gebucht;Steuerausgleich;\n`;
    expect(() => parse(empty)).toThrow(/^Zeile 2: Betrag nicht lesbar/);
  });

  it("refuses a Betrag in any other shape than the export's instead of rounding it", () => {
    for (const betrag of ["12,345", "1.234", "12.5", "12", "1234,56", "+5,00"]) {
      const row = `${HEADER}\n02.10.2026;02.10.2026;${betrag};;gebucht;Steuerausgleich;\n`;
      expect(() => parse(row), betrag).toThrow(/^Zeile 2: Betrag nicht lesbar/);
    }
    for (const [betrag, cents] of [
      ["0,05", 5],
      ["-12,34", -1_234],
      ["1.234.567,89", 123_456_789],
    ] as const) {
      expect(one(`02.10.2026;02.10.2026;${betrag};;gebucht;Steuerausgleich;`).amountCents).toBe(
        cents,
      );
    }
  });

  it("refuses a cut-off row and an unknown status by line number", () => {
    expect(() => parse(`${HEADER}\n01.10.2026;01.10.2026;1,00;;geb`)).toThrow(
      /^Zeile 2 der Depot-Datei ist unvollständig/,
    );
    const odd = `${HEADER}\n01.10.2026;01.10.2026;1,00;;vorgemerkt;Geheimtext;\n`;
    expect(() => parse(odd)).toThrow(/^Zeile 2: unbekannter Status/);
    expect(() => parse(odd)).not.toThrow(/Geheimtext|vorgemerkt/);
  });

  it("counts a row without a readable Datum instead of importing it", () => {
    const { transactions, meta } = parse(
      `${HEADER}\n;01.10.2026;1,00;;gebucht;Steuerausgleich;\n31.02.2026;;2,00;;gebucht;Steuerausgleich;\n01.10.2026;;3,00;;gebucht;Steuerausgleich;\n`,
    );
    expect(transactions.map((t) => t.amountCents)).toEqual([300]);
    expect(transactions[0]!._valDate).toBeUndefined();
    expect(meta.skippedNoDateCount).toBe(2);
  });

  // ADR-0021 decision 7: a „storniert“ row names the id it had as „gebucht“.
  const idsOf = (csv: string) => parse(`${HEADER}\n${csv}\n`).transactions.map((t) => t.txId);
  const cancelledIdsOf = (csv: string) =>
    parse(`${HEADER}\n${csv}\n`).cancellations.map((c) => c.txId);
  const PAYOUT =
    "Auszahlung auf Referenzkonto DE00500000000000000001 MUSTDEFFXXX Auszahlung auf Referenzkonto: 1abc";

  it("names the booked id of a cancelled row, for a credit and a debit", () => {
    const deposit = "20.10.2026;20.10.2026;1.200,00;;gebucht;Gutschrift: X;";
    const payout = `03.11.2026;03.11.2026;-100,00;;gebucht;${PAYOUT};`;
    const [depositId] = idsOf(deposit);
    const [payoutId] = idsOf(payout);

    expect(cancelledIdsOf("20.10.2026;20.10.2026;;1.200,00;storniert;Gutschrift: X;")).toContain(
      depositId,
    );
    // The sign of „Betrag storniert“ is not known: both match.
    for (const amount of ["100,00", "-100,00"])
      expect(cancelledIdsOf(`03.11.2026;03.11.2026;;${amount};storniert;${PAYOUT};`)).toContain(
        payoutId,
      );
    expect(
      parse(`${HEADER}\n20.10.2026;20.10.2026;;1.200,00;storniert;Gutschrift: X;\n`)
        .cancellations[0]!.date,
    ).toBe("2026-10-20");
  });

  it("names the cancelled one of two identical rows by the id the booked one does not take", () => {
    const row = "01.10.2026;01.10.2026;-49,99;;gebucht;Steuerausgleich;";
    const [first, second] = idsOf(`${row}\n${row}`);
    const cancelled = row.replace("-49,99;;gebucht", ";-49,99;storniert");
    // Either order in the later export: the booked row keeps the first id.
    expect(idsOf(`${cancelled}\n${row}`)).toEqual([first]);
    expect(cancelledIdsOf(`${cancelled}\n${row}`)).toContain(second);
    expect(cancelledIdsOf(`${cancelled}\n${row}`)).not.toContain(first);
  });

  it("names no id for a cancelled row without a readable amount or Datum, and still imports the rest", () => {
    const { transactions, cancellations } = parse(
      `${HEADER}\n01.10.2026;01.10.2026;;x;storniert;Geheimtext;\n;01.10.2026;;1,00;storniert;Steuerausgleich;\n01.10.2026;01.10.2026;3,00;;gebucht;Steuerausgleich;\n`,
    );
    expect(cancellations).toEqual([]);
    expect(transactions).toHaveLength(1);
  });
});

describe("depot cash account over HTTP (ADR-0019, ADR-0021)", () => {
  let root: string;
  let server: Server;
  let baseUrl: string;
  let setRules: (kw: string[]) => void;

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "finance-depot-csv-"));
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
    setRules = (kw) => kvSet("fdv2_cat_rules", JSON.stringify([{ cat: "transfer", kw }]));
    setRules([]);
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

  const parseOver = (body: Uint8Array<ArrayBuffer> | string, contentType = "text/csv") =>
    fetch(`${baseUrl}/api/import/parse`, {
      method: "POST",
      headers: { "content-type": contentType },
      // A Node `Buffer` is a `Uint8Array`, which `fetch` sends as is.
      body: body as BodyInit,
    });

  async function importFile(body: Uint8Array<ArrayBuffer> | string = bytes()) {
    const res = await parseOver(body);
    expect(res.status).toBe(200);
    const parsed = (await res.json()) as ImportParseResult;
    const commit = await fetch(`${baseUrl}/api/import/commit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // Every cancelled stored row stays ticked, as the preview offers it.
      body: JSON.stringify({
        transactions: parsed.transactions,
        remove: (parsed.meta.cancelledStored ?? []).map(({ month, txId }) => ({
          month,
          txId,
        })),
      }),
    });
    expect(commit.status).toBe(200);
    return (await commit.json()) as ImportCommitResponse;
  }

  const dashboard = async (month: string) =>
    (await (await fetch(`${baseUrl}/api/stats/dashboard?month=${month}`)).json()) as DashboardStats;

  it("parses the export's raw bytes sent as text/csv", async () => {
    const res = await parseOver(bytes());
    expect(res.status).toBe(200);
    const body = (await res.json()) as ImportParseResult;
    expect(body.transactions).toHaveLength(14);
    expect(body.metas).toHaveLength(14);
    expect(body.meta.bank).toBe("Depot-Verrechnungskonto");
    expect(body.transactions.map((t) => t.txId)).toEqual(parse().transactions.map((t) => t.txId));
  });

  it("parses the export sent as plain text, too", async () => {
    const res = await parseOver(bytes(), "text/plain");
    expect(res.status).toBe(200);
    const body = (await res.json()) as ImportParseResult;
    expect(body.transactions).toHaveLength(14);
  });

  it("answers a foreign CSV and a bad row in German, without their content", async () => {
    const other = await parseOver(Buffer.from("Datum;Empfänger Geheim\n"));
    expect(other.status).toBe(422);
    const msg = ((await other.json()) as { error: string }).error;
    expect(msg).toMatch(/^Unbekanntes CSV-Format/);
    expect(msg).toMatch(/Kreditkarten-Export/);
    expect(msg).toMatch(/Depot-Kontoumsätze/);
    expect(msg).not.toMatch(/Geheim/);

    const bad = await parseOver(
      Buffer.from(`${BOM}${HEADER}\n01.10.2026;01.10.2026;x;;gebucht;Geheimtext;\n`),
    );
    expect(bad.status).toBe(422);
    const badMsg = ((await bad.json()) as { error: string }).error;
    expect(badMsg).toMatch(/^Zeile 2: Betrag nicht lesbar/);
    expect(badMsg).not.toMatch(/Geheim/);
  });

  it("imports idempotently: a second import adds nothing", async () => {
    expect(await importFile()).toMatchObject({ added: 14 });
    expect(await importFile()).toMatchObject({ added: 0, skipped: 14 });
  });

  const storedRows = async () =>
    (
      await Promise.all(
        ["2026-10", "2026-11"].map(
          async (month) =>
            (await (
              await fetch(`${baseUrl}/api/stats/transactions?month=${month}`)
            ).json()) as TransactionsStats,
        ),
      )
    ).flatMap((s) => s.groups.flatMap((g) => g.transactions));

  it("adds only the new row of a later, overlapping export", async () => {
    expect(await importFile()).toMatchObject({ added: 14 });
    const [, ...rows] = text().trimEnd().split("\n");
    // The three oldest rows gone, the rest newest first, CRLF, one new row.
    const later = [
      HEADER,
      "24.11.2026;24.11.2026;7,00;;gebucht;Steuerausgleich;",
      ...rows.slice(3).reverse(),
    ].join("\r\n");
    expect(await importFile(Buffer.from(BOM + later))).toMatchObject({
      added: 1,
      skipped: 11,
    });
    const stored = await storedRows();
    expect(stored).toHaveLength(15);
    expect(new Set(stored.map((r) => r.txId)).size).toBe(15);
    expect(sumOf(stored)).toBe(29_729 + 700);
  });

  // ADR-0021 decision 7: a row the bank cancels after an import is found by
  // the id it had as booked, offered ticked, and deleted with the import.
  it("removes a stored row that a later export lists as storniert, and its total", async () => {
    expect(await importFile()).toMatchObject({ added: 14 });
    const booked =
      "15.10.2026;15.10.2026;12,50;;gebucht;Coupons/Dividende: MUSTER AG ISIN DE000TEST0A1 STK              10 30000001;";
    const cancelled = booked.replace("12,50;;gebucht", ";12,50;storniert");
    expect(text()).toContain(booked);
    const later = Buffer.from(BOM + text().replace(booked, cancelled));

    const preview = (await (await parseOver(later)).json()) as ImportParseResult;
    expect(preview.meta.cancelledStored).toEqual([
      {
        month: "2026-10",
        txId: parse().transactions.find((t) => t.date === "2026-10-15")!.txId,
        date: "2026-10-15",
        amountCents: 1_250,
        desc: "Dividende MUSTER AG",
      },
    ]);
    expect(await importFile(later)).toEqual({
      added: 0,
      skipped: 13,
      removed: 1,
      failures: [],
    });
    expect(await storedRows()).toHaveLength(13);
    expect((await dashboard("2026-10")).incomeCents).toBe(171_285 - 1_250);
    // Nothing is left to offer once the row is gone.
    const again = (await (await parseOver(later)).json()) as ImportParseResult;
    expect(again.meta.cancelledStored).toBeUndefined();
  });

  it("offers nothing for a cancelled row that no import stored", async () => {
    const res = await parseOver(bytes());
    const body = (await res.json()) as ImportParseResult;
    expect(body.meta.cancelledStored).toBeUndefined();
  });

  it("counts every row while no neutral keyword is set", async () => {
    await importFile();
    const oct = await dashboard("2026-10");
    expect(oct.incomeCents).toBe(171_285);
    expect(oct.expenseCents).toBe(-34_998);
    expect(oct.neutralInCents).toBe(0);
    expect(oct.neutralOutCents).toBe(0);
  });

  it("takes purchases, sales and settlements out with the one trade keyword", async () => {
    setRules([DEPOT_TRADE_MARKER]);
    await importFile();

    const oct = await dashboard("2026-10");
    // Deposits +1,700.00 and the dividend +12.50 stay; the three purchases
    // and the settlement's +0.35 are neutral.
    expect(oct.incomeCents).toBe(171_250);
    expect(oct.expenseCents).toBe(0);
    expect(oct.neutralInCents).toBe(35);
    expect(oct.neutralOutCents).toBe(-34_998);

    const nov = await dashboard("2026-11");
    // Tax refunds +4.22 are income; the payouts −150.00 still count.
    expect(nov.incomeCents).toBe(422);
    expect(nov.expenseCents).toBe(-15_000);
    expect(nov.neutralInCents).toBe(13_020);
    expect(nov.neutralOutCents).toBe(-105_000);
  });

  it("takes deposits and payouts out with the Girokonto's IBAN as keyword", async () => {
    // Typed the way a bank prints it; `autoCategory` ignores the spaces.
    setRules(["DE00 5000 0000 0000 0000 01"]);
    await importFile();

    const oct = await dashboard("2026-10");
    expect(oct.incomeCents).toBe(1_285);
    expect(oct.expenseCents).toBe(-34_998);
    expect(oct.neutralInCents).toBe(170_000);
    expect(oct.neutralOutCents).toBe(0);

    const nov = await dashboard("2026-11");
    expect(nov.neutralOutCents).toBe(-15_000);
    expect(nov.neutralInCents).toBe(0);
  });

  it("leaves dividends and tax refunds as the depot's only income with both keywords", async () => {
    setRules([DEPOT_TRADE_MARKER, GIRO]);
    await importFile();

    const oct = await dashboard("2026-10");
    expect(oct.incomeCents).toBe(1_250);
    expect(oct.expenseCents).toBe(0);
    const nov = await dashboard("2026-11");
    expect(nov.incomeCents).toBe(422);
    expect(nov.expenseCents).toBe(0);
    expect(nov.neutralInCents).toBe(13_020);
    expect(nov.neutralOutCents).toBe(-120_000);

    const list = (await (
      await fetch(`${baseUrl}/api/stats/transactions?month=2026-11`)
    ).json()) as TransactionsStats;
    const rows = list.groups.flatMap((g) => g.transactions);
    // Neutral rows stay listed.
    expect(rows).toHaveLength(7);
    expect(
      rows
        .filter((r) => !r.neutral)
        .map((r) => r.desc)
        .sort(),
    ).toEqual(["Steuerausgleich", "Steuerausgleich: 10 MUSTER"]);
  });
});
