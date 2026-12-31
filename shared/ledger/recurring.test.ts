// id: ADR-0008
// id: ADR-0014
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  buildExpected,
  chooseLogicalMonth,
  daySpreadWithinPeriod,
  detectRecurring,
  hasSeveralBookingsPerPeriod,
  matchTx,
  normalizeKey,
  scoreRuleMatch,
} from "./recurring.ts";
import { roundCents } from "../kernel/money.ts";
import type { RecurringRule, Transaction, TxRow } from "../kernel/types.ts";

const RECURRING_MODULE = fileURLToPath(new URL("./recurring.ts", import.meta.url));

/** `amountCents` is integer cents (ADR-0016): −49,99 € → −4999. */
const tx = (date: string, amountCents = -4999): TxRow =>
  ({
    txId: `tx-${date}`,
    date,
    amountCents,
    desc: "netflix abo",
    cat: "other",
  }) as TxRow;

function runInTz(tz: string, body: string): string {
  return execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import * as rec from ${JSON.stringify(RECURRING_MODULE)};\n${body}`,
    ],
    { env: { ...process.env, TZ: tz }, encoding: "utf8" },
  ).trim();
}

describe("detectRecurring — next / overdue", () => {
  it("projects the next monthly occurrence as a calendar date", () => {
    const [item] = detectRecurring([tx("2026-01-28"), tx("2026-02-28")], [], "2026-03-15");
    expect(item.freq).toBe("monthly");
    expect(item.next).toBe("2026-03-28");
    expect(item.overdue).toBe(false);
  });

  it("flags overdue once today has passed the projected date", () => {
    const [item] = detectRecurring([tx("2026-01-28"), tx("2026-02-28")], [], "2026-03-29");
    expect(item.next).toBe("2026-03-28");
    expect(item.overdue).toBe(true);
  });

  it("treats the projected day itself as not yet overdue", () => {
    const [item] = detectRecurring([tx("2026-01-28"), tx("2026-02-28")], [], "2026-03-28");
    expect(item.overdue).toBe(false);
  });

  it("projects weekly, quarterly and yearly series on calendar keys", () => {
    const weekly = detectRecurring(
      [tx("2026-03-04"), tx("2026-03-11"), tx("2026-03-18")],
      [],
      "2026-03-20",
    )[0];
    expect(weekly.freq).toBe("weekly");
    expect(weekly.next).toBe("2026-03-25");

    const quarterly = detectRecurring([tx("2025-10-15"), tx("2026-01-15")], [], "2026-02-01")[0];
    expect(quarterly.freq).toBe("quarterly");
    expect(quarterly.next).toBe("2026-04-15");

    const yearly = detectRecurring([tx("2024-06-01"), tx("2025-06-01")], [], "2026-01-01")[0];
    expect(yearly.freq).toBe("yearly");
    expect(yearly.next).toBe("2026-06-01");
  });
});

describe("detectRecurring — timezone independence (ORGME-DATE-UTC)", () => {
  // The month boundary is where the old local-midnight → toISOString()
  // round-trip broke: the projected day fell back to the previous month.
  const body = `
    const tx = (date) => ({ txId: "tx-" + date, date, amountCents: -4999, desc: "netflix abo", cat: "other" });
    const rows = [tx("2026-01-01"), tx("2026-02-01")];
    const item = rec.detectRecurring(rows, [], "2026-03-01")[0];

    // Re-create the pre-fix derivation to prove the two disagree.
    const nextD = new Date("2026-02-01" + "T00:00:00");
    nextD.setMonth(nextD.getMonth() + 1);

    console.log(JSON.stringify({
      next: item.next,
      overdue: item.overdue,
      legacyNext: nextD.toISOString().slice(0, 10),
    }));
  `;

  it("returns the same calendar next-date in UTC+14 as everywhere else", () => {
    const out = JSON.parse(runInTz("Pacific/Kiritimati", body));
    expect(out.next).toBe("2026-03-01");
    expect(out.overdue).toBe(false);
    // Regression witness: the old code reported the previous month here.
    expect(out.legacyNext).toBe("2026-02-28");
    expect(out.legacyNext).not.toBe(out.next);
  });

  it("returns the same calendar next-date in UTC-11", () => {
    const out = JSON.parse(runInTz("Pacific/Midway", body));
    expect(out.next).toBe("2026-03-01");
    expect(out.overdue).toBe(false);
    expect(out.legacyNext).toBe("2026-03-01"); // UTC- happened to agree
  });

  it("agrees across Europe/Berlin and UTC", () => {
    const berlin = JSON.parse(runInTz("Europe/Berlin", body));
    const utc = JSON.parse(runInTz("UTC", body));
    expect(berlin.next).toBe(utc.next);
    expect(berlin.next).toBe("2026-03-01");
    expect(berlin.legacyNext).toBe("2026-02-28"); // off by one in CET
  });

  it("derives the default `today` from the LOCAL clock, not the UTC day", () => {
    // Build a weekly series whose projected date is the child's own local
    // today, so `overdue` must be false no matter what the UTC day is.
    const overdueBody = `
      const dk = await import(${JSON.stringify(
        fileURLToPath(new URL("../kernel/dateKey.ts", import.meta.url)),
      )});
      const localToday = dk.localDateKey();
      const utcToday = new Date().toISOString().slice(0, 10);
      const tx = (date) => ({ txId: "tx-" + date, date, amountCents: -2000, desc: "strom abo", cat: "other" });
      const rows = [
        tx(dk.addDaysToKey(localToday, -14)),
        tx(dk.addDaysToKey(localToday, -7)),
      ];
      const item = rec.detectRecurring(rows, [])[0]; // "today" from the clock
      console.log(JSON.stringify({
        next: item.next,
        overdue: item.overdue,
        localToday,
        utcToday,
        // What the pre-fix UTC "today" would have decided.
        legacyOverdue: item.next < utcToday,
      }));
    `;
    for (const tz of ["Pacific/Kiritimati", "Pacific/Midway", "Europe/Berlin"]) {
      const out = JSON.parse(runInTz(tz, overdueBody));
      expect(out.next).toBe(out.localToday);
      expect(out.overdue).toBe(false);
      if (out.localToday !== out.utcToday) {
        // The legacy UTC-"today" rule flags a payment due on the local today
        // as overdue exactly when the local calendar is BEHIND UTC
        // (next = localToday < utcToday). When local is ahead, both rules
        // agree it is not overdue — this run witnessed the disagreement side.
        expect(out.legacyOverdue).toBe(out.localToday < out.utcToday);
      }
    }
  });
});

describe("detectRecurring — integer-cents arithmetic (ADR-0016)", () => {
  it("keeps avg and yearly as whole cents where euro floats would drift", () => {
    // −12,10 / −12,20 / −12,30 €. In floats the sum is −36.599999999999994,
    // the mean −12.199999999999998 and the annualised total
    // −146.39999999999998. In cents every step is exact.
    const cents = [-1210, -1220, -1230];
    const rows = [tx("2026-01-10"), tx("2026-02-10"), tx("2026-03-10")].map((t, i) => ({
      ...t,
      amountCents: cents[i],
    }));
    const [item] = detectRecurring(rows, [], "2026-03-15");

    expect(item.avgCents).toBe(-1220);
    expect(item.yearlyCents).toBe(-14_640);
    expect(Number.isInteger(item.avgCents)).toBe(true);
    expect(Number.isInteger(item.yearlyCents)).toBe(true);

    // The float route this replaced, stated explicitly:
    const floatSum = [-12.1, -12.2, -12.3].reduce((a, b) => a + b, 0);
    expect(floatSum).not.toBe(-36.6);
    expect((floatSum / 3) * 12).not.toBe(-146.4);
    // …whereas the integer reducer is exact.
    expect(rows.reduce((a, t) => a + t.amountCents, 0)).toBe(-3660);
  });

  it("sums an uneven series exactly and rounds the mean to a whole cent", () => {
    const amounts = [-1000, -1001, -1002]; // sum −3003, mean −1001
    const rows = [tx("2026-01-10"), tx("2026-02-10"), tx("2026-03-10")].map((t, i) => ({
      ...t,
      amountCents: amounts[i],
    }));
    const [item] = detectRecurring(rows, [], "2026-03-15");

    expect(item.count).toBe(3);
    expect(item.avgCents).toBe(-1001);
    expect(Number.isInteger(item.avgCents)).toBe(true);
  });

  it("rounds a non-divisible mean half AWAY from zero, symmetrically", () => {
    // `Math.round(-1000.5)` is −1000 but `Math.round(1000.5)` is 1001, so a
    // plain round would give an expense series a smaller magnitude than its
    // mirrored income series. `roundCents` fixes that (ADR-0016).
    const amounts = [-1000, -1001]; // mean −1000.5 → −1001
    const rows = [tx("2026-01-10"), tx("2026-02-10")].map((t, i) => ({
      ...t,
      amountCents: amounts[i],
    }));
    const [item] = detectRecurring(rows, [], "2026-02-15");

    expect(Number.isInteger(item.avgCents)).toBe(true);
    expect(item.avgCents).toBe(-1001);
    expect(Number.isInteger(item.yearlyCents)).toBe(true);

    // Mirror income series rounds to the same magnitude.
    const mirror = [tx("2026-01-10"), tx("2026-02-10")].map((t, i) => ({
      ...t,
      amountCents: -amounts[i],
      desc: "gehalt bonus",
    }));
    const sum = mirror.reduce((s, t) => s + t.amountCents, 0);
    expect(roundCents(sum / mirror.length)).toBe(1001);
  });
});

// ── normalizeKey: series grouping must survive an invoice number ─────────────

describe("normalizeKey — whitespace and Unicode folding", () => {
  /** The pre-fix implementation, restated so the two can be compared. */
  const legacyKey = (d: string) =>
    d
      .toLowerCase()
      .replace(/[^a-zäöüß\s]/g, "")
      .trim()
      .slice(0, 22);

  it("collapses the gap left behind by a stripped invoice number", () => {
    // Stripping the digits out of "ALDI 1234 SUED FILIALE" leaves the two
    // spaces that surrounded them, so the same payee produced two different
    // keys depending on whether that month's booking carried a number.
    expect(legacyKey("ALDI 1234 SUED FILIALE")).toBe("aldi  sued filiale");
    expect(legacyKey("ALDI 1234 SUED FILIALE")).not.toBe(legacyKey("ALDI SUED FILIALE"));

    expect(normalizeKey("ALDI 1234 SUED FILIALE")).toBe("aldi sued filiale");
    expect(normalizeKey("ALDI 1234 SUED FILIALE")).toBe(normalizeKey("ALDI SUED FILIALE"));
  });

  it("folds decomposed umlauts to the composed form before stripping", () => {
    const nfc = "M\u00fcller"; // "Mueller", composed
    const nfd = "Mu\u0308ller"; // "Mueller" as u + U+0308 COMBINING DIAERESIS
    expect(nfc).not.toBe(nfd);

    // The character class keeps "ü" but not a bare combining mark, so the
    // decomposed form used to lose its umlaut entirely.
    expect(legacyKey(nfd)).toBe("muller");
    expect(legacyKey(nfc)).not.toBe(legacyKey(nfd));

    expect(normalizeKey(nfd)).toBe("m\u00fcller");
    expect(normalizeKey(nfc)).toBe(normalizeKey(nfd));
  });

  it("keeps a series together in detectRecurring when only some months carry a number", () => {
    const row = (date: string, desc: string): TxRow =>
      ({
        txId: `tx-${date}`,
        date,
        amountCents: -2999,
        desc,
        cat: "other",
      }) as TxRow;
    const rows = [
      row("2026-01-05", "ALDI 1234 SUED FILIALE"),
      row("2026-02-05", "ALDI SUED FILIALE"),
      row("2026-03-05", "ALDI 9876 SUED FILIALE"),
    ];

    const items = detectRecurring(rows, [], "2026-03-20");
    expect(items).toHaveLength(1);
    expect(items[0].count).toBe(3);
    expect(items[0].key).toBe("aldi sued filiale");

    // Pre-fix: two groups ("aldi  sued filiale" ×2, "aldi sued filiale" ×1).
    // `detectRecurring` drops groups with < 2 members, so the February booking
    // vanished from the Abos view and the series undercounted.
    const legacyGroups = new Set(rows.map((r) => legacyKey(r.desc)));
    expect(legacyGroups.size).toBe(2);
  });

  it("lets a declared rule's descKey keep matching a numbered booking", () => {
    // `scoreRuleMatch` compares `normalizeKey(tx.desc)` against
    // `rule.match.descKey`, so the same split silently un-matched a rule.
    const rule: RecurringRule = {
      id: "aldi",
      label: "ALDI",
      direction: "expense",
      defaultCat: "food",
      match: {
        descKey: "aldi sued filiale",
        expectedAmountCents: -2999,
        amountTolerancePct: 10,
        dateTolerance: 5,
      },
      schedule: { kind: "monthly", dayOfMonth: 5 },
      active: true,
      startMonth: "2026-01",
      logicalMonthPolicy: "calendar",
      deduplicateStats: false,
      projectFuture: false,
    };
    const numbered = {
      txId: "t",
      date: "2026-01-05",
      amountCents: -2999,
      desc: "ALDI 1234 SUED FILIALE",
    } as Transaction;

    expect(normalizeKey(numbered.desc)).toBe(rule.match.descKey);
    expect(scoreRuleMatch(numbered, rule)).toBeGreaterThanOrEqual(60);
    expect(matchTx(numbered, [rule])?.ruleId).toBe("aldi");
    // Witness: with the legacy key the descKey bonus was simply absent.
    expect(legacyKey(numbered.desc)).not.toBe(rule.match.descKey);
  });
});

// ── chooseLogicalMonth: ADR-0014's headline cross-month case ─────────────────

describe("chooseLogicalMonth — scheduledMonth actually shifts months (ADR-0014)", () => {
  const salary = (
    policy: RecurringRule["logicalMonthPolicy"],
    dateTolerance = 5,
  ): RecurringRule => ({
    id: "salary",
    label: "Gehalt",
    direction: "income",
    defaultCat: "income",
    match: {
      expectedAmountCents: 300_000,
      amountTolerancePct: 5,
      dateTolerance,
    },
    schedule: { kind: "monthly", dayOfMonth: 30 },
    active: true,
    startMonth: "2025-01",
    logicalMonthPolicy: policy,
    deduplicateStats: true,
    projectFuture: true,
  });

  const income = (date: string) =>
    ({
      txId: `t-${date}`,
      date,
      amountCents: 300_000,
      desc: "gehalt",
    }) as Transaction;

  it("books a Dec-30 salary that landed on Jan 2 into December", () => {
    // ADR-0014 Consequences: "The Dec 30 → Jan 2 salary case is solved by
    // logicalMonthPolicy: scheduledMonth". Jan 2 is 28 days from the January
    // scheduled day (Jan 30) but 3 days from the December one, so the
    // accounting month is 2025-12 — otherwise the user's tax-year income is
    // wrong with no error shown anywhere.
    const tx = income("2026-01-02");
    expect(chooseLogicalMonth(tx, salary("scheduledMonth"))).toBe("2025-12");
    // The policy the ADR offers as the alternative must agree here.
    expect(chooseLogicalMonth(tx, salary("nearestMonth"))).toBe("2025-12");
    // …and it must NOT be the calendar month, which is what the ADR says the
    // "calendar" policy is for.
    expect(chooseLogicalMonth(tx, salary("scheduledMonth"))).not.toBe(tx.date.slice(0, 7));
    expect(chooseLogicalMonth(tx, salary("calendar"))).toBeUndefined();
  });

  it("keeps an on-time payment in its own calendar month", () => {
    expect(chooseLogicalMonth(income("2026-01-30"), salary("scheduledMonth"))).toBe("2026-01");
    // A few days early still belongs to January (inside dateTolerance).
    expect(chooseLogicalMonth(income("2026-01-28"), salary("scheduledMonth"))).toBe("2026-01");
  });

  it("uses the rule's own dateTolerance as the acceptance window", () => {
    const tx = income("2026-01-02");
    // A rule that tolerates a month-wide drift genuinely means "January".
    expect(chooseLogicalMonth(tx, salary("scheduledMonth", 31))).toBe("2026-01");
    // A tight rule does not.
    expect(chooseLogicalMonth(tx, salary("scheduledMonth", 1))).toBe("2025-12");
  });

  it("pulls an early payment forward into the month it pays for", () => {
    // Rent scheduled for the 1st, paid on Jan 31 for February.
    const rent: RecurringRule = {
      ...salary("scheduledMonth"),
      id: "rent",
      direction: "expense",
      schedule: { kind: "monthly", dayOfMonth: 1 },
      match: {
        expectedAmountCents: -90_000,
        amountTolerancePct: 5,
        dateTolerance: 5,
      },
    };
    const tx = {
      txId: "t-rent",
      date: "2026-01-31",
      amountCents: -90_000,
      desc: "miete",
    } as Transaction;
    expect(chooseLogicalMonth(tx, rent)).toBe("2026-02");
  });

  it("still falls through for a schedule that does not fire in the calendar month", () => {
    // Yearly rule (June). A June-scheduled payment landing July 1 is June's.
    const yearly: RecurringRule = {
      ...salary("scheduledMonth"),
      id: "insurance",
      direction: "expense",
      schedule: { kind: "yearly", month: 6, dayOfMonth: 30 },
      match: {
        expectedAmountCents: -12_000,
        amountTolerancePct: 5,
        dateTolerance: 5,
      },
    };
    const tx = {
      txId: "t-ins",
      date: "2026-07-01",
      amountCents: -12_000,
      desc: "versicherung",
    } as Transaction;
    expect(chooseLogicalMonth(tx, yearly)).toBe("2026-06");
  });

  it("is not a no-op alias of `calendar` for monthly rules", () => {
    // The pre-fix branch was `if (scheduledDayInMonth(...)) return calMonth`,
    // and for `kind: "monthly"` that helper ALWAYS returns a date (it clamps
    // dayOfMonth into the month) — so scheduledMonth could never leave the
    // calendar month. This asserts the two policies now disagree somewhere.
    const tx = income("2026-01-02");
    const scheduled = chooseLogicalMonth(tx, salary("scheduledMonth"));
    expect(scheduled).toBeDefined();
    expect(scheduled).not.toBe(tx.date.slice(0, 7));
  });
});

describe("detectRecurring — recurring income (ORGME-SALARY-RULES)", () => {
  const salary = (date: string) =>
    ({
      txId: `sal-${date}`,
      date,
      amountCents: 250_000,
      desc: "Arbeitgeber GmbH",
      cat: "income",
    }) as TxRow;
  const rows = [
    salary("2026-01-28"),
    salary("2026-02-27"),
    salary("2026-03-27"),
    tx("2026-01-05"),
    tx("2026-02-05"),
  ];

  it("leaves income out of the default (expense) detection", () => {
    expect(detectRecurring(rows, [], "2026-04-01").map((i) => i.key)).toEqual(["netflix abo"]);
  });

  it("detects three identical salary credits when asked for income", () => {
    const items = detectRecurring(rows, [], "2026-04-01", "income");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      key: "arbeitgeber gmbh",
      freq: "monthly",
      avgCents: 250_000,
      yearlyCents: 3_000_000,
      confidence: "high",
    });
  });
});

// ── Frequency by calendar period (ORGME-ABO-INTERVAL) ────────────────────────

describe("detectRecurring — frequency and amount per period (ORGME-ABO-INTERVAL)", () => {
  /** Rent paid in two parts, on the 1st and the 3rd of each month. */
  const rentInTwoParts = (months: string[]): TxRow[] =>
    months.flatMap((m) => [
      { ...tx(`${m}-01`, -60_000), txId: `a-${m}`, desc: "Miete Wohnung" },
      { ...tx(`${m}-03`, -40_000), txId: `b-${m}`, desc: "Miete Wohnung" },
    ]);

  it("classifies rent paid in two parts a month as monthly, with the full rent per month", () => {
    // Gaps 2, 28, 2, 31, 2 days: the old median-gap rule said "weekly" and a
    // yearly cost of 52 × 500 € = 26 000 € instead of 12 × 1 000 € = 12 000 €.
    const [item] = detectRecurring(
      rentInTwoParts(["2026-01", "2026-02", "2026-03"]),
      [],
      "2026-03-10",
    );
    expect(item.freq).toBe("monthly");
    expect(item.avgCents).toBe(-50_000);
    expect(item.periodCents).toBe(-100_000);
    expect(item.yearlyCents).toBe(-1_200_000);
    expect(hasSeveralBookingsPerPeriod(item)).toBe(true);
  });

  it("keeps a one-booking-a-month series at its mean booking per month", () => {
    const [item] = detectRecurring(
      [tx("2026-01-01"), tx("2026-02-01"), tx("2026-03-01")],
      [],
      "2026-03-10",
    );
    expect(item.freq).toBe("monthly");
    expect(item.periodCents).toBe(-4999);
    expect(item.yearlyCents).toBe(-4999 * 12);
    expect(hasSeveralBookingsPerPeriod(item)).toBe(false);
  });

  it("keeps a series monthly when a payment drifts across a month end", () => {
    // January 31, then March 1: February has no booking, March has two.
    const [item] = detectRecurring(
      [tx("2026-01-31"), tx("2026-03-01"), tx("2026-03-31"), tx("2026-04-30")],
      [],
      "2026-05-01",
    );
    expect(item.freq).toBe("monthly");
    // 4 bookings over 4 months (January to April).
    expect(item.periodCents).toBe(-4999);
  });

  it("keeps a series weekly when it has a booking in almost every week", () => {
    // Mondays from January 5 to March 2, 2026, with the week of February 9 missing.
    const mondays = [
      "2026-01-05",
      "2026-01-12",
      "2026-01-19",
      "2026-01-26",
      "2026-02-02",
      "2026-02-16",
      "2026-02-23",
      "2026-03-02",
    ];
    const [item] = detectRecurring(
      mondays.map((d) => tx(d, -1_000)),
      [],
      "2026-03-03",
    );
    expect(item.freq).toBe("weekly");
    // 8 bookings over 9 weeks: −8 000 / 9 = −888.9 → −889 cents a week.
    expect(item.periodCents).toBe(-889);
    expect(item.yearlyCents).toBe(-889 * 52);
  });

  it("does not call two bookings a month weekly, even when they are 14 days apart", () => {
    const rows = ["2026-01", "2026-02", "2026-03", "2026-04"].flatMap((m) => [
      { ...tx(`${m}-01`, -1_000), txId: `a-${m}` },
      { ...tx(`${m}-15`, -1_000), txId: `b-${m}` },
    ]);
    const [item] = detectRecurring(rows, [], "2026-04-20");
    expect(item.freq).toBe("monthly");
    expect(item.periodCents).toBe(-2_000);
  });

  it("falls back to the median gap when all bookings are in one month", () => {
    const [item] = detectRecurring([tx("2026-03-02"), tx("2026-03-16")], [], "2026-03-20");
    expect(item.freq).toBe("monthly");
    expect(item.periodCents).toBe(item.avgCents);
  });
});

// ── One rule for a sum paid in parts (ORGME-RENT-PARTS) ──────────────────────

describe("a rule for rent paid in unequal parts (ORGME-RENT-PARTS)", () => {
  /** Invented: rent of 1 000 € a month, as 600 € and 400 €. */
  const rentRule = (amountIsPeriodSum: boolean): RecurringRule => ({
    id: "rent",
    label: "Miete",
    direction: "expense",
    defaultCat: "housing",
    match: {
      descKey: "miete wohnung",
      expectedAmountCents: -100_000,
      amountTolerancePct: 5,
      dateTolerance: 7,
      amountIsPeriodSum,
    },
    schedule: { kind: "monthly", dayOfMonth: 3 },
    active: true,
    startMonth: "2026-01",
    logicalMonthPolicy: "scheduledMonth",
    deduplicateStats: false,
    projectFuture: true,
  });
  const part = (date: string, amountCents: number) =>
    ({
      txId: `p-${date}`,
      date,
      amountCents,
      desc: "Miete Wohnung",
      cat: "housing",
    }) as TxRow;

  it("matches the 600 € and the 400 € part to the sum rule", () => {
    const rule = rentRule(true);
    expect(matchTx(part("2026-02-01", -60_000), [rule])?.ruleId).toBe("rent");
    expect(matchTx(part("2026-02-03", -40_000), [rule])?.ruleId).toBe("rent");
  });

  it("rejects a booking above the sum plus the tolerance", () => {
    expect(scoreRuleMatch(part("2026-02-03", -110_000), rentRule(true))).toBe(0);
  });

  it("rejects the parts without the sum flag, as before", () => {
    const rule = rentRule(false);
    expect(matchTx(part("2026-02-01", -60_000), [rule])).toBeNull();
    expect(matchTx(part("2026-02-03", -40_000), [rule])).toBeNull();
  });

  it("projects only the part still missing in a month", () => {
    const rule = rentRule(true);
    const first = { ...part("2026-02-01", -60_000), seriesId: "rent" };
    const second = { ...part("2026-02-03", -40_000), seriesId: "rent" };
    expect(buildExpected("2026-02", rule, [], "2026-01-20")?.amountCents).toBe(-100_000);
    expect(buildExpected("2026-02", rule, [first], "2026-02-02")?.amountCents).toBe(-40_000);
    expect(buildExpected("2026-02", rule, [first, second], "2026-02-04")).toBeNull();
  });

  it("measures the days between the first and the last part of a month", () => {
    const [item] = detectRecurring(
      ["2026-01", "2026-02", "2026-03"].flatMap((m) => [
        part(`${m}-01`, -60_000),
        part(`${m}-15`, -40_000),
      ]),
      [],
      "2026-03-20",
    );
    expect(daySpreadWithinPeriod(item)).toBe(14);
  });
});
