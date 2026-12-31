// ── Ledger / bank-export domain + stats DTOs (shared client + server) ───────

/** ISO date string "YYYY-MM-DD" */
export type DateString = string;

/** Month key "YYYY-MM" */
export type MonthKey = string;

export type ViewId =
  "dashboard" | "buch" | "import" | "abos" | "jahr" | "settings" | "kat" | "depot";

/**
 * Canonical bank-side row. Immutable after import: never mutated to record user
 * intent. User annotations live in `TxMeta` keyed by `txId`. See ADR-0013.
 */
export interface Transaction {
  txId: string;
  date: DateString;
  desc: string;
  /** Signed integer cents (ADR-0016). Negative = expense. Never a float euro. */
  amountCents: number;
  // CAMT metadata fields (all optional)
  _payMethod?: string;
  _remit?: string;
  _remitStrd?: string;
  _valDate?: string;
  _mndtId?: string;
  _e2eId?: string;
  _bankRef?: string;
  _txCd?: string;
  _ultCdtr?: string;
  _cdtrNm?: string;
  _dbtrNm?: string;
  _cdtrIban?: string;
  _cdtrBic?: string;
  _dbtrIban?: string;
  _dbtrBic?: string;
  _ccy?: string;
  _purp?: string;
  _sts?: string;
  _addl?: string;
}

/**
 * Sidecar annotation for a `Transaction`, keyed by `txId`. Stored alongside the
 * tx month file as `meta_YYYY-MM.json`. All fields except `txId` are optional;
 * absent meta means "no overrides". See ADR-0013.
 */
/**
 * Who set `TxMeta.catOverride` (ORGME-CAT-PROVENANCE). Precedence at import
 * is `rule` over `auto`; nothing automatic replaces a `manual` category.
 *
 * - `"auto"` — the keyword rules (`fdv2_cat_rules`), at import or by
 *   `POST /api/recategorize`. The only kind a keyword change recomputes.
 * - `"rule"` — a recurring rule's `defaultCat` (ADR-0014), at import or when
 *   a rule is bound to an uncategorised row.
 * - `"manual"` — the owner picked it: the booking form, the recategorise
 *   dialog, a changed category in the import preview, or an Abo's bulk change.
 */
export type CatSource = "auto" | "rule" | "manual";

export interface TxMeta {
  txId: string;
  /** User-assigned (or import-time auto-categorised) category id. */
  catOverride?: string;
  /**
   * Who set `catOverride`; see `CatSource`. A category without one is treated
   * as not automatic, so nothing recomputes it. Rows written before the field
   * existed are labelled once at startup (`server/ledger/catSource.ts`).
   */
  catSource?: CatSource;
  /** Phase 2: id of a `RecurringRule` this tx is bound to. */
  seriesId?: string;
  /** Phase 2: accounting-month override. Stats group by this when set. */
  logicalMonth?: MonthKey;
  /** Phase 2: hide this row from stats totals (e.g. dedup by recurring rule). */
  hiddenFromStats?: boolean;
  hiddenReason?: "deduplicated" | "manual";
  notes?: string;
}

// ── Per-record transaction mutation DTOs (ADR-0017) ──────────────────────────

/**
 * Body of `POST /api/tx/:month` — one complete bank row. The server validates
 * that `txId` is present and unique within `:month`, that `amountCents` is an
 * integer (ADR-0016) and that `date` falls inside `:month`. Unknown keys are
 * rejected so user intent (`cat`, `planned`, …) can never land on a bank row.
 */
export type CreateTxRequest = Transaction;

/** `201` body of `POST /api/tx/:month` — the row as persisted. */
export type CreateTxResponse = Transaction;

/**
 * Body of `PATCH /api/tx/:month/:txId` — partial bank-row update. `txId` is
 * immutable (sending it with a different value is a `400`), and a `date` that
 * would move the row into another month is rejected: cross-month moves are
 * delete + create, never a patch (ADR-0017).
 */
export type PatchTxRequest = Partial<Omit<Transaction, "txId">>;

