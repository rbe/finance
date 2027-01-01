// id: ADR-0001
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";
import type {
  Transaction,
  TxMeta,
  Category,
  RecurringRule,
  DashboardStats,
  TransactionsStats,
  JahresansichtStats,
  KategorieStats,
  RecurringStats,
} from "../../shared/kernel/types.ts";

/**
 * Integration harness for the stats routes (ORGME-STATS-WRITE-ON-READ regression).
 *
 * `core/kv.ts` and `core/ledgerDataRoot.ts` hold module-scoped state, so each
 * test resets modules and points the ledger root at a fresh temp dir. Stats KV
 * (`fdv2_cats`, `fdv2_recurring_rules`) is seeded through `kvSet`; tx/meta month
 * files are written directly to disk to model a realistic pre-existing month.
 */
async function startStatsServer(root: string) {
  vi.resetModules();
  const { setLedgerDataRoot } = await import("../core/ledgerDataRoot.ts");
  setLedgerDataRoot(root);
  fs.mkdirSync(root, { recursive: true });

  const { kvSet } = await import("../core/kv.ts");
  const { statsRouter } = await import("./statsRoutes.ts");
  const { recurringRouter } = await import("./recurringRoutes.ts");
  const { apiErrorHandler } = await import("../core/errorHandler.ts");

  const app = express();
  app.use(express.json());
  app.use("/api/stats", statsRouter);
  app.use("/api/recurring", recurringRouter);
  // As in server/index.ts: a thrown error becomes JSON `{ error }`.
  app.use(apiErrorHandler);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}`, kvSet };
}

// ── Fixtures ─────────────────────────────────────────────────────────────────

const RULE_ID = "rule_test_child";

const SEED_CATS: Category[] = [
  // Money is integer cents (ADR-0016): 300 € budget → 30_000.
  {
    id: "family",
    label: "Familie",
    icon: "F",
    budgetCents: 30_000,
    color: "#111111",
  },
  {
    id: "other",
    label: "Sonstiges",
    icon: "O",
    budgetCents: 0,
    color: "#222222",
  },
];

// Monthly club fee of −123,00 € (−12_300 cents); day 15. Dedup on so a same-month double booking
// (weekend-shifted) collapses to one. logicalMonthPolicy "calendar" keeps both
// in their calendar month 2026-03. projectFuture off → no ExpectedOccurrence.
const SEED_RULES: RecurringRule[] = [
  {
    id: RULE_ID,
    label: "Beitrag",
    direction: "expense",
    defaultCat: "family",
    match: {
      expectedAmountCents: -12_300,
      amountTolerancePct: 5,
      dateTolerance: 5,
    },
    schedule: { kind: "monthly", dayOfMonth: 15 },
    active: true,
    startMonth: "2026-01",
    logicalMonthPolicy: "calendar",
    deduplicateStats: true,
    projectFuture: false,
  },
];

// Two rule-bound rows in the SAME logical month (2026-03) → one is a dedup loser.
// Winner is the row closest to schedule day 15 (Mar 12 → 3 days beats Mar 30 → 15).
const TX_MARCH: Transaction[] = [
  {
    txId: "tx_a",
    date: "2026-03-12",
    desc: "Beitrag Verein",
    amountCents: -12_300,
  },
  {
    txId: "tx_b",
    date: "2026-03-30",
    desc: "Beitrag Verein",
    amountCents: -12_300,
  },
  { txId: "tx_c", date: "2026-03-10", desc: "Gehalt", amountCents: 200_000 },
];

const META_MARCH: TxMeta[] = [
  { txId: "tx_a", seriesId: RULE_ID, catOverride: "family" },
  { txId: "tx_b", seriesId: RULE_ID, catOverride: "family" },
];

function seedMonth(root: string): void {
  fs.writeFileSync(path.join(root, "tx_2026-03.json"), JSON.stringify(TX_MARCH, null, 2));
  fs.writeFileSync(path.join(root, "meta_2026-03.json"), JSON.stringify(META_MARCH, null, 2));
}

// ── Disk snapshot (file list + contents + mtimes) ────────────────────────────

interface DiskSnapshot {
  files: string[];
  contents: Record<string, string>;
  mtimes: Record<string, number>;
}

function snapshotDir(root: string): DiskSnapshot {
  const files = fs.readdirSync(root).sort();
  const contents: Record<string, string> = {};
  const mtimes: Record<string, number> = {};
  for (const f of files) {
    const p = path.join(root, f);
    contents[f] = fs.readFileSync(p, "utf8");
    mtimes[f] = fs.statSync(p).mtimeMs;
  }
  return { files, contents, mtimes };
}

describe("stats routes are read-only (ORGME-STATS-WRITE-ON-READ)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;
  let kvSet: (key: string, value: string) => void;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-stats-routes-"));
    ({ server, baseUrl, kvSet } = await startStatsServer(tmpDir));
    kvSet("fdv2_cats", JSON.stringify(SEED_CATS));
    kvSet("fdv2_recurring_rules", JSON.stringify(SEED_RULES));
    seedMonth(tmpDir);
  });

  afterEach(() => {
    server.close();
  });

  it("leaves the finance dir byte-identical after GET /dashboard and /transactions", async () => {
    const before = snapshotDir(tmpDir);

    const dash = await fetch(`${baseUrl}/api/stats/dashboard?month=2026-03`);
    expect(dash.status).toBe(200);
    const trans = await fetch(`${baseUrl}/api/stats/transactions?month=2026-03`);
    expect(trans.status).toBe(200);
    // Second round: proves idempotence and catches lazily-flushed writes.
    await fetch(`${baseUrl}/api/stats/dashboard?month=2026-03`);
    await fetch(`${baseUrl}/api/stats/jahresansicht?year=2026`);
    await fetch(`${baseUrl}/api/stats/kategorie?cat=family&month=2026-03`);

    const after = snapshotDir(tmpDir);

    // No new files (the pre-fix code created empty meta_ files for ±1 months).
    expect(after.files).toEqual(before.files);
    // No content mutation of tx_/meta_ sidecars.
    expect(after.contents).toEqual(before.contents);
    // No mtime bump (i.e. no rewrite of identical bytes either).
    expect(after.mtimes).toEqual(before.mtimes);
  });

  it("dedups within a logical month without persisting the decision", async () => {
    const res = await fetch(`${baseUrl}/api/stats/dashboard?month=2026-03`);
    const body = (await res.json()) as DashboardStats;

    // One dedup loser (Mar 30) collapsed → count 1, not persisted anywhere.
    expect(body.deduplicatedCount).toBe(1);
    // Effective spend = single −123,00 € (winner) only; income = 2000,00 €.
    // Integer cents in, integer cents out — no float residue in the sums.
    expect(body.incomeCents).toBe(200_000);
    expect(body.expenseCents).toBe(-12_300);
    expect(body.balanceCents).toBe(187_700);
    expect(Number.isInteger(body.balanceCents)).toBe(true);
    // projectFuture off → no projections.
    expect(body.expected).toEqual([]);
    expect(body.expectedIncomeCents).toBe(0);
    expect(body.expectedExpenseCents).toBe(0);

    // The dedup loser must NOT have been written back to the sidecar.
    const metaOnDisk = JSON.parse(
      fs.readFileSync(path.join(tmpDir, "meta_2026-03.json"), "utf8"),
    ) as TxMeta[];
    expect(metaOnDisk).toEqual(META_MARCH);
    for (const m of metaOnDisk) {
      expect(m.hiddenFromStats).toBeUndefined();
    }
  });

  it("returns the dedup winner and hides the loser in /transactions groups", async () => {
    const res = await fetch(`${baseUrl}/api/stats/transactions?month=2026-03`);
    const body = (await res.json()) as TransactionsStats;

    const ids = body.groups.flatMap((g) => g.transactions.map((t) => t.txId));
    expect(ids).toContain("tx_a"); // winner (closest to day 15)
    expect(ids).toContain("tx_c"); // income, ungrouped
    expect(ids).not.toContain("tx_b"); // dedup loser, hidden
    expect(body.deduplicatedCount).toBe(1);
    // Winner is not flagged hidden in the wire row.
    const winner = body.groups.flatMap((g) => g.transactions).find((t) => t.txId === "tx_a");
    expect(winner?.hidden).toBeFalsy();
  });

  it("persists seriesId binding on the mutation path (POST /recurring/rules), unlike reads", async () => {
    // A month with NO meta file yet: a read must not create one.
    fs.writeFileSync(
      path.join(tmpDir, "tx_2026-04.json"),
      JSON.stringify(
        [
          {
            txId: "tx_d",
            date: "2026-04-15",
            desc: "Beitrag Verein",
            amountCents: -12_300,
          },
        ] satisfies Transaction[],
        null,
        2,
      ),
    );
    // Read path: dashboard for April must not write meta_2026-04.json.
    await fetch(`${baseUrl}/api/stats/dashboard?month=2026-04`);
    expect(fs.existsSync(path.join(tmpDir, "meta_2026-04.json"))).toBe(false);

    // Mutation path: creating a matching rule rematches and DOES write meta.
    const create = await fetch(`${baseUrl}/api/recurring/rules`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label: "Beitrag 2",
        direction: "expense",
        defaultCat: "family",
        match: {
          descKey: "beitrag verein",
          expectedAmountCents: -12_300,
          amountTolerancePct: 5,
          dateTolerance: 5,
        },
        schedule: { kind: "monthly", dayOfMonth: 15 },
        active: true,
        startMonth: "2026-01",
        logicalMonthPolicy: "calendar",
        deduplicateStats: true,
        projectFuture: false,
      }),
    });
    expect(create.status).toBe(200);
    const rule = (await create.json()) as RecurringRule;

    expect(fs.existsSync(path.join(tmpDir, "meta_2026-04.json"))).toBe(true);
    const meta = JSON.parse(
      fs.readFileSync(path.join(tmpDir, "meta_2026-04.json"), "utf8"),
    ) as TxMeta[];
    const bound = meta.find((m) => m.txId === "tx_d");
    expect(bound?.seriesId).toBe(rule.id);
  });

  it("returns every money field as an integer number of cents (ADR-0016)", async () => {
    const res = await fetch(`${baseUrl}/api/stats/transactions?month=2026-03`);
    const body = (await res.json()) as TransactionsStats;

    // Effective rows: winner −12_300 + income 200_000 (loser deduped out).
    expect(body.totalSumCents).toBe(187_700);
    expect(Number.isInteger(body.totalSumCents)).toBe(true);

    // Day sums and row amounts are integers all the way down — the reducer
    // never introduces a fractional cent.
    let walked = 0;
    for (const g of body.groups) {
      expect(Number.isInteger(g.daySumCents)).toBe(true);
      let daySum = 0;
      for (const t of g.transactions) {
        expect(Number.isInteger(t.amountCents)).toBe(true);
        daySum += t.amountCents;
        walked++;
      }
      // The group total is exactly the sum of its rows, not a rounded float.
      expect(g.daySumCents).toBe(daySum);
    }
    expect(walked).toBeGreaterThan(0);
    // And the top-level total is exactly the sum of the day sums.
    expect(body.groups.reduce((a, g) => a + g.daySumCents, 0)).toBe(body.totalSumCents);
  });

  it("reports budget status in cents against the cents budget", async () => {
    const res = await fetch(`${baseUrl}/api/stats/dashboard?month=2026-03`);
    const body = (await res.json()) as DashboardStats;

    const family = body.budgetStatus.find((b) => b.catId === "family");
    // 123,00 € spent against a 300,00 € budget — both integer cents.
    expect(family?.spentCents).toBe(12_300);
    expect(family?.budgetCents).toBe(30_000);
    expect(family?.over).toBe(false);
    expect(Number.isInteger(family?.spentCents)).toBe(true);
    expect(Number.isInteger(family?.budgetCents)).toBe(true);

    for (const b of body.byCat) expect(Number.isInteger(b.spentCents)).toBe(true);
    for (const t of body.trend) {
      expect(Number.isInteger(t.incomeCents)).toBe(true);
      expect(Number.isInteger(t.expenseCents)).toBe(true);
    }
  });

  it("reports the configured budget total, in cents, alongside budgetStatus", async () => {
    const res = await fetch(`${baseUrl}/api/stats/dashboard?month=2026-03`);
    const body = (await res.json()) as DashboardStats;

    // The settings view used to reduce `fdv2_cats` in JSX — a roll-up, which
    // ADR-0001 puts on the server. 300,00 € + 0,00 € = 300,00 €.
    expect(body.totalBudgetCents).toBe(30_000);
    expect(Number.isInteger(body.totalBudgetCents)).toBe(true);
    // The total and the rows are built from the same `fdv2_cats` read, so they
    // cannot disagree: `budgetStatus` covers every category, unfiltered.
    expect(body.budgetStatus.reduce((a, b) => a + b.budgetCents, 0)).toBe(body.totalBudgetCents);
  });
});

// ── Budget total is month-independent ────────────────────────────────────────

describe("dashboard totalBudgetCents survives an empty ledger", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-stats-nobudget-"));
    let kvSet: (key: string, value: string) => void;
    ({ server, baseUrl, kvSet } = await startStatsServer(tmpDir));
    // Categories with budgets, but no tx_*.json at all — a fresh install that
    // has configured budgets and not yet imported a statement.
    kvSet("fdv2_cats", JSON.stringify(SEED_CATS));
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("reports the real budget total when no transaction month exists", async () => {
    const res = await fetch(`${baseUrl}/api/stats/dashboard`);
    const body = (await res.json()) as DashboardStats;

    // The handler short-circuits on "no months" and returns an all-zero DTO.
    expect(body.months).toEqual([]);
    expect(body.budgetStatus).toEqual([]);

    // `totalBudgetCents` must NOT follow those zeros: it describes the
    // configured categories, not the requested month. Returning 0 here would
    // make the settings view print "Gesamtbudget: 0,00 €/Monat" while the
    // budgets it sums are on screen right above it.
    expect(body.totalBudgetCents).toBe(30_000);
    expect(Number.isInteger(body.totalBudgetCents)).toBe(true);
  });
});

// ── TxMeta.hiddenFromStats (ADR-0013) ────────────────────────────────────────

const TX_JUNE: Transaction[] = [
  {
    txId: "h_gym_june",
    date: "2026-06-08",
    desc: "Fitnessstudio",
    amountCents: -10_000,
  },
];

const META_JUNE: TxMeta[] = [{ txId: "h_gym_june", hiddenFromStats: true, hiddenReason: "manual" }];

const TX_JULY: Transaction[] = [
  {
    txId: "v_income",
    date: "2026-07-05",
    desc: "Gehalt",
    amountCents: 100_000,
  },
  { txId: "v_spend", date: "2026-07-06", desc: "Bäcker", amountCents: -2_000 },
  {
    txId: "h_income",
    date: "2026-07-07",
    desc: "Umbuchung Sparkonto",
    amountCents: 50_000,
  },
  {
    txId: "h_gym_july",
    date: "2026-07-08",
    desc: "Fitnessstudio",
    amountCents: -10_000,
  },
  {
    txId: "stale_spend",
    date: "2026-07-09",
    desc: "Versicherung",
    amountCents: -7_000,
  },
];

const META_JULY: TxMeta[] = [
  { txId: "v_spend", catOverride: "family" },
  { txId: "h_income", hiddenFromStats: true, hiddenReason: "manual" },
  {
    txId: "h_gym_july",
    catOverride: "family",
    hiddenFromStats: true,
    hiddenReason: "manual",
  },
  // Stale flag from the pre-v1.1.0 dedup write-through. ADR-0014 v1.1.0 says
  // these "are ignored on read" — so this row MUST still be counted.
  {
    txId: "stale_spend",
    catOverride: "family",
    hiddenFromStats: true,
    hiddenReason: "deduplicated",
  },
];

describe("/dashboard trend ends at the selected month (ORGME-DASH-TREND)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  // Nine months of one transaction each, 2026-01 … 2026-09.
  const MONTHS = Array.from({ length: 9 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-stats-trend-"));
    let kvSet: (key: string, value: string) => void;
    ({ server, baseUrl, kvSet } = await startStatsServer(tmpDir));
    kvSet("fdv2_cats", JSON.stringify(SEED_CATS));
    for (const m of MONTHS) {
      fs.writeFileSync(
        path.join(tmpDir, `tx_${m}.json`),
        JSON.stringify(
          [
            {
              txId: `tx_${m}`,
              date: `${m}-10`,
              desc: "Einkauf",
              amountCents: -1_000,
            },
          ],
          null,
          2,
        ),
      );
    }
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const trendOf = async (month: string) => {
    const res = await fetch(`${baseUrl}/api/stats/dashboard?month=${month}`);
    const body = (await res.json()) as DashboardStats;
    return body.trend.map((t) => t.month);
  };

  it("ends the window at an older selected month, not at the newest one", async () => {
    // The whole bug: selecting 2026-04 used to return that month's totals
    // beside the trend for 2026-04…2026-09 — two different periods in one
    // payload, with nothing on screen saying so.
    // Four, not six: the ledger starts at 2026-01, and the window counts
    // months that exist rather than padding backwards into ones that do not.
    expect(await trendOf("2026-04")).toEqual(["2026-01", "2026-02", "2026-03", "2026-04"]);
  });

  // Control, not a regression pin: selecting the newest month returns the same
  // six under both the old "newest six" window and the new one. It is here so
  // the fix cannot be mistaken for having changed that case too.
  it("still ends at the newest month when that is the one selected", async () => {
    expect(await trendOf("2026-09")).toEqual([
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
    ]);
  });

  it("returns a full six once six months precede the selection", async () => {
    expect(await trendOf("2026-06")).toEqual([
      "2026-01",
      "2026-02",
      "2026-03",
      "2026-04",
      "2026-05",
      "2026-06",
    ]);
  });

  it("returns a short window at the very start of the ledger rather than padding", async () => {
    expect(await trendOf("2026-02")).toEqual(["2026-01", "2026-02"]);
    expect(await trendOf("2026-01")).toEqual(["2026-01"]);
  });

  it("is always in calendar order and never longer than six", async () => {
    for (const m of MONTHS) {
      const trend = await trendOf(m);
      expect(trend.length).toBeLessThanOrEqual(6);
      expect([...trend].sort()).toEqual(trend);
      expect(trend[trend.length - 1]).toBe(m);
    }
  });
});

describe("budgetStatus.over ignores unbudgeted categories", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-stats-budget-"));
    let kvSet: (key: string, value: string) => void;
    ({ server, baseUrl, kvSet } = await startStatsServer(tmpDir));
    kvSet("fdv2_cats", JSON.stringify(SEED_CATS));
    // One expense in "other", which carries `budgetCents: 0`.
    fs.writeFileSync(
      path.join(tmpDir, "tx_2026-03.json"),
      JSON.stringify(
        [
          {
            txId: "nobudget_spend",
            date: "2026-03-08",
            desc: "Kleinkram",
            amountCents: -4_200,
          },
        ],
        null,
        2,
      ),
    );
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("never reports a category with no budget as over budget", async () => {
    const res = await fetch(`${baseUrl}/api/stats/dashboard?month=2026-03`);
    const body = (await res.json()) as DashboardStats;

    const other = body.budgetStatus.find((b) => b.catId === "other");
    expect(other?.budgetCents).toBe(0);
    expect(other?.spentCents).toBe(4_200);

    // `budgetCents: 0` means "no budget set", not "a budget of zero". `pct`
    // always guarded that; `over` did not (`spentCents > c.budgetCents` is
    // true for any spend), so once Einstellungen started trusting the server
    // value under ADR-0001 instead of recomputing the guard locally, every
    // unbudgeted category with a single expense rendered red.
    expect(other?.over).toBe(false);
    expect(other?.pct).toBe(0);
  });

  it("never reports a category with no budget as over budget in the year view (ORGME-YEAR-OVER-BUDGET)", async () => {
    const res = await fetch(`${baseUrl}/api/stats/jahresansicht?year=2026`);
    const body = (await res.json()) as JahresansichtStats;

    const other = body.catYear.find((c) => c.catId === "other");
    expect(other?.budgetCents).toBe(0);
    expect(other?.spentCents).toBe(4_200);
    // The year view lacked the dashboard's `budgetCents > 0` guard, so every
    // category without a budget showed as over budget once it had spending.
    expect(other?.over).toBe(false);
  });
});

describe("TxMeta.hiddenFromStats is honoured by every aggregate (ADR-0013)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-stats-hidden-"));
    let kvSet: (key: string, value: string) => void;
    ({ server, baseUrl, kvSet } = await startStatsServer(tmpDir));
    kvSet("fdv2_cats", JSON.stringify(SEED_CATS));
    const write = (name: string, data: unknown) =>
      fs.writeFileSync(path.join(tmpDir, name), JSON.stringify(data, null, 2));
    write("tx_2026-06.json", TX_JUNE);
    write("meta_2026-06.json", META_JUNE);
    write("tx_2026-07.json", TX_JULY);
    write("meta_2026-07.json", META_JULY);
  });

  afterEach(() => {
    server.close();
  });

  it("keeps hidden rows out of /dashboard income, expense, byCat and budget", async () => {
    const res = await fetch(`${baseUrl}/api/stats/dashboard?month=2026-07`);
    const body = (await res.json()) as DashboardStats;

    // +50_000 "Umbuchung" is hidden → income is the salary alone.
    expect(body.incomeCents).toBe(100_000);
    // −10_000 gym is hidden; −2_000 and the stale-flagged −7_000 are not.
    expect(body.expenseCents).toBe(-9_000);
    expect(body.balanceCents).toBe(91_000);
    expect(Number.isInteger(body.balanceCents)).toBe(true);

    const family = body.byCat.find((c) => c.catId === "family");
    expect(family?.spentCents).toBe(9_000); // gym's 10_000 excluded

    const budget = body.budgetStatus.find((b) => b.catId === "family");
    expect(budget?.spentCents).toBe(9_000);

    // A hidden row is not a dedup loser — `deduplicatedCount` keeps its
    // ADR-0014 meaning and stays 0 here (no recurring rule in play).
    expect(body.deduplicatedCount).toBe(0);
  });

  it("keeps hidden rows out of the /dashboard trend", async () => {
    const res = await fetch(`${baseUrl}/api/stats/dashboard?month=2026-07`);
    const body = (await res.json()) as DashboardStats;

    const june = body.trend.find((t) => t.month === "2026-06");
    // June holds exactly one row and it is hidden → both sides are 0.
    expect(june?.incomeCents).toBe(0);
    expect(june?.expenseCents).toBe(0);

    const july = body.trend.find((t) => t.month === "2026-07");
    expect(july?.incomeCents).toBe(100_000);
    expect(july?.expenseCents).toBe(9_000);
  });

  it("keeps hidden rows out of /transactions rows and totals", async () => {
    const res = await fetch(`${baseUrl}/api/stats/transactions?month=2026-07`);
    const body = (await res.json()) as TransactionsStats;

    const ids = body.groups.flatMap((g) => g.transactions.map((t) => t.txId));
    expect(ids).toEqual(expect.arrayContaining(["v_income", "v_spend", "stale_spend"]));
    expect(ids).not.toContain("h_income");
    expect(ids).not.toContain("h_gym_july");
    // The DTO and its totals now agree: nothing reported hidden is summed.
    expect(body.totalCount).toBe(3);
    expect(body.totalSumCents).toBe(91_000);
    expect(body.groups.reduce((a, g) => a + g.daySumCents, 0)).toBe(91_000);
  });

  it("keeps hidden rows out of /jahresansicht monthly rows", async () => {
    const res = await fetch(`${baseUrl}/api/stats/jahresansicht?year=2026`);
    const body = (await res.json()) as JahresansichtStats;

    const july = body.monthly.find((m) => m.month === "2026-07")!;
    expect(july.incomeCents).toBe(100_000);
    expect(july.expenseCents).toBe(9_000);
    expect(july.txCount).toBe(3);

    const june = body.monthly.find((m) => m.month === "2026-06")!;
    expect(june.expenseCents).toBe(0);
    expect(june.txCount).toBe(0);

    const family = body.catYear.find((c) => c.catId === "family");
    expect(family?.spentCents).toBe(9_000);
  });

  it("decides server-side which months the table shows (monthlyNonEmpty)", async () => {
    const res = await fetch(`${baseUrl}/api/stats/jahresansicht?year=2026`);
    const body = (await res.json()) as JahresansichtStats;

    // `monthly` stays the full calendar year: the chart's x-axis domain and
    // the running `kumuliertCents` are only meaningful over all twelve months.
    expect(body.monthly).toHaveLength(12);
    expect(body.monthly.map((m) => m.month)).toEqual(
      Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`),
    );

    // "Which months count" is the aggregation decision that used to live in
    // `Jahresansicht.tsx` as `monthly.filter((m) => m.txCount > 0)` (ADR-0001).
    // June holds exactly one row and it is hidden from stats, so the month is
    // empty for reporting purposes and must not appear.
    expect(body.monthlyNonEmpty.map((m) => m.month)).toEqual(["2026-07"]);
    for (const m of body.monthlyNonEmpty) expect(m.txCount).toBeGreaterThan(0);

    // Same rows, same order — a subset, never a recomputed second series.
    expect(body.monthlyNonEmpty).toEqual(body.monthly.filter((m) => m.txCount > 0));
  });

  it("keeps hidden rows out of /kategorie totals and the month divisor", async () => {
    const res = await fetch(`${baseUrl}/api/stats/kategorie?cat=family&month=2026-07`);
    const body = (await res.json()) as KategorieStats;

    expect(body.totalCount).toBe(2); // v_spend + stale_spend
    expect(body.totalAmountCents).toBe(-9_000);
    expect(body.allTimeCount).toBe(2);
    expect(body.allTimeAmountCents).toBe(-9_000);
    expect(body.monthsWithTx).toBe(1);
    expect(Number.isInteger(body.avgPerMonthCents)).toBe(true);
  });

  it("keeps hidden rows out of the /recurring detector", async () => {
    const res = await fetch(`${baseUrl}/api/stats/recurring`);
    const body = (await res.json()) as RecurringStats;

    // Two "Fitnessstudio" rows in two months would otherwise form a series.
    const descs = [...body.items, ...body.unconfirmed].map((r) => r.desc);
    expect(descs).not.toContain("Fitnessstudio");
    expect(body.totalYearlyCents).toBe(0);
    expect(body.totalMonthlyCents).toBe(0);
  });

  it('still ignores a stale hiddenReason "deduplicated" flag (ADR-0014 v1.1.0)', async () => {
    const res = await fetch(`${baseUrl}/api/stats/transactions?month=2026-07`);
    const body = (await res.json()) as TransactionsStats;

    const stale = body.groups.flatMap((g) => g.transactions).find((t) => t.txId === "stale_spend");
    // Present and summed, even though the sidecar carries hiddenFromStats —
    // the dedup decision is derived per request, never read back from disk.
    expect(stale).toBeDefined();
    expect(body.totalSumCents).toBe(91_000);

    // ...and the wire row must AGREE with that. Ignoring the stale flag for the
    // totals while still echoing it as `hidden` left the row rendering as
    // hidden while counting in the sum — the same DTO/total contradiction the
    // hiddenFromStats filter exists to remove, just narrowed to ungrouped rows
    // (which `dedupWithinLogicalMonth` never reaches with a clearing update).
    expect(stale?.hidden).toBeUndefined();
    expect(stale?.hiddenReason).toBeUndefined();
  });

  it("stays read-only while filtering hidden rows", async () => {
    const before = snapshotDir(tmpDir);
    await fetch(`${baseUrl}/api/stats/dashboard?month=2026-07`);
    await fetch(`${baseUrl}/api/stats/transactions?month=2026-07`);
    await fetch(`${baseUrl}/api/stats/jahresansicht?year=2026`);
    await fetch(`${baseUrl}/api/stats/kategorie?cat=family&month=2026-07`);
    await fetch(`${baseUrl}/api/stats/recurring`);
    const after = snapshotDir(tmpDir);

    expect(after.files).toEqual(before.files);
    expect(after.contents).toEqual(before.contents);
    expect(after.mtimes).toEqual(before.mtimes);
  });
});

