import { z } from "zod";
import { financeTool } from "../assistant/financeTool.ts";
import { fmtCents } from "../../shared/kernel/format.ts";
import {
  fmtPct,
  fmtPriceE4,
  fmtQtyMicro,
  type DepotBookedOnlyStats,
  type DepotBookingRow,
  type DepotPositionStats,
  type DepotStats,
  type DepotWhatIf,
} from "../../shared/ledger/depot.ts";
import { buildDepotStats } from "./depotStats.ts";
import {
  readDepotBookingRows,
  readDepotPositions,
  readDepotPrices,
  readDepotWatchlist,
} from "./depotStore.ts";
import { answerDepotWhatIf } from "./depotWhatIf.ts";
import {
  dashboardStats,
  loadCats,
  normalizeToMonthlyCents,
  recurringStats,
  transactionsStats,
} from "./statsQueries.ts";
import { bookingRef } from "./bookingRef.ts";
import { categoryIdOf } from "./categoryAdmin.ts";
import { isMonthKey } from "../../shared/kernel/dateKey.ts";
import type { Category, RecurringItem, TxRow } from "../../shared/kernel/types.ts";

/**
 * The depot assistant's read-only tools (ADR-0007, ADR-0023, slice 5). Each
 * returns a projection of the figures the Depot view shows, formatted as the
 * view formats them: ISIN, name and figures only. A booking is reduced to
 * date, kind, quantity and amount; no transaction id, no `desc`, no `_remit`
 * (order number, a deposit's free text) and no IBAN reaches the model
 * (ADR-0007 decision 8). „Nicht zugeordnet“ rows are counted, never listed,
 * because only their `desc` identifies them.
 */

const signed = (cents: number) => fmtCents(cents, true);

/** A booking as the model may see it. */
export function depotBookingForAI(b: DepotBookingRow) {
  return {
    date: b.date,
    kind: b.kind,
    quantity: b.qtyMicro === null ? null : fmtQtyMicro(b.qtyMicro),
    amount: signed(b.amountCents),
  };
}

function positionSummary(p: DepotPositionStats) {
  return {
    isin: p.isin,
    name: p.name,
    kind: p.kind,
    quantity: fmtQtyMicro(p.qtyMicro),
    purchaseValue: fmtCents(p.costCents),
    price: fmtPriceE4(p.priceE4),
    priceDate: p.priceDate,
    priceSource: p.priceSource === "manual" ? "entered" : "bank snapshot",
    value: fmtCents(p.valueCents),
    gain: signed(p.gainCents),
    gainPercent: p.gainPct === null ? null : fmtPct(p.gainPct),
    dividends: fmtCents(p.dividendsCents),
    bookingsExplainPosition: p.reconciliation,
  };
}

function bookedOnlySummary(b: DepotBookedOnlyStats) {
  return {
    isin: b.isin,
    name: b.name,
    quantityByBookings: fmtQtyMicro(b.orderedQtyMicro),
    paidByBookings: fmtCents(b.cashPaidCents),
    dividends: fmtCents(b.dividendsCents),
  };
}

