import { Router } from "express";
import type { Request, Response } from "express";
import { monthOfRow } from "./monthOf.ts";
import { MONTHS_DE } from "../../shared/kernel/format.ts";
import { roundCents } from "../../shared/kernel/money.ts";
import type { DepotStats, DepotWhatIf } from "../../shared/ledger/depot.ts";
import { buildDepotStats } from "./depotStats.ts";
import { answerDepotWhatIf } from "./depotWhatIf.ts";
import {
  readDepotBookingRows,
  readDepotPositions,
  readDepotPrices,
  readDepotWatchlist,
} from "./depotStore.ts";
import {
  buildGroups,
  counted,
  countedCats,
  dashboardStats,
  listStatsMonths,
  makeResolveCtx,
  recurringStats,
  resolveMonth,
  todayISO,
  transactionsStats,
} from "./statsQueries.ts";
import type {
  TxRow,
  MonthKey,
  JahresansichtStats,
  JahresMonthRow,
  KategorieStats,
} from "../../shared/kernel/types.ts";

export const statsRouter = Router();

// ── GET /api/stats/dashboard?month=YYYY-MM ───────────────────────────────────

statsRouter.get("/dashboard", (req: Request, res: Response) => {
  res.json(dashboardStats(String(req.query.month ?? "")));
});

// ── GET /api/stats/transactions?month=YYYY-MM&type=all|income|expense&cat=id ──

statsRouter.get("/transactions", (req: Request, res: Response) => {
  res.json(
    transactionsStats(String(req.query.month ?? ""), {
      type: String(req.query.type ?? "all") as "all" | "income" | "expense",
      cat: req.query.cat ? String(req.query.cat) : null,
      q: req.query.q ? String(req.query.q) : null,
    }),
  );
});

// ── GET /api/stats/recurring ─────────────────────────────────────────────────

statsRouter.get("/recurring", (req: Request, res: Response) => {
  res.json(recurringStats(req.query.q ? String(req.query.q) : null));
});

// ── GET /api/stats/jahresansicht?year=YYYY ───────────────────────────────────

statsRouter.get("/jahresansicht", (req: Request, res: Response) => {
  const ctx = makeResolveCtx();
  const allMonths = listStatsMonths(ctx);
  const years = [...new Set(allMonths.map((m) => +m.slice(0, 4)))].sort().reverse();
  const requestedYear = req.query.year ? +req.query.year : (years[0] ?? new Date().getFullYear());
  const year = years.includes(requestedYear) ? requestedYear : (years[0] ?? requestedYear);

  const cats = countedCats(ctx.cats);
  const today = todayISO();

  const monthCache: Record<MonthKey, TxRow[]> = {};
  for (let i = 1; i <= 12; i++) {
    const key = `${year}-${String(i).padStart(2, "0")}` as MonthKey;
    monthCache[key] = allMonths.includes(key) ? resolveMonth(key, today, ctx).rows : [];
  }

  let kumuliertCents = 0;
  const monthly: JahresMonthRow[] = MONTHS_DE.map((label, i) => {
    const key = `${year}-${String(i + 1).padStart(2, "0")}` as MonthKey;
    // `txCount` counts every listed row; the sums leave neutral ones out.
    const tx = counted(monthCache[key]);
    const incomeCents = tx.filter((t) => t.amountCents > 0).reduce((s, t) => s + t.amountCents, 0);
    const expenseCents = Math.abs(
      tx.filter((t) => t.amountCents < 0).reduce((s, t) => s + t.amountCents, 0),
    );
    const saldoCents = incomeCents - expenseCents;
    kumuliertCents += saldoCents;
    return {
      month: key,
      label,
      incomeCents,
      expenseCents,
      saldoCents,
      txCount: monthCache[key].length,
      kumuliertCents,
    };
  });

  const yearTx = counted(Object.values(monthCache).flat());
  const catYear = cats
    .map((c) => {
      const spentCents = Math.abs(
        yearTx
          .filter((t) => t.amountCents < 0 && t.cat === c.id)
          .reduce((s, t) => s + t.amountCents, 0),
      );
      const budgetCents = c.budgetCents * 12;
      const pct = budgetCents > 0 ? Math.min((spentCents / budgetCents) * 100, 100) : 0;
      return {
        catId: c.id,
        spentCents,
        budgetCents,
        pct,
        // `budgetCents: 0` means "no budget set", as on the dashboard
        // (ORGME-YEAR-OVER-BUDGET).
        over: budgetCents > 0 && spentCents > budgetCents,
      };
    })
    .filter((c) => c.spentCents > 0);

  // Which months "count" is an aggregation decision and stays on this side of
  // the boundary (ADR-0001). `monthly` keeps all twelve so the chart's axis and
  // its cumulative line stay unbroken; the month table renders this subset.
  const monthlyNonEmpty = monthly.filter((m) => m.txCount > 0);

  res.json({
    years,
    year,
    monthly,
    monthlyNonEmpty,
    catYear,
  } satisfies JahresansichtStats);
});