// ── /kategorie month divisor (ADR-0014 §3) ───────────────────────────────────

describe("/kategorie counts LOGICAL months, not calendar months (ADR-0014 §3)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  // Three calendar months, two logical ones: the Jan 31 row is pulled into
  // February by its `logicalMonth`. `monthOf(t, undefined)` discarded that and
  // divided by 3, understating `avgPerMonthCents` by a third.
  const TX_BY_MONTH: Record<string, Transaction[]> = {
    "2026-01": [
      {
        txId: "k_jan",
        date: "2026-01-31",
        desc: "Beitrag",
        amountCents: -30_000,
      },
    ],
    "2026-02": [
      {
        txId: "k_feb",
        date: "2026-02-15",
        desc: "Beitrag",
        amountCents: -30_000,
      },
    ],
    "2026-03": [
      {
        txId: "k_mar",
        date: "2026-03-15",
        desc: "Beitrag",
        amountCents: -30_000,
      },
    ],
  };

  const META_BY_MONTH: Record<string, TxMeta[]> = {
    "2026-01": [{ txId: "k_jan", catOverride: "family", logicalMonth: "2026-02" }],
    "2026-02": [{ txId: "k_feb", catOverride: "family" }],
    "2026-03": [{ txId: "k_mar", catOverride: "family" }],
  };

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-stats-kategorie-"));
    let kvSet: (key: string, value: string) => void;
    ({ server, baseUrl, kvSet } = await startStatsServer(tmpDir));
    kvSet("fdv2_cats", JSON.stringify(SEED_CATS));
    for (const m of Object.keys(TX_BY_MONTH)) {
      fs.writeFileSync(path.join(tmpDir, `tx_${m}.json`), JSON.stringify(TX_BY_MONTH[m], null, 2));
      fs.writeFileSync(
        path.join(tmpDir, `meta_${m}.json`),
        JSON.stringify(META_BY_MONTH[m], null, 2),
      );
    }
  });

  afterEach(() => {
    server.close();
  });

  it("divides the all-time total by the number of logical months", async () => {
    const res = await fetch(`${baseUrl}/api/stats/kategorie?cat=family&month=2026-03`);
    const body = (await res.json()) as KategorieStats;

    expect(body.allTimeCount).toBe(3);
    expect(body.allTimeAmountCents).toBe(-90_000);
    // 2026-02 (twice) and 2026-03 — NOT three calendar months.
    expect(body.monthsWithTx).toBe(2);
    expect(body.avgPerMonthCents).toBe(-45_000);
    expect(Number.isInteger(body.avgPerMonthCents)).toBe(true);
  });

  it("still counts three months when no row carries a logicalMonth", async () => {
    // Drop the override; the same rows must now span three logical months.
    fs.writeFileSync(
      path.join(tmpDir, "meta_2026-01.json"),
      JSON.stringify([{ txId: "k_jan", catOverride: "family" }], null, 2),
    );

    const res = await fetch(`${baseUrl}/api/stats/kategorie?cat=family&month=2026-03`);
    const body = (await res.json()) as KategorieStats;

    expect(body.monthsWithTx).toBe(3);
    expect(body.avgPerMonthCents).toBe(-30_000);
  });
});

