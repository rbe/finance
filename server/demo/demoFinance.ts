import fs from "node:fs";
import path from "node:path";
import { kvGet, kvSet } from "../core/kv.ts";
import { setLedgerDataRoot } from "../core/ledgerDataRoot.ts";
import { seedDefaults } from "../core/seed.ts";
import { parseCAMTV8 } from "../ledger/camtParser.ts";
import { CARD_BILL_MARKER, parseCardCsv } from "../ledger/cardCsvParser.ts";
import { parseDepotCsv } from "../ledger/depotCsvParser.ts";
import { parseDepotHoldingsCsv } from "../ledger/depotHoldingsParser.ts";
import { writeDepotPositions } from "../ledger/depotStore.ts";
import { commitImport } from "../ledger/importCommit.ts";
import { loadImportRules } from "../ledger/importMeta.ts";
import { DEPOT_DEPOSIT_DESC, DEPOT_TRADE_MARKER } from "../../shared/ledger/depot.ts";
import type { CatRule } from "../../shared/ledger/categorize.ts";
import type { Category, RecurringRule, Transaction } from "../../shared/kernel/types.ts";
import {
  accountBookings,
  cardBookings,
  depotRows,
  holdings,
  imported,
  stillToImport,
} from "./demoBookings.ts";
import {
  camtStatement,
  cardExport,
  depotExport,
  holdingsExport,
  type DemoBooking,
} from "./demoStatements.ts";
import { prepareDemoFolders, type DemoFolders } from "./demoFolder.ts";
import { demoRecordId } from "./demoWorld.ts";

const OPENING_CENTS = 250_000;

/** Money between the own accounts of Alex counts in no total (ADR-0019). */
const OWN_ACCOUNTS: Category = {
  id: "own-accounts",
  label: "Umbuchungen",
  icon: "ArrowLeftRight",
  budgetCents: 0,
  color: "#94a3b8",
  neutral: true,
};

const OWN_ACCOUNT_RULE: CatRule = {
  cat: OWN_ACCOUNTS.id,
  kw: [CARD_BILL_MARKER, DEPOT_TRADE_MARKER, DEPOT_DEPOSIT_DESC, "Depot-Übertrag"],
};

/** The invented streaming service joins the seeded keywords of its category. */
const withStreaming = (rule: CatRule): CatRule =>
  rule.cat === "sub" ? { ...rule, kw: [...rule.kw, "musterflix"] } : rule;

function rentRule(today: string): RecurringRule {
  const twoYearsAgo = Number(today.slice(0, 4)) - 2;
  return {
    id: demoRecordId(2, 1),
    label: "Miete",
    direction: "expense",
    defaultCat: "housing",
    match: {
      counterpartyName: "Hausverwaltung Lindenhof",
      expectedAmountCents: -98_000,
      amountTolerancePct: 5,
      dateTolerance: 5,
    },
    schedule: { kind: "monthly", dayOfMonth: 1 },
    active: true,
    startMonth: `${twoYearsAgo}-01`,
    logicalMonthPolicy: "scheduledMonth",
    deduplicateStats: false,
    projectFuture: true,
  };
}

const seededList = <T>(key: string) => JSON.parse(kvGet(key) ?? "[]") as T[];

function writeRules(today: string): void {
  seedDefaults();
  // The own accounts stand first, because the first keyword match wins.
  const catRules = [OWN_ACCOUNT_RULE, ...seededList<CatRule>("fdv2_cat_rules").map(withStreaming)];
  const cats = [...seededList<Category>("fdv2_cats"), OWN_ACCOUNTS];
  kvSet("fdv2_cat_rules", JSON.stringify(catRules));
  kvSet("fdv2_cats", JSON.stringify(cats));
  kvSet("fdv2_recurring_rules", JSON.stringify([rentRule(today)]));
}

/** The bookings as the import stores them: parsed, categorised, by month. */
function importStatements(today: string): void {
  const rules = loadImportRules();
  const account = camtStatement(OPENING_CENTS, imported(accountBookings(today), today));
  const card = cardExport(imported(cardBookings(today), today));
  const depot = depotExport(imported(depotRows(today), today));
  const transactions: Transaction[] = [
    ...parseCAMTV8(account, rules.catRules, rules.recurringRules).transactions,
    ...parseCardCsv(card, rules).transactions,
    ...parseDepotCsv(depot, rules).transactions,
  ];
  const { failures } = commitImport({ transactions, picks: {}, remove: [] }, rules);
  if (failures.length > 0) throw new Error(`Import der Testdaten: ${failures[0]!.error}`);
}

const total = (rows: readonly DemoBooking[]) => rows.reduce((sum, r) => sum + r.amountCents, 0);

/** The latest bank files: some rows are new, some are stored already. */
function writeFilesToImport(folder: string, today: string): void {
  const account = accountBookings(today);
  const open = stillToImport(account, today);
  const before = account.slice(0, account.length - open.length);
  const camt = camtStatement(OPENING_CENTS + total(before), open);
  const files: Record<string, string> = {
    "girokonto.xml": camt,
    "girokonto-abgeschnitten.xml": camt.slice(0, camt.length / 2),
    "umsatz-kreditkarte.csv": cardExport(stillToImport(cardBookings(today), today)),
    "depot-kontoumsaetze.csv": depotExport(stillToImport(depotRows(today), today)),
    "depot-bestand.csv": holdingsExport(holdings(today), today),
  };
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), text);
}

/**
 * Writes invented data around `today` into the demo folder `dir`: twelve
 * months of bookings, a depot, and bank files that wait for the import.
 */
export function writeDemoData(dir: string, today: string): DemoFolders {
  const folders = prepareDemoFolders(dir);
  setLedgerDataRoot(folders.dataFolder);
  writeRules(today);
  importStatements(today);
  writeDepotPositions(parseDepotHoldingsCsv(holdingsExport(holdings(today), today)));
  writeFilesToImport(folders.toImport, today);
  return folders;
}