/** `get_depot_overview`: the Depot view's figures, without bookings. */
export function depotOverviewForAI(s: DepotStats) {
  return {
    pricesAsOf: s.asOf,
    oldestPriceDate: s.totals.oldestPriceDate,
    totals: {
      purchaseValue: fmtCents(s.totals.costCents),
      value: fmtCents(s.totals.valueCents),
      gain: signed(s.totals.gainCents),
      gainPercent: s.totals.gainPct === null ? null : fmtPct(s.totals.gainPct),
      paidByBookings: fmtCents(s.totals.cashPaidCents),
      dividends: fmtCents(s.totals.dividendsCents),
    },
    positions: s.positions.map(positionSummary),
    bookedWithoutPosition: s.bookedOnly.map(bookedOnlySummary),
    unassignedBookingCount: s.unassigned.length,
    cashFlowsPerYear: s.cashFlows.map((y) => ({
      year: y.year,
      deposits: signed(y.depositsCents),
      payouts: signed(y.payoutsCents),
      purchases: signed(y.purchasesCents),
      sales: signed(y.salesCents),
      settlements: signed(y.settlementsCents),
      dividends: signed(y.dividendsCents),
      taxRefunds: signed(y.taxRefundsCents),
      other: signed(y.otherCents),
      total: signed(y.totalCents),
    })),
    watchedAsOf: s.watchAsOf,
    watched: s.watched.map((w) => ({
      isin: w.isin,
      name: w.name,
      kind: w.kind,
      held: w.held,
      referencePrice: w.refPriceE4 === null ? null : fmtPriceE4(w.refPriceE4),
      price: fmtPriceE4(w.priceE4),
      priceDate: w.priceDate,
      priceSource:
        w.priceSource === "manual" ? "entered" : w.held ? "bank holdings" : "bank watchlist",
      changeSinceReference: w.changePct === null ? null : fmtPct(w.changePct),
    })),
    balanceByBookings: fmtCents(s.cashBalanceCents),
    balanceNote:
      "Computed from the imported bookings, not the bank's balance. Wrong if the export does not start at the account opening, if a booking cancelled later was not removed by a later import, or if a booking was reworded between two exports.",
  };
}

/** `get_depot_position`: one security of the view, with its bookings; `null` when the view has none. */
export function depotPositionForAI(s: DepotStats, isin: string) {
  const p = s.positions.find((x) => x.isin === isin);
  if (p)
    return {
      ...positionSummary(p),
      wkn: p.wkn,
      averagePurchasePrice: p.avgPriceE4 === null ? null : fmtPriceE4(p.avgPriceE4),
      bankSnapshotPrice: fmtPriceE4(p.snapshotPriceE4),
      bankSnapshotPriceDate: p.snapshotPriceDate,
      quantityByBookings: fmtQtyMicro(p.orderedQtyMicro),
      paidByBookings: fmtCents(p.cashPaidCents),
      purchaseValueLessPaid: p.costDiffCents === null ? null : signed(p.costDiffCents),
      dividendsPerYear: p.dividendsByYear.map((y) => ({
        year: y.year,
        dividends: fmtCents(y.cents),
      })),
      gainWithDividends: signed(p.gainWithDividendsCents),
      bookings: p.bookings.map(depotBookingForAI),
    };
  const b = s.bookedOnly.find((x) => x.isin === isin);
  if (b)
    return {
      ...bookedOnlySummary(b),
      held: false,
      bookings: b.bookings.map(depotBookingForAI),
    };
  return null;
}

/** `simulate_trade`: the what-if route's answer, formatted. */
export function depotWhatIfForAI(w: DepotWhatIf) {
  const sell = w.side === "sell";
  return {
    isin: w.isin,
    side: w.side,
    quantity: fmtQtyMicro(w.qtyMicro),
    price: fmtPriceE4(w.priceE4),
    fee: fmtCents(w.feeCents),
    tradeValue: fmtCents(w.tradeValueCents),
    [sell ? "proceeds" : "payment"]: signed(w.cashCents),
    ...(sell
      ? {
          soldPurchaseValue: fmtCents(w.soldCostCents ?? 0),
          resultBeforeTax: signed(w.resultCents ?? 0),
        }
      : {}),
    quantityAfter: fmtQtyMicro(w.qtyAfterMicro),
    purchaseValueAfter: fmtCents(w.costAfterCents),
    averagePriceAfter: w.avgPriceAfterE4 === null ? null : fmtPriceE4(w.avgPriceAfterE4),
    note: sell
      ? "Before tax. The sold purchase value follows the average price."
      : "Before tax. The new average price is the break-even price.",
  };
}

function readDepotStats(): DepotStats {
  return buildDepotStats(
    readDepotPositions(),
    readDepotPrices(),
    readDepotBookingRows(),
    readDepotWatchlist(),
  );
}