// ── Unreadable month files (ORGME-UNREADABLE-OVERWRITE) ──────────────────────

describe("an unreadable month fails the dashboard instead of counting as empty", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-stats-unreadable-"));
    ({ server, baseUrl } = await startStatsServer(tmpDir));
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(async () => {
    errorSpy.mockRestore();
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("answers 500 naming the file, rather than totals that silently leave the month out", async () => {
    const broken = '[{"txId":"a","date":"2026-05-02","desc":"x","amountCents":-500},]';
    fs.writeFileSync(path.join(tmpDir, "tx_2026-05.json"), broken);

    const res = await fetch(`${baseUrl}/api/stats/dashboard?month=2026-05`);

    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: string }).error).toContain(
      "tx_2026-05.json ist beschädigt",
    );
    expect(fs.readFileSync(path.join(tmpDir, "tx_2026-05.json"), "utf8")).toBe(broken);
  });
});

// ── Months that only have attributed rows (ORGME-LOGICAL-MONTH-LIST) ─────────
//
// February's rent, paid on 30 January, is attributed to February
// (`logicalMonth`, ADR-0014) and stored in `tx_2026-01.json`. The month list
// came from file names only, so with no `tx_2026-02.json` February could not
// be selected, the year view left it empty, and the year was 950 € short.

