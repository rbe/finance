import type {
  Transaction,
  TxMeta,
  TxRow,
  RecurringItem,
  RecurringFreq,
  RecurringRule,
  RecurringSchedule,
  ExpectedOccurrence,
  MonthKey,
  DateString,
} from "../kernel/types.ts";
import {
  addDaysToKey,
  addMonthsToKey,
  addYearsToKey,
  daysBetweenKeys,
  diffDaysBetweenKeys,
  localDateKey,
} from "../kernel/dateKey.ts";
import { roundCents } from "../kernel/money.ts";

/**
 * Description → stable grouping key for a recurring series.
 *
 * Two normalisations are load-bearing, not cosmetic:
 *
 * - **Unicode NFC first.** `"Müller"` composed (NFC) keeps its `ü`, but the
 *   decomposed form (`u` + U+0308) would lose the combining mark to the
 *   strip below and collapse to `"muller"` — a different key for the same
 *   payee, depending only on how the bank encoded the export.
 * - **Whitespace collapsed after the strip.** Removing digits and punctuation
 *   leaves the spaces that surrounded them behind, so an invoice number in
 *   some months (`"ALDI 1234 SUED FILIALE"` → `"aldi  sued filiale"`) produced
 *   a different key from the months without one (`"aldi sued filiale"`). Since
 *   `detectRecurring` only keeps groups with ≥ 2 members, such a series split
 *   in two and disappeared from the Abos view — and `scoreRuleMatch` compares
 *   this key against `rule.match.descKey`, so a declared rule stopped matching.
 */
export function normalizeKey(desc: string): string {
  return desc
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^a-zäöüß\s]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 22);
}

// ── Recurring-rule matching (Phase 2 — ADR-0014) ─────────────────────────────

const SCORE_IBAN = 100;
const SCORE_NAME = 40;
const SCORE_DESCKEY = 20;
const SCORE_AMOUNT = 30;
const SCORE_DATE = 20;
const MATCH_THRESHOLD = 60;

/**
 * Whole calendar days between two date keys. Pure key arithmetic — the old
 * local-midnight `Date` round-trip returned fractional days across a DST
 * transition (e.g. 30.958), which could push a match just over
 * `match.dateTolerance`.
 */
const daysBetween = daysBetweenKeys;

function counterpartyOf(tx: Transaction, dir: "income" | "expense") {
  if (dir === "expense")
    return {
      iban: tx._cdtrIban ?? "",
      name: (tx._ultCdtr || tx._cdtrNm || "").toLowerCase(),
    };
  return {
    iban: tx._dbtrIban ?? "",
    name: (tx._dbtrNm || tx._cdtrNm || "").toLowerCase(),
  };
}

function scheduledDayInMonth(schedule: RecurringSchedule, month: MonthKey): DateString | null {
  const [yStr, mStr] = month.split("-");
  const y = +yStr;
  const m = +mStr;
  let day: number;
  if (schedule.kind === "monthly") day = schedule.dayOfMonth;
  else if (schedule.kind === "yearly") {
    if (schedule.month !== m) return null;
    day = schedule.dayOfMonth;
  } else if (schedule.kind === "quarterly") {
    if ((m - 1) % 3 !== schedule.monthOffset) return null;
    day = schedule.dayOfMonth;
  } else {
    // weekly — pick the first occurrence of `weekday` in the month
    const first = new Date(Date.UTC(y, m - 1, 1));
    const offset = (schedule.weekday - first.getUTCDay() + 7) % 7;
    day = 1 + offset;
  }
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const clamped = Math.min(Math.max(1, day), last);
  return `${yStr}-${mStr}-${String(clamped).padStart(2, "0")}`;
}