/**
 * The depot tools, joined into the assistant's tools by
 * `createAssistantTools`. Each call reads the stored documents again, so the model
 * sees the figures of the moment it asks.
 */
export function createDepotTools() {
  const overview = financeTool(() => depotOverviewForAI(readDepotStats()), {
    name: "get_depot_overview",
    kind: "read",
    description:
      "The depot's positions with value and gain, the totals, securities with bookings but no position, the cash flows per year and the balance by bookings.",
    schema: z.object({}),
  });

  const position = financeTool(
    ({ isin }) =>
      depotPositionForAI(readDepotStats(), isin) ?? {
        error: "This ISIN is neither held nor booked.",
      },
    {
      name: "get_depot_position",
      kind: "read",
      description:
        "One security by ISIN: its figures, costs, dividends per year and its bookings (date, kind, quantity, amount).",
      schema: z.object({
        isin: z.string().max(12).describe("The ISIN, e.g. DE0007164600"),
      }),
    },
  );

  const simulate = financeTool(
    ({ isin, side, quantity, price, fee }) => {
      const answer = answerDepotWhatIf(
        { isin, side, qty: quantity, price, fee: fee ?? "" },
        readDepotPositions(),
        readDepotWatchlist(),
      );
      return "error" in answer ? { error: answer.error } : depotWhatIfForAI(answer.whatIf);
    },
    {
      name: "simulate_trade",
      kind: "read",
      description:
        "What-if for a held security (buy or sale) or a watched one (buy only), at a price, before tax. Stores nothing. Numbers are German decimals as text, e.g. '4' or '30,50'.",
      schema: z.object({
        isin: z.string().max(12),
        side: z.enum(["buy", "sell"]),
        quantity: z.string().max(30).describe("Number of shares, e.g. '4' or '0,5'"),
        price: z.string().max(30).describe("Price per share in EUR, e.g. '30,50'"),
        fee: z.string().max(30).optional().describe("Order fee in EUR, e.g. '1,00'"),
      }),
    },
  );

  return [overview, position, simulate];
}

// ── Haushaltsbuch tools (ADR-0007, ADR-0001) ─────────────────────────────────

const MAX_TRANSACTION_ROWS = 50;

/**
 * A Haushaltsbuch row as the model may see it (owner decision, ADR-0007,
 * ADR-0007 decision 8): date, amount, category label, `desc` and the owner's note.
 * Nothing else leaves the server: no transaction id, no IBAN or BIC, no `_`
 * import field. Every Haushaltsbuch tool builds its rows with this function.
 */
export function transactionForAI(row: TxRow, cats: Category[]) {
  const category = cats.find((c) => c.id === row.cat)?.label ?? row.cat;
  return {
    ref: bookingRef(row.txId),
    date: row.date,
    amount: signed(row.amountCents),
    category,
    desc: row.desc,
    ...(row.notes ? { note: row.notes } : {}),
    ...(row.neutral ? { neutral: true } : {}),
  };
}

/** The refusal of a month without bookings. It names the newest months that have some. */
const noDataFor = (month: string, months: string[]) =>
  `No data for ${month}. Months with data: ${months.slice(0, 12).join(", ")}.`;

/** `get_month_overview`: income, spending and each category's spend and budget. */
export function monthOverviewForAI(requested: string | undefined) {
  const months = dashboardStats("").months;
  if (months.length === 0) return { error: "The Haushaltsbuch has no transactions yet." };
  const month = requested ?? months[0];
  if (!months.includes(month)) return { error: noDataFor(month, months) };
  const d = dashboardStats(month);
  const cats = loadCats();
  const label = (id: string) => cats.find((c) => c.id === id)?.label ?? id;
  return {
    month,
    income: fmtCents(d.incomeCents),
    spending: fmtCents(Math.abs(d.expenseCents)),
    balance: signed(d.balanceCents),
    neutralIn: fmtCents(d.neutralInCents),
    neutralOut: fmtCents(Math.abs(d.neutralOutCents)),
    neutralNote:
      "Transfers between own accounts and loans (neutral categories) are in neither income nor spending.",
    categories: d.budgetStatus
      .filter((b) => b.spentCents > 0 || b.budgetCents > 0)
      .map((b) => ({
        category: label(b.catId),
        spent: fmtCents(b.spentCents),
        budget: b.budgetCents > 0 ? fmtCents(b.budgetCents) : null,
        overBudget: b.over,
      })),
    totalBudget: fmtCents(d.totalBudgetCents),
  };
}