describe("a month that only has rows attributed to it", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  const TX_BY_MONTH: Record<string, Transaction[]> = {
    "2026-01": [
      {
        txId: "rent_feb",
        date: "2026-01-30",
        desc: "Miete",
        amountCents: -95_000,
      },
      {
        txId: "jan_food",
        date: "2026-01-10",
        desc: "REWE",
        amountCents: -4_000,
      },
    ],
    "2026-03": [
      {
        txId: "mar_food",
        date: "2026-03-10",
        desc: "REWE",
        amountCents: -5_000,
      },
    ],
  };
  const META_BY_MONTH: Record<string, TxMeta[]> = {
    "2026-01": [
      { txId: "rent_feb", catOverride: "family", logicalMonth: "2026-02" },
      { txId: "jan_food", catOverride: "other" },
    ],
    "2026-03": [{ txId: "mar_food", catOverride: "other" }],
  };

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-stats-lm-list-"));
    let kvSet: (key: string, value: string) => void;
    ({ server, baseUrl, kvSet } = await startStatsServer(tmpDir));
    kvSet("fdv2_cats", JSON.stringify(SEED_CATS));
    for (const m of Object.keys(TX_BY_MONTH)) {
      fs.writeFileSync(path.join(tmpDir, `tx_${m}.json`), JSON.stringify(TX_BY_MONTH[m]));
      fs.writeFileSync(path.join(tmpDir, `meta_${m}.json`), JSON.stringify(META_BY_MONTH[m]));
    }
  });

  afterEach(() => {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const get = async <T>(url: string) =>
    (await (await fetch(`${baseUrl}/api/stats${url}`)).json()) as T;

  it("lists it and opens it in the dashboard", async () => {
    const body = await get<DashboardStats>("/dashboard?month=2026-02");

    expect(body.months).toEqual(["2026-03", "2026-02", "2026-01"]);
    // The dashboard's expense total is signed, as everywhere on it.
    expect(body.expenseCents).toBe(-95_000);
  });

  it("shows its rows in the transactions and category views", async () => {
    const tx = await get<TransactionsStats>("/transactions?month=2026-02");
    const kat = await get<KategorieStats>("/kategorie?cat=family&month=2026-02");

    expect(tx).toMatchObject({ month: "2026-02", totalCount: 1 });
    expect(kat.totalAmountCents).toBe(-95_000);
  });

  it("counts it in the year", async () => {
    const body = await get<JahresansichtStats>("/jahresansicht?year=2026");

    const expense = Object.fromEntries(body.monthly.map((m) => [m.month, m.expenseCents]));
    expect(expense["2026-01"]).toBe(4_000);
    expect(expense["2026-02"]).toBe(95_000);
    expect(expense["2026-03"]).toBe(5_000);
  });

  it("does not list a month whose only attributed row is hidden from stats", async () => {
    fs.writeFileSync(
      path.join(tmpDir, "meta_2026-01.json"),
      JSON.stringify([
        {
          ...META_BY_MONTH["2026-01"][0],
          hiddenFromStats: true,
          hiddenReason: "manual",
        },
        META_BY_MONTH["2026-01"][1],
      ]),
    );

    const body = await get<DashboardStats>("/dashboard");

    expect(body.months).toEqual(["2026-03", "2026-01"]);
  });
});

