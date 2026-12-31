import type { MonthKey } from "./types.ts";

export const MONTHS_DE = [
  "Jan",
  "Feb",
  "Mär",
  "Apr",
  "Mai",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Okt",
  "Nov",
  "Dez",
];

/**
 * Money formatting lives in `./money.ts` and takes **integer cents** (ADR-0016).
 * Re-exported here so `kernel/format.ts` stays the single locale-formatting
 * entry point (ADR-0027). The old euro-taking `fmt` is gone on purpose: a rename
 * makes every call site fail to compile instead of silently rendering 100× off.
 */
export { fmtCents, centsToGermanInput } from "./money.ts";

const DATE_KEY_HEAD = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * Render a calendar date key (`YYYY-MM-DD`) as German `DD.MM.YYYY`.
 *
 * **No `Date` on the key path** (`ORGME-DATE-UTC`). `new
 * Date("2026-03-15")` is specified to parse a date-only ISO string as **UTC**
 * midnight, while `toLocaleDateString` renders in the **local** zone — so every
 * zone west of UTC displayed the previous day (`14.03.2026` in
 * America/New_York). This is the display path for the CAMT import preview and
 * the Abos view, i.e. exactly the dates a user checks while deciding whether an
 * import is correct.
 *
 * A key carries no instant, so it is formatted from its own parts. Anything
 * else (a full ISO timestamp) still goes through `Date`, where an offset is
 * genuinely present and local rendering is the right answer.
 */
export const fmtDate = (d: string | undefined | null): string => {
  if (!d) return "";
  const key = DATE_KEY_HEAD.exec(d);
  if (key && !d.includes("T")) return `${key[3]}.${key[2]}.${key[1]}`;
  const parsed = new Date(d);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

export const monthKey = (d: string | undefined | null): MonthKey => d?.slice(0, 7) ?? "";

export const monthLabel = (k: MonthKey): string => {
  if (!k) return "";
  const [y, m] = k.split("-");
  return `${MONTHS_DE[+m - 1]} ${y}`;
};