/** `200` body of `PATCH /api/tx/:month/:txId` — the merged row. */
export type PatchTxResponse = Transaction;

// ── Import commit (ADR-0003 decision 6) ──────────────────────────────────────

/**
 * Body of `POST /api/import/commit` — the rows of one import preview. Each row
 * is validated like a `POST /api/tx/:month` body. The server computes every
 * row's sidecar itself (keyword category, recurring-rule binding, logical
 * month); `picks` carries only the categories the owner changed in the
 * preview, by `txId`, and those are stored as `catSource: "manual"`.
 */
export interface ImportCommitRequest {
  transactions: Transaction[];
  picks?: Record<string, string>;
  /**
   * Stored rows to delete with their sidecar entries: the rows the bank
   * cancelled later that the owner left ticked in the preview
   * (`ParseMeta.cancelledStored`, ADR-0021 decision 7). `transactions` may be
   * empty when this is not.
   */
  remove?: Array<{ month: MonthKey; txId: string }>;
}

/**
 * `200` body of `POST /api/import/commit`. `skipped` counts rows already on
 * disk (dedup by `txId`). A month that could not be written is listed in
 * `failures` with readable copy; the other months are written regardless,
 * and committing the same rows again only adds what is still missing.
 */
export interface ImportCommitResponse {
  added: number;
  skipped: number;
  /** Rows of `remove` that were stored and are now deleted. */
  removed: number;
  failures: Array<{ month: MonthKey; error: string }>;
}

/** JSON error body returned by every `/api/*` failure (ADR-0004). */
export interface ApiErrorBody {
  error: string;
}

/**
 * Wire-format row returned by stats endpoints — `Transaction` joined with its
 * `TxMeta`. Server merges; client renders directly. `cat` is the effective
 * category resolved from `TxMeta.catOverride` (falls back to "other").
 */
export interface TxRow extends Transaction {
  cat: string;
  notes?: string;
  /** `cat` is a neutral category (ADR-0019): listed, but in no total. */
  neutral?: boolean;
  hidden?: boolean;
  hiddenReason?: "deduplicated" | "manual";
  seriesId?: string;
  logicalMonth?: MonthKey;
}

export interface Category {
  id: string;
  label: string;
  icon: string;
  /** Monthly budget in integer cents (ADR-0016). */
  budgetCents: number;
  color: string;
  /**
   * „Zählt nicht als Einnahme oder Ausgabe“ (ADR-0019): rows in this category
   * stay in the lists but count in no total, and the category has no budget.
   * For money the owner moves between their own accounts, and loans.
   */
  neutral?: boolean;
}

export interface BalInfo {
  /** Signed integer cents (ADR-0016). */
  valCents: number;
  dt: string;
}

export interface ParseMeta {
  iban: string;
  bank: string;
  openBal: BalInfo | null;
  closeBal: BalInfo | null;
  fileCount?: number;
  /**
   * Entries dropped because they carried no usable booking or value date
   * (ORGME-CAMT-NODATE). Such a row has no month to belong to: every grouping
   * in the app derives one from `date`, so an empty one lands under `""` and
   * the row becomes invisible rather than wrong-but-findable.
   *
   * Reported so the drop is **stated rather than silent** — the import preview
   * shows it, since the bank did send those entries. Absent or `0` means none
   * were dropped. When several files are imported at once the client sums this
   * across them.
   */
  skippedNoDateCount?: number;
  /**
   * Entries dropped because the bank had not booked them yet (`<Sts>PDNG`,
   * ORGME-CAMT-PENDING). The booked entry comes with a later statement, often
   * under another reference, so importing the pending one counted the payment
   * twice. Absent or `0` means none were dropped; summed across files like
   * `skippedNoDateCount`.
   */
  skippedPendingCount?: number;
  /**
   * Stored rows that this export lists as „storniert“ (ADR-0021 decision 7):
   * each was imported earlier as booked, and the bank cancelled it since. The
   * preview lists them ticked; the commit deletes the ticked ones. Absent
   * when none is stored.
   */
  cancelledStored?: CancelledStoredTx[];
}