// ── GET /api/stats/kategorie?cat=catId&month=YYYY-MM ─────────────────────────

statsRouter.get("/kategorie", (req: Request, res: Response) => {
  const catId = req.query.cat ? String(req.query.cat) : null;
  if (!catId) return void res.status(400).json({ error: "cat parameter required" });

  const ctx = makeResolveCtx();
  const months = listStatsMonths(ctx).reverse();
  const requested = String(req.query.month ?? "");
  const month: MonthKey = months.includes(requested) ? requested : (months[0] ?? "");

  if (!month) {
    return void res.json({
      months: [],
      month: "",
      totalAmountCents: 0,
      totalCount: 0,
      allTimeAmountCents: 0,
      allTimeCount: 0,
      monthsWithTx: 0,
      avgPerMonthCents: 0,
      groups: [],
    } satisfies KategorieStats);
  }

  const today = todayISO();
  const monthTx = resolveMonth(month, today, ctx)
    .rows.filter((t) => t.cat === catId)
    .sort((a, b) => b.date.localeCompare(a.date));

  const allTime = months.flatMap((m) =>
    resolveMonth(m, today, ctx).rows.filter((t) => t.cat === catId),
  );
  // `monthOf(t, undefined)` always fell through to `t.date.slice(0, 7)` and
  // discarded the `logicalMonth` the joined row already carries — the legacy
  // pattern ADR-0014 decision 3 forbids in stats code. Rows pulled into a
  // neighbouring accounting month were counted as extra months, inflating the
  // divisor and shrinking `avgPerMonthCents`.
  const monthsWithTx = new Set(allTime.map(monthOfRow)).size || 1;
  const allTimeAmountCents = allTime.reduce((s, t) => s + t.amountCents, 0);

  res.json({
    months,
    month,
    totalAmountCents: monthTx.reduce((s, t) => s + t.amountCents, 0),
    totalCount: monthTx.length,
    allTimeAmountCents,
    allTimeCount: allTime.length,
    monthsWithTx,
    // Mean over months, rounded to whole cents (ADR-0016).
    avgPerMonthCents: roundCents(allTimeAmountCents / monthsWithTx),
    groups: buildGroups(monthTx, true),
  } satisfies KategorieStats);
});

// ── GET /api/stats/depot ──────────────────────────────────────────────────────
//
// The Depot view's figures (ADR-0023): positions at their effective prices
// (entered or from the snapshot), their bookings, dividends, costs and
// reconciliation, „Buchungen ohne Bestand“, unassigned rows, cash flows per
// year and „Saldo laut Buchungen“. Every month file is read once. With no
// snapshot: `asOf` null and no positions; the bookings still show. A stored snapshot or prices file of the wrong shape
// throws `UnreadableDataFileError` (German 500 naming the file), never an
// empty depot (ADR-0002 decision 6).

statsRouter.get("/depot", (_req: Request, res: Response) => {
  res.json(
    buildDepotStats(
      readDepotPositions(),
      readDepotPrices(),
      readDepotBookingRows(),
      readDepotWatchlist(),
    ) satisfies DepotStats,
  );
});

// ── GET /api/stats/depot/what-if ──────────────────────────────────────────────
//
// Was-wäre-wenn for a held position (ADR-0023, slice 4):
// `?isin=&side=buy|sell&qty=&price=&fee=`, the numbers as German decimals.
// Answers `DepotWhatIf`, computed by `buildDepotWhatIf`, before tax. Stores
// nothing. 400 for bad input, a sale of more than the held Anzahl, or figures
// too large to be exact integers; 404 for
// an ISIN that is not held.

statsRouter.get("/depot/what-if", (req: Request, res: Response) => {
  const answer = answerDepotWhatIf(
    req.query as Record<string, unknown>,
    readDepotPositions(),
    readDepotWatchlist(),
  );
  if ("error" in answer) return void res.status(answer.status).json({ error: answer.error });
  res.json(answer.whatIf satisfies DepotWhatIf);
});