describe("/recurring lists recurring income apart from the costs (ORGME-SALARY-RULES)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-stats-income-"));
    let kvSet: (key: string, value: string) => void;
    ({ server, baseUrl, kvSet } = await startStatsServer(tmpDir));
    kvSet("fdv2_cats", JSON.stringify(SEED_CATS));
    for (const [month, day] of [
      ["2026-01", "28"],
      ["2026-02", "27"],
      ["2026-03", "27"],
    ]) {
      fs.writeFileSync(
        path.join(tmpDir, `tx_${month}.json`),
        JSON.stringify([
          {
            txId: `sal_${month}`,
            date: `${month}-${day}`,
            desc: "Arbeitgeber GmbH",
            amountCents: 250_000,
          },
          {
            txId: `abo_${month}`,
            date: `${month}-05`,
            desc: "Streaming Abo",
            amountCents: -1_299,
          },
        ]),
      );
    }
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("answers the salary under income and keeps it out of the cost totals", async () => {
    const res = await fetch(`${baseUrl}/api/stats/recurring`);
    const body = (await res.json()) as RecurringStats;

    expect(body.income.map((r) => r.key)).toEqual(["arbeitgeber gmbh"]);
    expect(body.items.map((r) => r.key)).toEqual(["streaming abo"]);
    expect(body.totalMonthlyCents).toBe(-1_299);
  });
});