export function scoreRuleMatch(tx: Transaction, rule: RecurringRule): number {
  // Direction guard.
  if (rule.direction === "expense" && tx.amountCents >= 0) return 0;
  if (rule.direction === "income" && tx.amountCents <= 0) return 0;

  // Amount tolerance, in integer cents. Compared cross-multiplied
  // (`delta * 100 > want * pct`) instead of dividing by 100, so the tolerance
  // band never depends on a float division (ADR-0016 no-float invariant).
  // A rule for a sum paid in parts (ORGME-RENT-PARTS) accepts each part up to
  // the sum plus the tolerance, and gives it the full amount and date bonus.
  const want = Math.abs(rule.match.expectedAmountCents);
  const got = Math.abs(tx.amountCents);
  const isPart = rule.match.amountIsPeriodSum === true;
  if (want > 0) {
    if (isPart) {
      if (got * 100 > want * (100 + rule.match.amountTolerancePct)) return 0;
    } else if (Math.abs(got - want) * 100 > want * rule.match.amountTolerancePct) return 0;
  }

  let score = 0;
  const cp = counterpartyOf(tx, rule.direction);

  if (rule.match.counterpartyIban && cp.iban) {
    if (cp.iban === rule.match.counterpartyIban) score += SCORE_IBAN;
    else return 0; // explicit IBAN mismatch is fatal
  }
  if (rule.match.counterpartyName && cp.name) {
    if (cp.name.includes(rule.match.counterpartyName.toLowerCase())) score += SCORE_NAME;
  }
  if (rule.match.descKey) {
    if (normalizeKey(tx.desc) === rule.match.descKey) score += SCORE_DESCKEY;
  }

  // Amount-fit and date-proximity bonuses. `fit` is a dimensionless score, not
  // money — float arithmetic is fine here.
  if (want > 0) {
    const fit = isPart ? 1 : 1 - Math.abs(got - want) / Math.max(want, 1);
    score += SCORE_AMOUNT * Math.max(0, fit);
  }
  const sched = scheduledDayInMonth(rule.schedule, tx.date.slice(0, 7));
  if (sched) {
    const d = daysBetween(tx.date, sched);
    if (d <= rule.match.dateTolerance) {
      score += isPart ? SCORE_DATE : SCORE_DATE * (1 - d / Math.max(rule.match.dateTolerance, 1));
    }
  }
  return score;
}

export function matchTx(
  tx: Transaction,
  rules: RecurringRule[],
): { ruleId: string; score: number } | null {
  let best: { ruleId: string; score: number } | null = null;
  for (const rule of rules) {
    if (!rule.active) continue;
    if (rule.startMonth && tx.date.slice(0, 7) < rule.startMonth) continue;
    if (rule.endMonth && tx.date.slice(0, 7) > rule.endMonth) continue;
    const s = scoreRuleMatch(tx, rule);
    if (s >= MATCH_THRESHOLD && (!best || s > best.score)) best = { ruleId: rule.id, score: s };
  }
  return best;
}

