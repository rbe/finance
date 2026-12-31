import { kvGet } from "../core/kv.ts";
import { listTxMonths, readTxMonth } from "./tx.ts";
import { readMetaMap } from "./meta.ts";
import { monthOf } from "./monthOf.ts";
import {
  detectRecurring,
  dedupWithinLogicalMonth,
  buildExpected,
} from "../../shared/ledger/recurring.ts";
import { monthLabel } from "../../shared/kernel/format.ts";
import { localDateKey } from "../../shared/kernel/dateKey.ts";
import { roundCents } from "../../shared/kernel/money.ts";
import type {
  Transaction,
  TxMeta,
  TxRow,
  Category,
  MonthKey,
  RecurringItem,
  RecurringRule,
  ExpectedOccurrence,
  TransactionGroup,
  DashboardStats,
  TransactionsStats,
  RecurringStats,
} from "../../shared/kernel/types.ts";

// ── Query functions (ADR-0001: the stats routes and the assistant read the same) ──

// ── Helpers ──────────────────────────────────────────────────────────

const DEFAULT_CAT = "other";

export function loadCats(): Category[] {
  const raw = kvGet("fdv2_cats");
  if (!raw) return [];
  try {
    return JSON.parse(raw) as Category[];
  } catch {
    return [];
  }
}

/**
 * Sum of every configured category budget, integer cents (ADR-0016).
 *
 * Lives here rather than in the settings view: it is a roll-up, and roll-ups
 * are server-side (ADR-0001). Integer addition only — no float arithmetic ever
 * touches a monetary value.
 */
export function totalBudgetCentsOf(cats: Category[]): number {
  return cats.reduce((s, c) => s + c.budgetCents, 0);
}

/**
 * Neutral categories (ADR-0019): their rows are listed, flagged `neutral`, and
 * left out of every total. A neutral category has no budget or spending line.
 */
export function neutralCatIds(cats: Category[]): Set<string> {
  return new Set(cats.filter((c) => c.neutral === true).map((c) => c.id));
}

export function countedCats(cats: Category[]): Category[] {
  return cats.filter((c) => c.neutral !== true);
}

/** The rows any total may add up: everything but neutral rows (ADR-0019). */
export function counted(rows: TxRow[]): TxRow[] {
  return rows.filter((t) => !t.neutral);
}

/** The „Umbuchungen“ line: neutral rows in (≥ 0) and out (≤ 0), cents. */
export function neutralSums(rows: TxRow[]): {
  neutralInCents: number;
  neutralOutCents: number;
} {
  let neutralInCents = 0;
  let neutralOutCents = 0;
  for (const t of rows) {
    if (!t.neutral) continue;
    if (t.amountCents > 0) neutralInCents += t.amountCents;
    else neutralOutCents += t.amountCents;
  }
  return { neutralInCents, neutralOutCents };
}

/** Flag the rows of neutral categories on a fresh month read. */
export function markNeutral(read: MonthRead, neutral: Set<string>): MonthRead {
  if (neutral.size === 0) return read;
  for (const row of read.rows) if (neutral.has(row.cat)) row.neutral = true;
  return read;
}

export function loadRules(): RecurringRule[] {
  const raw = kvGet("fdv2_recurring_rules");
  if (!raw) return [];
  try {
    return JSON.parse(raw) as RecurringRule[];
  } catch {
    return [];
  }
}

export function joinRow(tx: Transaction, meta: TxMeta | undefined): TxRow {
  // A stale `hiddenReason: "deduplicated"` flag is ignored on read (ADR-0014
  // v1.1.0), so it must not surface as a `hidden` badge either: a row that
  // renders as hidden while still counting in the totals is the very
  // contradiction `isHiddenFromStats` exists to remove. Genuine dedup losers
  // get their flag from `dedupWithinLogicalMonth`'s derived decisions below,
  // which is also the only path that reaches rows left ungrouped.
  const hidden = isHiddenFromStats(meta);
  return {
    ...tx,
    cat: meta?.catOverride ?? DEFAULT_CAT,
    notes: meta?.notes,
    hidden: hidden || undefined,
    hiddenReason: hidden ? meta?.hiddenReason : undefined,
    seriesId: meta?.seriesId,
    logicalMonth: meta?.logicalMonth,
  };
}

export interface MonthRead {
  rows: TxRow[];
  metas: Map<string, TxMeta>;
}