describe("neutral categories count in no total (ADR-0019)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  const CATS: Category[] = [
    ...SEED_CATS,
    {
      id: "transfer",
      label: "Umbuchung",
      icon: "U",
      budgetCents: 50_000,
      color: "#333333",
      neutral: true,
    },
  ];
  // A monthly standing order to the own savings account in June, July and
  // August — an Abo to the detector unless its category is neutral — plus, in
  // July, savings coming back, a salary and one real expense.
  const standingOrder = (month: string): Transaction => ({
    txId: `so_${month}`,
    date: `${month}-01`,
    desc: "Max Mustermann",
    amountCents: -30_000,
    _cdtrIban: "DE00500000000000000011",
  });
  const JULY: Transaction[] = [
    standingOrder("2026-07"),
    {
      txId: "own_in",
      date: "2026-07-05",
      desc: "Max Mustermann",
      amountCents: 500_000,
      _dbtrIban: "DE00500000000000000011",
    },
    {
      txId: "salary",
      date: "2026-07-28",
      desc: "Gehalt",
      amountCents: 100_000,
    },
    { txId: "gym", date: "2026-07-05", desc: "Fitness", amountCents: -2_000 },
  ];
  const metaFor = (rows: Transaction[], cat: (t: Transaction) => string) =>
    rows.map((t) => ({ txId: t.txId, catOverride: cat(t) }));
  const catOf = (t: Transaction) =>
    t.desc === "Max Mustermann" ? "transfer" : t.desc === "Fitness" ? "family" : "other";
  // Projected, not yet arrived: a rule-driven transfer counts in no expected sum.
  const RULES: RecurringRule[] = [
    {
      ...SEED_RULES[0],
      id: "rule_savings",
      label: "Sparplan",
      defaultCat: "transfer",
      schedule: { kind: "monthly", dayOfMonth: 20 },
      projectFuture: true,
    },
  ];

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-stats-neutral-"));
    let kvSet: (key: string, value: string) => void;
    ({ server, baseUrl, kvSet } = await startStatsServer(tmpDir));
    kvSet("fdv2_cats", JSON.stringify(CATS));
    kvSet("fdv2_recurring_rules", JSON.stringify(RULES));
    const write = (name: string, data: unknown) =>
      fs.writeFileSync(path.join(tmpDir, name), JSON.stringify(data, null, 2));
    for (const m of ["2026-06", "2026-08"]) {
      write(`tx_${m}.json`, [standingOrder(m)]);
      write(`meta_${m}.json`, metaFor([standingOrder(m)], catOf));
    }
    write("tx_2026-07.json", JULY);
    write("meta_2026-07.json", metaFor(JULY, catOf));
  });

  afterEach(() => {
    server.close();
  });

  const get = async <T>(p: string) =>
    (await (await fetch(`${baseUrl}/api/stats/${p}`)).json()) as T;

  it("leaves neutral rows out of the dashboard totals and reports them apart", async () => {
    const body = await get<DashboardStats>("dashboard?month=2026-07");
    expect(body.incomeCents).toBe(100_000);
    expect(body.expenseCents).toBe(-2_000);
    expect(body.balanceCents).toBe(98_000);
    expect(body.saveRate).toBe(98);
    expect(body.neutralInCents).toBe(500_000);
    expect(body.neutralOutCents).toBe(-30_000);
  });

  it("gives a neutral category no spending, budget or budget total", async () => {
    const body = await get<DashboardStats>("dashboard?month=2026-07");
    expect(body.byCat.map((c) => c.catId)).not.toContain("transfer");
    expect(body.budgetStatus.map((b) => b.catId)).not.toContain("transfer");
    expect(body.totalBudgetCents).toBe(30_000);
  });

  it("leaves neutral rows out of the trend and of the expected sums", async () => {
    const body = await get<DashboardStats>("dashboard?month=2026-07");
    const june = body.trend.find((t) => t.month === "2026-06")!;
    expect([june.incomeCents, june.expenseCents]).toEqual([0, 0]);
    expect(body.expected.map((e) => e.ruleId)).toContain("rule_savings");
    expect(body.expectedExpenseCents).toBe(0);
  });

  it("lists neutral rows, flagged, but sums only the others", async () => {
    const body = await get<TransactionsStats>("transactions?month=2026-07");
    const rows = body.groups.flatMap((g) => g.transactions);
    expect(rows).toHaveLength(4);
    expect(
      rows
        .filter((t) => t.neutral)
        .map((t) => t.txId)
        .sort(),
    ).toEqual(["own_in", "so_2026-07"]);
    expect(body.totalSumCents).toBe(98_000);
    expect(body.groups.reduce((s, g) => s + g.daySumCents, 0)).toBe(98_000);
    expect(body.neutralInCents).toBe(500_000);
    expect(body.neutralOutCents).toBe(-30_000);
  });

  it("lists a neutral row under neither income nor expense", async () => {
    const income = await get<TransactionsStats>("transactions?month=2026-07&type=income");
    expect(income.groups.flatMap((g) => g.transactions.map((t) => t.txId))).toEqual(["salary"]);
    const expense = await get<TransactionsStats>("transactions?month=2026-07&type=expense");
    expect(expense.groups.flatMap((g) => g.transactions.map((t) => t.txId))).toEqual(["gym"]);
  });

  it("leaves neutral rows out of the year's sums but counts them as rows", async () => {
    const body = await get<JahresansichtStats>("jahresansicht?year=2026");
    const july = body.monthly.find((m) => m.month === "2026-07")!;
    expect(july.incomeCents).toBe(100_000);
    expect(july.expenseCents).toBe(2_000);
    expect(july.saldoCents).toBe(98_000);
    expect(july.txCount).toBe(4);
    expect(body.monthlyNonEmpty.map((m) => m.month)).toContain("2026-06");
    expect(body.catYear.map((c) => c.catId)).not.toContain("transfer");
  });

  it("still sums a neutral category's own list", async () => {
    const body = await get<KategorieStats>("kategorie?cat=transfer&month=2026-07");
    expect(body.totalAmountCents).toBe(470_000);
    expect(body.groups.reduce((s, g) => s + g.daySumCents, 0)).toBe(470_000);
  });

  it("suggests no Abo from a neutral standing order", async () => {
    const body = await get<RecurringStats>("recurring");
    const descs = [...body.items, ...body.unconfirmed].map((r) => r.desc);
    expect(descs).not.toContain("Max Mustermann");
  });
});
