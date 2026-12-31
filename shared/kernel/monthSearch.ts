import type { MonthKey } from "./types.ts";

// ── Month search for the month picker ───────────────────────────────────────
//
// The ledger views select one month from the `months` list the server reports
// (ADR-0001). With many years of data a plain list is slow to use, so the
// picker filters that list by what the person types: „2023“, „März 2024“,
// „mär 24“, „03.2024“, „2024-03“ or „märz“. This module only narrows a list of
// month keys; it computes no ledger figures.

export const MONTH_NAMES_DE = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
] as const;

export const MONTH_NAMES_EN = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** `"2024-03"` → `"März 2024"`. */
export function monthLabelLong(month: MonthKey): string {
  const [y, m] = month.split("-");
  return `${MONTH_NAMES_DE[+m - 1]} ${y}`;
}

/** What a query asks for. `null` in a field means "any". */
interface MonthQuery {
  year: number | null;
  monthNumbers: number[] | null;
}

function foldGerman(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, "a")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/ae/g, "a");
}

/** The German and the English name of each month. */
const FOLDED_NAMES = MONTH_NAMES_DE.map((german, i) => [german, MONTH_NAMES_EN[i]].map(foldGerman));

/** The month numbers (1–12) whose German or English name starts with `word`. */
function monthNumbersForName(word: string): number[] {
  const folded = foldGerman(word);
  return FOLDED_NAMES.flatMap((names, i) =>
    names.some((name) => name.startsWith(folded)) ? [i + 1] : [],
  );
}

/**
 * Reads a query into a year and a set of month numbers. Returns `null` when a
 * part of the query is neither a year, a month number, nor the start of a
 * German or English month name, so nothing can match.
 */
export function parseMonthQuery(query: string): MonthQuery | null {
  const tokens = query
    .trim()
    .split(/[\s./-]+/)
    .filter(Boolean);
  const result: MonthQuery = { year: null, monthNumbers: null };
  for (const token of tokens) {
    if (/^\d{4}$/.test(token)) {
      if (result.year !== null) return null;
      result.year = +token;
    } else if (/^\d{1,2}$/.test(token)) {
      const n = +token;
      if (result.monthNumbers === null && n >= 1 && n <= 12) {
        result.monthNumbers = [n];
      } else if (result.year === null) {
        result.year = 2000 + n;
      } else {
        return null;
      }
    } else if (/^\p{L}+$/u.test(token)) {
      if (result.monthNumbers !== null) return null;
      const numbers = monthNumbersForName(token);
      if (numbers.length === 0) return null;
      result.monthNumbers = numbers;
    } else {
      return null;
    }
  }
  return result;
}

/**
 * The months of `months` that the query names, in the order of `months`. An
 * empty query keeps every month. A query that names nothing keeps none.
 */
export function searchMonths(months: readonly MonthKey[], query: string): MonthKey[] {
  const parsed = parseMonthQuery(query);
  if (!parsed) return [];
  return months.filter((m) => {
    const year = +m.slice(0, 4);
    const month = +m.slice(5, 7);
    if (parsed.year !== null && year !== parsed.year) return false;
    if (parsed.monthNumbers !== null && !parsed.monthNumbers.includes(month)) return false;
    return true;
  });
}

/** The years of `months`, newest first, each once. */
export function yearsOfMonths(months: readonly MonthKey[]): number[] {
  return [...new Set(months.map((m) => +m.slice(0, 4)))].sort((a, b) => b - a);
}
