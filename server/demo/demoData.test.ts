// id: ADR-2026-12-31-z99
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseCAMTV8 } from "../ledger/camtParser.ts";
import { parseCardCsv } from "../ledger/cardCsvParser.ts";
import { parseDepotCsv } from "../ledger/depotCsvParser.ts";
import { parseDepotHoldingsCsv } from "../ledger/depotHoldingsParser.ts";
import { readDepotPositions } from "../ledger/depotStore.ts";
import { loadImportRules } from "../ledger/importMeta.ts";
import { readMetaMonth } from "../ledger/meta.ts";
import { listTxMonths, readTxRows } from "../ledger/tx.ts";
import { writeDemoData } from "./demoFinance.ts";
import { DEMO_MARKER_FILE, NotADemoFolderError } from "./demoFolder.ts";

const TODAY = "2026-03-02";
let root: string;
let demo: string;

const toImport = (name: string) =>
  fs.readFileSync(path.join(demo, "to-import", "finance", name), "utf-8");
const storedRows = () => listTxMonths().flatMap((m) => readTxRows(m));

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "finance-demo-"));
  demo = path.join(root, "demo");
  writeDemoData(demo, TODAY);
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("the demo folder", () => {
  it("stays unchanged when it has files and no marker", () => {
    const own = path.join(root, "own");
    fs.mkdirSync(path.join(own, "orgme"), { recursive: true });
    fs.writeFileSync(path.join(own, "orgme", "note.md"), "mine");
    expect(() => writeDemoData(own, TODAY)).toThrow(NotADemoFolderError);
    expect(fs.readdirSync(own)).toEqual(["orgme"]);
    expect(fs.readFileSync(path.join(own, "orgme", "note.md"), "utf-8")).toBe("mine");
  });

  it("keeps the parts of the other programs", () => {
    const journal = path.join(demo, "orgme", "journal.md");
    fs.writeFileSync(journal, "OrgMe");
    writeDemoData(demo, TODAY);
    expect(fs.existsSync(path.join(demo, DEMO_MARKER_FILE))).toBe(true);
    expect(fs.readFileSync(journal, "utf-8")).toBe("OrgMe");
  });
});

describe("the bookings of the demo data", () => {
  it("cover twelve months and stop 7 days before today", () => {
    expect(listTxMonths()).toHaveLength(11);
    const last = storedRows()
      .map((t) => t.date)
      .sort()
      .at(-1)!;
    expect(last <= "2026-02-23").toBe(true);
  });

  it("have a category from a rule or a keyword, and the rent a series", () => {
    const metas = listTxMonths().flatMap((m) => readMetaMonth(m));
    const cats = new Set(metas.map((m) => m.catOverride));
    for (const cat of ["housing", "food", "sub", "own-accounts", "transport"])
      expect(cats).toContain(cat);
    expect(metas.filter((m) => m.seriesId)).toHaveLength(11);
  });

  it("overlap each file to import, which also brings new rows", () => {
    const rules = loadImportRules();
    const files = [
      parseCAMTV8(toImport("girokonto.xml"), rules.catRules),
      parseCardCsv(toImport("umsatz-kreditkarte.csv"), rules),
      parseDepotCsv(toImport("depot-kontoumsaetze.csv"), rules),
    ];
    const stored = new Set(storedRows().map((t) => t.txId));
    const rows = files.flatMap((f) => f.transactions);
    expect(rows.some((t) => stored.has(t.txId))).toBe(true);
    expect(rows.some((t) => !stored.has(t.txId))).toBe(true);
  });

  it("include one damaged bank file", () => {
    expect(() => parseCAMTV8(toImport("girokonto-abgeschnitten.xml"), [])).toThrow();
  });

  it("hold the depot of the holdings file", () => {
    expect(parseDepotHoldingsCsv(toImport("depot-bestand.csv"))).toEqual(readDepotPositions());
  });
});

describe("the invoices of the demo data", () => {
  it("have one payment on the checking account", () => {
    const paid = storedRows().filter((t) => JSON.stringify(t).includes("Rechnung 1010001"));
    expect(paid.map((t) => t.amountCents)).toEqual([53_300]);
  });
});