/** `list_transactions`: at most 50 rows of one month, newest first. */
export function transactionListForAI(args: {
  month?: string;
  category?: string;
  query?: string;
  type?: "income" | "expense" | "all";
}) {
  const cats = loadCats();
  let cat: string | null = null;
  if (args.category) {
    cat = categoryIdOf(cats, args.category);
    if (!cat) return { error: `Unknown category "${args.category}".` };
  }
  const stats = transactionsStats(args.month ?? "", {
    type: args.type ?? "all",
    cat,
    q: null,
  });
  if (stats.month === "") return { error: "The Haushaltsbuch has no transactions yet." };
  if (args.month && stats.month !== args.month)
    return { error: noDataFor(args.month, stats.months) };
  // Only what the model may see is searched: the bank's remittance text is not.
  const q = args.query?.trim().toLowerCase();
  const rows = stats.groups
    .flatMap((g) => g.transactions)
    .filter(
      (t) => !q || t.desc.toLowerCase().includes(q) || (t.notes ?? "").toLowerCase().includes(q),
    );
  return {
    month: stats.month,
    matchingCount: rows.length,
    transactions: rows.slice(0, MAX_TRANSACTION_ROWS).map((t) => transactionForAI(t, cats)),
  };
}

function recurringItemForAI(r: RecurringItem) {
  return {
    key: r.key,
    name: r.desc,
    monthlyAmount: signed(normalizeToMonthlyCents(r)),
    interval: r.freq,
    lastAmount: signed(r.avgCents),
    nextExpected: r.next,
  };
}

/** `list_recurring`: the Abos the Haushaltsbuch detects, with the monthly total. */
export function recurringForAI() {
  const r = recurringStats(null);
  return {
    items: r.items.map(recurringItemForAI),
    unconfirmed: r.unconfirmed.map(recurringItemForAI),
    totalMonthly: signed(r.totalMonthlyCents),
    totalYearly: signed(r.totalYearlyCents),
  };
}

/** The Haushaltsbuch tools: read-only, the figures of `/api/stats/*`. */
export { bookingRef };

export function createHaushaltsbuchTools() {
  const monthSchema = z
    .string()
    .max(7)
    .refine(isMonthKey, "Month as YYYY-MM")
    .describe("Month as YYYY-MM; the newest month when omitted");

  const overview = financeTool(({ month }) => monthOverviewForAI(month), {
    name: "get_month_overview",
    kind: "read",
    description:
      "Haushaltsbuch month: income, spending, balance, and for each category what was spent and its budget. Neutral categories are in no total.",
    schema: z.object({ month: monthSchema.optional() }),
  });

  const transactions = financeTool((args) => transactionListForAI(args), {
    name: "list_transactions",
    kind: "read",
    description:
      "Haushaltsbuch transactions of one month, newest first, at most 50: ref (names the booking in the write tools), date, amount, category, description and the owner's note. Optionally by category (id or name), text in the description or note, and type.",
    schema: z.object({
      month: monthSchema.optional(),
      category: z.string().max(100).optional(),
      query: z.string().max(100).optional(),
      type: z.enum(["income", "expense", "all"]).optional(),
    }),
  });

  const recurring = financeTool(() => recurringForAI(), {
    name: "list_recurring",
    kind: "read",
    description:
      "The recurring payments (Abos) detected in the Haushaltsbuch: key (names the Abo in the write tools), name, monthly amount and interval, with the monthly and yearly totals.",
    schema: z.object({}),
  });

  return [overview, transactions, recurring];
}