/** A stored row that a later export lists as cancelled (ADR-0021). */
export interface CancelledStoredTx {
  month: MonthKey;
  txId: string;
  date: string;
  amountCents: number;
  desc: string;
}

export type { CatRule } from "./categorize.ts";

export type RecurringFreq = "weekly" | "monthly" | "quarterly" | "yearly";

// ── Recurring rules (Phase 2 — ADR-0014) ─────────────────────────────────────

export type RecurringSchedule =
  | { kind: "weekly"; weekday: number }
  | { kind: "monthly"; dayOfMonth: number }
  | { kind: "quarterly"; monthOffset: 0 | 1 | 2; dayOfMonth: number }
  | { kind: "yearly"; month: number; dayOfMonth: number };

export type LogicalMonthPolicy = "calendar" | "scheduledMonth" | "nearestMonth";

export interface RecurringRule {
  id: string;
  label: string;
  direction: "income" | "expense";
  defaultCat: string;

  match: {
    counterpartyIban?: string;
    counterpartyName?: string;
    descKey?: string;
    /** Signed integer cents (ADR-0016). */
    expectedAmountCents: number;
    /** Percent, not money. */
    amountTolerancePct: number;
    dateTolerance: number;
    /**
     * `expectedAmountCents` is the sum of all bookings in one period, paid in
     * parts (rent paid in two transfers). Each booking up
     * to that sum plus `amountTolerancePct` matches. Absent means `false`: one
     * booking of `expectedAmountCents` per period.
     */
    amountIsPeriodSum?: boolean;
  };

  schedule: RecurringSchedule;
  active: boolean;
  startMonth: MonthKey;
  endMonth?: MonthKey;

  logicalMonthPolicy: LogicalMonthPolicy;
  deduplicateStats: boolean;
  projectFuture: boolean;
}

export interface ExpectedOccurrence {
  ruleId: string;
  label: string;
  cat: string;
  /** Signed integer cents (ADR-0016). */
  amountCents: number;
  expectedDate: DateString;
  logicalMonth: MonthKey;
}

export interface RecurringItem {
  key: string;
  desc: string;
  count: number;
  /** Mean booking, signed integer cents (ADR-0016). */
  avgCents: number;
  freq: RecurringFreq;
  /**
   * Amount per period of `freq`: the series total divided by the periods from
   * the first to the last booking. Differs from `avgCents` when a period holds
   * more than one booking (rent paid in two parts). Signed integer cents
   * (ADR-0016).
   */
  periodCents: number;
  /** Annualised total, `periodCents` × periods per year, signed integer cents (ADR-0016). */
  yearlyCents: number;
  next: DateString;
  overdue: boolean;
  confidence: "high" | "low";
  transactions: TxRow[];
  reminder?: DateString;
}

// ── Stats API response types ────────────────────────────────────────────────

export interface TransactionGroup {
  date: DateString;
  dayLabel: string;
  /** Signed integer cents (ADR-0016). */
  daySumCents: number;
  transactions: TxRow[];
}