export function chooseLogicalMonth(tx: Transaction, rule: RecurringRule): MonthKey | undefined {
  if (rule.logicalMonthPolicy === "calendar") return undefined;
  const calMonth = tx.date.slice(0, 7);
  if (rule.logicalMonthPolicy === "scheduledMonth") {
    const sched = scheduledDayInMonth(rule.schedule, calMonth);
    // Accept the calendar month only when the tx actually lands near *this*
    // month's scheduled day. `scheduledDayInMonth` returns a date for every
    // month of a `monthly` rule (it clamps `dayOfMonth` into the month), so an
    // unconditional `if (sched) return calMonth` made this policy identical to
    // `calendar` for monthly series and ADR-0014's headline case — a Dec 30
    // salary landing Jan 2 — silently stayed in January. `dateTolerance` is
    // the same window `scoreRuleMatch` uses to decide the row belongs to the
    // series at all, so it is the right yardstick here too.
    if (sched && daysBetween(tx.date, sched) <= rule.match.dateTolerance) return calMonth;
    // Either the schedule doesn't fire in this calendar month, or it fires too
    // far from `tx.date` to be this month's occurrence → fall through to the
    // nearest-month search below, which picks the month whose scheduled day is
    // closest (December, for the Dec 30 → Jan 2 salary).
  }
  // nearestMonth (or scheduledMonth fallback)
  const candidates: MonthKey[] = [calMonth];
  const [y, m] = calMonth.split("-").map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 1));
  const next = new Date(Date.UTC(y, m, 1));
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}` as MonthKey;
  candidates.push(fmt(prev), fmt(next));
  let best: { month: MonthKey; dist: number } | null = null;
  for (const cand of candidates) {
    const sched = scheduledDayInMonth(rule.schedule, cand);
    if (!sched) continue;
    const dist = daysBetween(tx.date, sched);
    if (!best || dist < best.dist) best = { month: cand, dist };
  }
  return best?.month;
}

interface DedupResult {
  effective: TxRow[];
  hidden: TxRow[];
  metaUpdates: Array<Pick<TxMeta, "txId" | "hiddenFromStats" | "hiddenReason">>;
}

/**
 * For each (ruleId, logicalMonth) group, keep the row closest to the schedule
 * day; mark the rest hidden. Returns the effective rows for stats and the meta
 * changes to persist back via `writeMetaMonth`.
 */
export function dedupWithinLogicalMonth(rows: TxRow[], rules: RecurringRule[]): DedupResult {
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const groups = new Map<string, TxRow[]>();
  const ungrouped: TxRow[] = [];
  for (const r of rows) {
    if (!r.seriesId) {
      ungrouped.push(r);
      continue;
    }
    const rule = ruleById.get(r.seriesId);
    if (!rule || !rule.deduplicateStats) {
      ungrouped.push(r);
      continue;
    }
    const lm = r.logicalMonth ?? r.date.slice(0, 7);
    const key = `${r.seriesId}::${lm}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
  }
  const effective: TxRow[] = [...ungrouped];
  const hidden: TxRow[] = [];
  const metaUpdates: DedupResult["metaUpdates"] = [];
  for (const [key, group] of groups) {
    const ruleId = key.split("::", 1)[0];
    const rule = ruleById.get(ruleId)!;
    if (group.length <= 1) {
      effective.push(...group);
      // make sure single rows don't carry a stale hidden flag
      for (const r of group) {
        if (r.hidden) {
          metaUpdates.push({
            txId: r.txId,
            hiddenFromStats: false,
            hiddenReason: undefined,
          });
        }
      }
      continue;
    }
    const month = group[0].logicalMonth ?? group[0].date.slice(0, 7);
    const sched = scheduledDayInMonth(rule.schedule, month);
    const sorted = [...group].sort((a, b) => {
      if (!sched) return b.date.localeCompare(a.date);
      const da = daysBetween(a.date, sched);
      const db = daysBetween(b.date, sched);
      if (da !== db) return da - db;
      return b.date.localeCompare(a.date); // tiebreak: latest date wins
    });
    const winner = sorted[0];
    effective.push(winner);
    if (winner.hidden) {
      metaUpdates.push({
        txId: winner.txId,
        hiddenFromStats: false,
        hiddenReason: undefined,
      });
    }
    for (const loser of sorted.slice(1)) {
      hidden.push(loser);
      if (!loser.hidden || loser.hiddenReason !== "deduplicated") {
        metaUpdates.push({
          txId: loser.txId,
          hiddenFromStats: true,
          hiddenReason: "deduplicated",
        });
      }
    }
  }
  return { effective, hidden, metaUpdates };
}

export function buildExpected(
  month: MonthKey,
  rule: RecurringRule,
  arrived: TxRow[],
  today: DateString,
): ExpectedOccurrence | null {
  if (!rule.active || !rule.projectFuture) return null;
  if (month < rule.startMonth) return null;
  if (rule.endMonth && month > rule.endMonth) return null;
  const expectedDate = scheduledDayInMonth(rule.schedule, month);
  if (!expectedDate) return null;
  // Suppress projection once a real match has arrived in this logical month.
  // A sum paid in parts (ORGME-RENT-PARTS) projects the part still missing.
  let arrivedCents = 0;
  for (const r of arrived) {
    if (r.seriesId === rule.id) {
      const lm = r.logicalMonth ?? r.date.slice(0, 7);
      if (lm !== month) continue;
      if (!rule.match.amountIsPeriodSum) return null;
      arrivedCents += r.amountCents;
    }
  }
  const missingCents = rule.match.expectedAmountCents - arrivedCents;
  if (
    rule.match.amountIsPeriodSum &&
    arrivedCents !== 0 &&
    Math.sign(missingCents) !== Math.sign(rule.match.expectedAmountCents)
  )
    return null;
  // Don't project past months whose scheduled day already passed without an arrival.
  if (month < today.slice(0, 7) && expectedDate < today) {
    // overdue but unmatched — still useful to surface for awareness
  }
  return {
    ruleId: rule.id,
    label: rule.label,
    cat: rule.defaultCat,
    amountCents: missingCents,
    expectedDate,
    logicalMonth: month,
  };
}