/**
 * A row explicitly hidden from stats by a mutation path or the user
 * (`TxMeta.hiddenFromStats`, ADR-0013 decision 2 — "hide this row from stats
 * totals"). Such rows must be excluded from every aggregate: the wire row
 * already reports `hidden: true`, so summing it anyway made the DTO contradict
 * its own totals.
 *
 * `hiddenReason: "deduplicated"` is deliberately NOT honoured here. ADR-0014
 * v1.1.0 turned dedup into a purely derived, per-request decision and states
 * that stale `"deduplicated"` flags left on disk by the old write-through "are
 * ignored on read"; obeying them would resurrect exactly the persisted state
 * that ADR removed. Dedup losers are found by `dedupWithinLogicalMonth` below.
 */
export function isHiddenFromStats(meta: TxMeta | undefined): boolean {
  return meta?.hiddenFromStats === true && meta.hiddenReason !== "deduplicated";
}

export function readMonthRowsRaw(month: MonthKey): MonthRead {
  const txs = readTxMonth(month) as Transaction[];
  const metas = readMetaMap(month);
  return { rows: txs.map((t) => joinRow(t, metas.get(t.txId))), metas };
}

export function adjacentMonths(month: MonthKey): MonthKey[] {
  const [y, m] = month.split("-").map(Number);
  const fmt = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, "0")}` as MonthKey;
  const prev = m === 1 ? fmt(y - 1, 12) : fmt(y, m - 1);
  const next = m === 12 ? fmt(y + 1, 1) : fmt(y, m + 1);
  return [prev, next];
}

export interface ResolvedMonth {
  /** Effective rows — the ONLY collection any aggregate may reduce over. */
  rows: TxRow[];
  /** Dedup losers (ADR-0014 decision 5). Feeds `deduplicatedCount`. */
  hidden: TxRow[];
  expected: ExpectedOccurrence[];
}

/**
 * Per-request context that memoises rule loading, raw month reads, and resolved
 * months. Stats GET handlers are read-only (ORGME-STATS-WRITE-ON-READ fix): a
 * dashboard resolves the current month plus six trend months, each of which
 * reads a ±1 window, so without a cache the same `tx_*`/`meta_*` file would be
 * read many times per request. The cache guarantees the ADR-0001 decision 1
 * budget of "each month file read at most once per request".
 */
export interface ResolveCtx {
  rules: RecurringRule[];
  cats: Category[];
  neutral: Set<string>;
  reads: Map<MonthKey, MonthRead>;
  resolved: Map<MonthKey, ResolvedMonth>;
}

export function makeResolveCtx(): ResolveCtx {
  const cats = loadCats();
  return {
    rules: loadRules(),
    cats,
    neutral: neutralCatIds(cats),
    reads: new Map(),
    resolved: new Map(),
  };
}

export function readMonthRowsCached(month: MonthKey, ctx: ResolveCtx): MonthRead {
  let r = ctx.reads.get(month);
  if (!r) {
    r = markNeutral(readMonthRowsRaw(month), ctx.neutral);
    ctx.reads.set(month, r);
  }
  return r;
}

/**
 * Every month the stats show: each month with a transaction file, plus each
 * month rows are attributed to without one (ORGME-LOGICAL-MONTH-LIST). A rent
 * paid on 30 January for February (`logicalMonth`, ADR-0014) has no
 * `tx_2026-02.json` of its own; listing months from file names alone made
 * February unselectable and left it out of the year's totals.
 *
 * `resolveMonth` takes rows from a month's neighbours only, so a month without
 * a file can only gain rows from the files beside it — only those are read,
 * through the request's cache. A row hidden from stats lists nothing.
 */
export function listStatsMonths(ctx: ResolveCtx): MonthKey[] {
  const fileMonths = listTxMonths() as MonthKey[];
  const months = new Set<MonthKey>(fileMonths);
  for (const m of fileMonths) {
    const gaps = adjacentMonths(m).filter((n) => !months.has(n));
    if (gaps.length === 0) continue;
    const { rows, metas } = readMonthRowsCached(m, ctx);
    for (const row of rows) {
      const meta = metas.get(row.txId);
      const effective = monthOf(row, meta);
      if (gaps.includes(effective) && !isHiddenFromStats(meta)) months.add(effective);
    }
  }
  return [...months].sort();
}

/**
 * Reads month plus ±1 neighbours, applies `monthOf` to pull in logical-month
 * shifts, dedups within (ruleId, logicalMonth) groups, and builds projected
 * occurrences.
 *
 * Read-only: dedup decisions (`hiddenFromStats`/`hiddenReason: "deduplicated"`)
 * are a pure derived cache — deterministic from the month rows + rules + the
 * `seriesId`/`logicalMonth` already bound on the sidecar by the mutation paths
 * (import, recurring-rule changes). They have no effect on the returned DTO
 * (effective/hidden membership and `deduplicatedCount` are recomputed each
 * request), so this handler no longer persists them back to `meta_*.json`.
 * The dedup outcome is reflected onto the in-memory rows only. See ADR-0014.
 */
export function resolveMonth(month: MonthKey, today: string, ctx: ResolveCtx): ResolvedMonth {
  const cached = ctx.resolved.get(month);
  if (cached) return cached;

  const rules = ctx.rules;
  const months = [month, ...adjacentMonths(month)];
  for (const m of months) readMonthRowsCached(m, ctx);

  // Collect rows whose effective month equals the requested month.
  const all: TxRow[] = [];
  for (const m of months) {
    const r = ctx.reads.get(m)!;
    for (const row of r.rows) {
      const meta = r.metas.get(row.txId);
      if (monthOf(row, meta) !== month) continue;
      // Explicitly hidden rows drop out here — before `dedupWithinLogicalMonth`
      // (so a hidden row can never win its group) and therefore before every
      // aggregate below. They are deliberately NOT pushed onto `hidden`: that
      // set is the dedup loser set `deduplicatedCount` reports (ADR-0014
      // decision 5), and a user-hidden row is not a deduplicated one.
      if (isHiddenFromStats(meta)) continue;
      all.push(row);
    }
  }

  const { effective, hidden, metaUpdates } = dedupWithinLogicalMonth(all, rules);

  // Reflect the derived dedup decisions onto the returned rows in memory only
  // — never write to disk on a read. Only effective rows carry updates here
  // (dedup losers land in `hidden`, which the DTO consumes as a count).
  if (metaUpdates.length) {
    const updById = new Map(metaUpdates.map((u) => [u.txId, u]));
    for (const r of effective) {
      const u = updById.get(r.txId);
      if (!u) continue;
      if (u.hiddenFromStats) {
        r.hidden = true;
        r.hiddenReason = u.hiddenReason;
      } else {
        r.hidden = undefined;
        r.hiddenReason = undefined;
      }
    }
  }

  const expected: ExpectedOccurrence[] = [];
  for (const rule of rules) {
    const occ = buildExpected(month, rule, effective, today);
    if (occ) expected.push(occ);
  }

  const resolved: ResolvedMonth = { rows: effective, hidden, expected };
  ctx.resolved.set(month, resolved);
  return resolved;
}

/**
 * Day groups for a list. `daySumCents` leaves neutral rows out (ADR-0019),
 * except in a category's own list, where every row is of that one category.
 */
export function buildGroups(sorted: TxRow[], sumNeutral = false): TransactionGroup[] {
  const groups: TransactionGroup[] = [];
  let lastDate: string | null = null;
  for (const t of sorted) {
    if (t.date !== lastDate) {
      const dayLabel = new Date(t.date + "T00:00:00").toLocaleDateString("de-DE", {
        weekday: "short",
        day: "numeric",
        month: "long",
      });
      groups.push({
        date: t.date,
        dayLabel,
        daySumCents: 0,
        transactions: [],
      });
      lastDate = t.date;
    }
    const g = groups.at(-1)!;
    if (sumNeutral || !t.neutral) g.daySumCents += t.amountCents;
    g.transactions.push(t);
  }
  return groups;
}

/**
 * The server's **local** calendar date. Transaction dates are calendar dates,
 * so "today" must be the local day too — `toISOString().slice(0, 10)` is the
 * UTC day and is off by one every local evening in UTC+ zones.
 */
export function todayISO(): string {
  return localDateKey();
}
// ── GET /api/stats/dashboard?month=YYYY-MM ───────────────────────────────────

/** The dashboard DTO of `month` (newest month when it is unknown or empty). */
export function dashboardStats(requested: string): DashboardStats {
  const ctx = makeResolveCtx();
  const months = listStatsMonths(ctx).reverse();
  const month: MonthKey = months.includes(requested) ? requested : (months[0] ?? "");

  // Read before the empty-ledger branch: `totalBudgetCents` describes the
  // configured categories, not the requested month, so it must carry its real
  // value even when nothing has been imported yet. Reporting 0 there would
  // make a fresh install show "Gesamtbudget: 0,00 €" with budgets on screen.
  // Neutral categories have no budget and no spending line (ADR-0019).
  const cats = countedCats(ctx.cats);

  if (!month) {
    return {
      months: [],
      incomeCents: 0,
      expenseCents: 0,
      balanceCents: 0,
      saveRate: 0,
      byCat: [],
      trend: [],
      budgetStatus: [],
      totalBudgetCents: totalBudgetCentsOf(cats),
      neutralInCents: 0,
      neutralOutCents: 0,
      expected: [],
      expectedIncomeCents: 0,
      expectedExpenseCents: 0,
      deduplicatedCount: 0,
    } satisfies DashboardStats;
  }

  const today = todayISO();
  const { rows, hidden, expected } = resolveMonth(month, today, ctx);
  // Neutral rows (ADR-0019) are in no total below; they get their own line.
  const tx = counted(rows);

  // Every sum below is integer cents in, integer cents out (ADR-0016).
  const incomeCents = tx.filter((t) => t.amountCents > 0).reduce((s, t) => s + t.amountCents, 0);
  const expenseCents = tx.filter((t) => t.amountCents < 0).reduce((s, t) => s + t.amountCents, 0);
  const balanceCents = incomeCents + expenseCents;
  // saveRate is a percentage, not money — float is correct here.
  const saveRate = incomeCents > 0 ? (balanceCents / incomeCents) * 100 : 0;

  const byCat = cats
    .map((c) => ({
      catId: c.id,
      spentCents: tx
        .filter((t) => t.cat === c.id && t.amountCents < 0)
        .reduce((s, t) => s + Math.abs(t.amountCents), 0),
    }))
    .filter((c) => c.spentCents > 0);

  /**
   * The six months **ending at the selected month**, not the six newest in the
   * ledger. `months` is sorted descending and `month` is guaranteed to be in
   * it (the `!month` branch returned early), so slicing from its index walks
   * backwards in time and the reverse puts the chart in calendar order.
   *
   * Selecting an older month used to return that month's totals beside a trend
   * of the most recent six — two different periods in one payload, with
   * nothing on screen saying so.
   *
   * Fewer than six is correct near the start of the ledger: the window is not
   * padded. Months with no transactions are absent from `months` entirely, so
   * the window counts months that exist rather than calendar months — the same
   * meaning `months` carries everywhere else in this payload.
   */
  const monthIdx = months.indexOf(month);
  const trendMonths = months.slice(monthIdx, monthIdx + 6).reverse();
  const trend = trendMonths.map((m) => {
    const mt = counted(resolveMonth(m, today, ctx).rows);
    return {
      month: m,
      label: monthLabel(m),
      incomeCents: mt.filter((t) => t.amountCents > 0).reduce((s, t) => s + t.amountCents, 0),
      expenseCents: Math.abs(
        mt.filter((t) => t.amountCents < 0).reduce((s, t) => s + t.amountCents, 0),
      ),
    };
  });

  const budgetStatus = cats.map((c) => {
    const spentCents = tx
      .filter((t) => t.cat === c.id && t.amountCents < 0)
      .reduce((s, t) => s + Math.abs(t.amountCents), 0);
    const pct = c.budgetCents > 0 ? Math.min((spentCents / c.budgetCents) * 100, 100) : 0;
    return {
      catId: c.id,
      spentCents,
      budgetCents: c.budgetCents,
      pct,
      // `budgetCents: 0` means "no budget set", not "a budget of zero" — so
      // any spend must not read as over budget. `pct` already guards this;
      // `over` did not, which made every unbudgeted category with a single
      // expense render red once the view started trusting the server value
      // (ADR-0001) instead of recomputing the guard locally.
      over: c.budgetCents > 0 && spentCents > c.budgetCents,
    };
  });

  const countedExpected = expected.filter((e) => !ctx.neutral.has(e.cat));
  const expectedIncomeCents = countedExpected
    .filter((e) => e.amountCents > 0)
    .reduce((s, e) => s + e.amountCents, 0);
  const expectedExpenseCents = countedExpected
    .filter((e) => e.amountCents < 0)
    .reduce((s, e) => s + e.amountCents, 0);

  return {
    months,
    incomeCents,
    expenseCents,
    balanceCents,
    saveRate,
    byCat,
    trend,
    budgetStatus,
    // Same `cats` array `budgetStatus` was built from, so the total and the
    // rows can never disagree.
    totalBudgetCents: totalBudgetCentsOf(cats),
    ...neutralSums(rows),
    expected,
    expectedIncomeCents,
    expectedExpenseCents,
    deduplicatedCount: hidden.length,
  } satisfies DashboardStats;
}

// ── GET /api/stats/transactions ──────────────────────────────────────────────

export interface TransactionsFilter {
  type: "all" | "income" | "expense";
  /** Category id; `null` for every category. */
  cat: string | null;
  /** Free text over `desc`, `_remit` and `_addl`; `null` for none. */
  q: string | null;
}

/** The transaction list DTO of `requested` month (newest when unknown) under `filter`. */
export function transactionsStats(
  requested: string,
  filter: TransactionsFilter,
): TransactionsStats {
  const ctx = makeResolveCtx();
  const months = listStatsMonths(ctx).reverse();
  const month: MonthKey = months.includes(requested) ? requested : (months[0] ?? "");
  const q = filter.q ? filter.q.toLowerCase().trim() : null;
  const { type, cat: catFilter } = filter;

  if (!month) {
    return {
      months: [],
      month: "",
      totalCount: 0,
      totalSumCents: 0,
      neutralInCents: 0,
      neutralOutCents: 0,
      groups: [],
      expected: [],
      deduplicatedCount: 0,
    } satisfies TransactionsStats;
  }

  const today = todayISO();
  const { rows, hidden, expected } = resolveMonth(month, today, ctx);
  let tx: TxRow[] = rows.sort((a, b) => b.date.localeCompare(a.date));
  // A neutral row is neither income nor spending (ADR-0019): only "all"
  // lists it.
  if (type === "income") tx = tx.filter((t) => t.amountCents > 0 && !t.neutral);
  if (type === "expense") tx = tx.filter((t) => t.amountCents < 0 && !t.neutral);
  if (catFilter) tx = tx.filter((t) => t.cat === catFilter);
  if (q)
    tx = tx.filter(
      (t) =>
        t.desc.toLowerCase().includes(q) ||
        (t._remit ?? "").toLowerCase().includes(q) ||
        (t._addl ?? "").toLowerCase().includes(q),
    );

  return {
    months,
    month,
    totalCount: tx.length,
    totalSumCents: counted(tx).reduce((s, t) => s + t.amountCents, 0),
    ...neutralSums(tx),
    groups: buildGroups(tx),
    expected,
    deduplicatedCount: hidden.length,
  } satisfies TransactionsStats;
}

// ── GET /api/stats/recurring ─────────────────────────────────────────────────

/**
 * Monthly-equivalent of a detected series, rounded to whole cents (ADR-0016).
 * One twelfth of `yearlyCents`, so a weekly series counts 52 / 12 weeks per
 * month, not 4.
 */
export function normalizeToMonthlyCents(r: RecurringItem): number {
  return roundCents(r.yearlyCents / 12);
}

/** The Abo detection DTO; `query` narrows by `desc`. */
export function recurringStats(query: string | null): RecurringStats {
  const q = query ? query.toLowerCase().trim() : null;
  const months = listTxMonths() as MonthKey[];
  // Detection deliberately bypasses `resolveMonth` (it scans every month at
  // once, and ADR-0014 keeps detection separate from rule-driven dedup), but
  // `hiddenFromStats` still applies: this endpoint reports money totals, and a
  // row the user hid must not feed them or raise an Abo suggestion.
  // Neutral rows (ADR-0019) are no Abo and no cost either.
  const neutral = neutralCatIds(loadCats());
  const all: TxRow[] = months.flatMap((m) => {
    const r = readMonthRowsRaw(m);
    return r.rows.filter(
      (row) => !isHiddenFromStats(r.metas.get(row.txId)) && !neutral.has(row.cat),
    );
  });

  const ignoredRaw = kvGet("fdv2_abo_ignored");
  const ignoredKeys: string[] = ignoredRaw ? (JSON.parse(ignoredRaw) as string[]) : [];

  const remindersRaw = kvGet("fdv2_abo_reminders");
  const reminders: Record<string, string> = remindersRaw
    ? (JSON.parse(remindersRaw) as Record<string, string>)
    : {};

  const allItems = detectRecurring(all, ignoredKeys, todayISO());
  for (const item of allItems) {
    if (reminders[item.key]) item.reminder = reminders[item.key];
  }

  const matchesQuery = (r: RecurringItem) => !q || r.desc.toLowerCase().includes(q);
  const filtered = allItems.filter(matchesQuery);
  // Separate call, separate list: credits never feed the cost totals below.
  const income = detectRecurring(all, ignoredKeys, todayISO(), "income").filter(matchesQuery);
  const items = filtered.filter((r) => r.confidence === "high");
  const unconfirmed = filtered.filter((r) => r.confidence === "low");

  const totalYearlyCents = items.reduce((s, r) => s + r.yearlyCents, 0);
  const totalMonthlyCents = items.reduce((s, r) => s + normalizeToMonthlyCents(r), 0);

  return {
    items,
    unconfirmed,
    income,
    totalYearlyCents,
    totalMonthlyCents,
  } satisfies RecurringStats;
}