/** All `*Cents` fields are signed integer cents (ADR-0016). */
export interface DashboardStats {
  months: MonthKey[];
  incomeCents: number;
  expenseCents: number;
  balanceCents: number;
  /** Percent, not money. */
  saveRate: number;
  byCat: { catId: string; spentCents: number }[];
  /**
   * The months **ending at the requested month**, in calendar order — at most
   * six, and fewer near the start of the ledger (the window is not padded).
   *
   * It counts months that have transactions, not calendar months: a month with
   * none is absent from `months` and from this window, the same meaning
   * `months` carries elsewhere in this payload.
   *
   * Anchored to the requested month rather than to the newest one, so the
   * totals above and this trend always describe the same period
   * (`ORGME-DASH-TREND`).
   */
  trend: {
    month: MonthKey;
    label: string;
    incomeCents: number;
    expenseCents: number;
  }[];
  budgetStatus: {
    catId: string;
    spentCents: number;
    budgetCents: number;
    /** Percent, not money. */
    pct: number;
    over: boolean;
  }[];
  /**
   * Sum of every configured category budget (`fdv2_cats`), integer cents.
   *
   * Server-authoritative so the category editor renders the total instead of
   * reducing the category list in JSX (ADR-0001). Whenever `budgetStatus` is
   * populated this is exactly `budgetStatus.reduce((s, b) => s + b.budgetCents,
   * 0)` — both come from the same `fdv2_cats` read, and both cover every
   * category that is not neutral (ADR-0019).
   *
   * It is **month-independent**: it describes the configured budgets, not the
   * requested month, so it is reported with its real value even when no
   * transaction month exists yet and `budgetStatus` is therefore empty.
   */
  totalBudgetCents: number;
  /**
   * Rows of neutral categories this month (ADR-0019), the „Umbuchungen“ line:
   * money in (≥ 0) and out (≤ 0), signed integer cents. They are in none of
   * the totals above.
   */
  neutralInCents: number;
  neutralOutCents: number;
  expected: ExpectedOccurrence[];
  expectedIncomeCents: number;
  expectedExpenseCents: number;
  deduplicatedCount: number;
}

export interface TransactionsStats {
  months: MonthKey[];
  month: MonthKey;
  totalCount: number;
  /**
   * Signed integer cents (ADR-0016) of the listed rows, neutral rows left out
   * (ADR-0019); so are the groups' `daySumCents`.
   */
  totalSumCents: number;
  /** Listed rows of neutral categories: in (≥ 0) and out (≤ 0), cents. */
  neutralInCents: number;
  neutralOutCents: number;
  groups: TransactionGroup[];
  expected: ExpectedOccurrence[];
  deduplicatedCount: number;
}

export interface RecurringStats {
  items: RecurringItem[];
  unconfirmed: RecurringItem[];
  /**
   * Recurring credits (salary and the like), both confidences, largest first.
   * Not part of `totalYearlyCents` / `totalMonthlyCents`, which are the cost
   * of the recurring expenses (ORGME-SALARY-RULES).
   */
  income: RecurringItem[];
  /** Signed integer cents (ADR-0016). */
  totalYearlyCents: number;
  /** Signed integer cents (ADR-0016). */
  totalMonthlyCents: number;
}

/** All `*Cents` fields are signed integer cents (ADR-0016). */
export interface JahresMonthRow {
  month: MonthKey;
  label: string;
  incomeCents: number;
  expenseCents: number;
  saldoCents: number;
  txCount: number;
  kumuliertCents: number;
}

export interface JahresansichtStats {
  years: number[];
  year: number;
  /**
   * All twelve calendar months of `year`, in calendar order, **including
   * months without transactions**. The chart consumes this: its x-axis domain
   * and its cumulative series both need the unbroken run, and `kumuliertCents`
   * is only meaningful as a running total over every month.
   */
  monthly: JahresMonthRow[];
  /**
   * The months that actually hold transactions (`txCount > 0`), in the same
   * order and with the same row objects as {@link monthly}. The month table
   * renders this list verbatim and shows its empty state when it is empty.
   *
   * Deciding which months count is an aggregation decision and belongs to the
   * server (ADR-0001). It is a **second list** rather than a narrowing of
   * `monthly` because the two consumers genuinely want different sets — the
   * chart needs all twelve months, the table needs only the populated ones.
   */
  monthlyNonEmpty: JahresMonthRow[];
  catYear: {
    catId: string;
    spentCents: number;
    budgetCents: number;
    /** Percent, not money. */
    pct: number;
    over: boolean;
  }[];
}

/** All `*Cents` fields are signed integer cents (ADR-0016). */
export interface KategorieStats {
  months: MonthKey[];
  month: MonthKey;
  totalAmountCents: number;
  totalCount: number;
  allTimeAmountCents: number;
  allTimeCount: number;
  monthsWithTx: number;
  avgPerMonthCents: number;
  groups: TransactionGroup[];
}