function median(arr: number[]): number {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** How many periods of each frequency make one year. */
const PERIODS_PER_YEAR: Record<RecurringFreq, number> = {
  weekly: 52,
  monthly: 12,
  quarterly: 4,
  yearly: 1,
};

/** Frequencies from the shortest period to the longest. */
const FREQS_SHORTEST_FIRST: RecurringFreq[] = ["weekly", "monthly", "quarterly", "yearly"];

/**
 * Share of the periods from the first to the last booking that must hold at
 * least one booking. 0.7 lets a monthly series miss 3 of 12 months and still
 * count as monthly.
 */
const MIN_PERIOD_COVERAGE = 0.7;

/** A Monday, so that a week period runs Monday to Sunday. */
const WEEK_EPOCH: DateString = "1970-01-05";

/** Sequence number of the calendar period of `freq` that holds `date`. */
function periodIndex(date: DateString, freq: RecurringFreq): number {
  const y = +date.slice(0, 4);
  const m = +date.slice(5, 7);
  if (freq === "weekly") return Math.floor(diffDaysBetweenKeys(WEEK_EPOCH, date) / 7);
  if (freq === "monthly") return y * 12 + (m - 1);
  if (freq === "quarterly") return y * 4 + Math.floor((m - 1) / 3);
  return y;
}

/** The old gap rule, kept for a series too short to fill two periods. */
function freqFromMedianGap(sorted: TxRow[]): RecurringFreq {
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    gaps.push(daysBetween(sorted[i - 1].date, sorted[i].date));
  }
  const medianGap = gaps.length ? median(gaps) : 30;
  return medianGap < 10
    ? "weekly"
    : medianGap < 50
      ? "monthly"
      : medianGap < 120
        ? "quarterly"
        : "yearly";
}

/**
 * Frequency and amount per period of one series (ORGME-ABO-INTERVAL).
 *
 * The frequency is the shortest calendar period (week, month, quarter, year)
 * for which the series spans at least 2 periods and at least
 * `MIN_PERIOD_COVERAGE` of them hold a booking. The amount per period is the
 * series total divided by the periods from the first to the last booking.
 *
 * The median gap between bookings, used before, failed for a payee with two
 * bookings a month (rent paid in two parts: gaps of 2, 27, 2, 26, 2 days).
 * Its median of 2 days made the rent "weekly", and the yearly cost became
 * 52 half-rents instead of 12 rents.
 *
 * If no period qualifies (all bookings fall into one period), the median-gap
 * rule decides, and the amount per period is the mean booking.
 */
function classifySeries(
  sorted: TxRow[],
  avgCents: number,
): { freq: RecurringFreq; periodCents: number } {
  const totalCents = sorted.reduce((s, t) => s + t.amountCents, 0);
  for (const freq of FREQS_SHORTEST_FIRST) {
    const indexes = sorted.map((t) => periodIndex(t.date, freq));
    const span = indexes.at(-1)! - indexes[0] + 1;
    if (span < 2) continue;
    const covered = new Set(indexes).size;
    if (covered < span * MIN_PERIOD_COVERAGE) continue;
    return { freq, periodCents: roundCents(totalCents / span) };
  }
  return { freq: freqFromMedianGap(sorted), periodCents: avgCents };
}

/**
 * Whether some period of the series holds more than one booking, as rent paid
 * in two parts does. A rule built from such a series must not keep only one
 * booking per month (`deduplicateStats`), or half the rent leaves the stats.
 */
export function hasSeveralBookingsPerPeriod(
  item: Pick<RecurringItem, "freq" | "transactions">,
): boolean {
  const indexes = item.transactions.map((t) => periodIndex(t.date, item.freq));
  return new Set(indexes).size < indexes.length;
}

/**
 * The most days between the first and the last booking inside one period of
 * the series (ORGME-RENT-PARTS). 0 when no period holds several bookings.
 * Rent paid on the 1st and the 15th gives 14.
 */
export function daySpreadWithinPeriod(item: Pick<RecurringItem, "freq" | "transactions">): number {
  const byPeriod = new Map<number, DateString[]>();
  for (const t of item.transactions) {
    const i = periodIndex(t.date, item.freq);
    (byPeriod.get(i) ?? byPeriod.set(i, []).get(i)!).push(t.date);
  }
  let spread = 0;
  for (const dates of byPeriod.values()) {
    const sorted = [...dates].sort();
    spread = Math.max(spread, daysBetween(sorted[0], sorted.at(-1)!));
  }
  return spread;
}

/**
 * @param today Local calendar date key used for the `overdue` flag. Injected so
 *   callers (and tests) control "today" instead of reading the process clock;
 *   defaults to the local date, never the UTC one.
 * @param direction `"expense"` (the default: Abos and other recurring costs)
 *   or `"income"` (salary and other recurring credits, ORGME-SALARY-RULES).
 *   One call sees one sign only, so a refund never joins its payee's charges.
 */
export function detectRecurring(
  transactions: TxRow[],
  ignoredKeys: string[] = [],
  today: DateString = localDateKey(),
  direction: RecurringRule["direction"] = "expense",
): RecurringItem[] {
  const byKey: Record<string, TxRow[]> = {};
  transactions
    .filter((t) => (direction === "income" ? t.amountCents > 0 : t.amountCents < 0))
    .forEach((t) => {
      const k = normalizeKey(t.desc);
      if (ignoredKeys.includes(k)) return;
      (byKey[k] = byKey[k] || []).push(t);
    });

  return (
    Object.entries(byKey)
      .filter(([, ts]) => ts.length >= 2)
      .map(([key, ts]) => {
        const sorted = [...ts].sort((a, b) => a.date.localeCompare(b.date));
        // Integer cents in, integer cents out: sum exactly, then round the mean
        // to the nearest cent (ADR-0016 — no fractional money escapes a reducer).
        const sumCents = sorted.reduce((s, t) => s + t.amountCents, 0);
        const avgCents = roundCents(sumCents / sorted.length);
        const last = sorted.at(-1)!;

        const { freq, periodCents } = classifySeries(sorted, avgCents);
        // Integer × integer stays integer.
        const yearlyCents = periodCents * PERIODS_PER_YEAR[freq];

        // Pure calendar-key arithmetic: `last.date` is a calendar date, so the
        // projection stays one too. The previous code built a *local* midnight
        // `Date` and read it back as a *UTC* calendar date, which shifted `next`
        // one day back in UTC+ zones (and `overdue` compared across the two).
        const next: DateString =
          freq === "monthly"
            ? addMonthsToKey(last.date, 1)
            : freq === "weekly"
              ? addDaysToKey(last.date, 7)
              : freq === "quarterly"
                ? addMonthsToKey(last.date, 3)
                : addYearsToKey(last.date, 1);

        return {
          key,
          desc: last.desc,
          count: sorted.length,
          avgCents,
          freq,
          periodCents,
          yearlyCents,
          next,
          overdue: next < today,
          confidence: sorted.length >= 3 ? "high" : "low",
          transactions: [...sorted].reverse(), // most recent first
        } satisfies Omit<RecurringItem, "reminder">;
      })
      // Largest amount first: ascending for (negative) expenses as before,
      // descending for income.
      .sort((a, b) =>
        direction === "income" ? b.yearlyCents - a.yearlyCents : a.yearlyCents - b.yearlyCents,
      )
  );
}
