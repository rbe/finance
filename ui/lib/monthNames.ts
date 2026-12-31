import { useLanguage, type Language } from "../language.ts";
import { MONTH_NAMES_DE, MONTH_NAMES_EN } from "../../shared/kernel/monthSearch.ts";
import type { MonthKey } from "../../shared/kernel/types.ts";

// The names of the months in the language of the page. Amounts and dates keep
// the German form in both languages, because the owner also types them so:
// "1,234" would be a different amount in English.

const NAMES: Record<Language, readonly string[]> = { de: MONTH_NAMES_DE, en: MONTH_NAMES_EN };

export interface MonthNames {
  names: readonly string[];
  /** "2024-03" is "März 2024". */
  long: (month: MonthKey) => string;
  /** "2024-03" is "Mär 2024". */
  short: (month: MonthKey) => string;
  /** "2024-03" is "Mär". */
  abbreviation: (month: MonthKey) => string;
}

export function useMonthNames(): MonthNames {
  const names = NAMES[useLanguage()];
  const name = (month: MonthKey) => names[Number(month.slice(5, 7)) - 1] ?? "";
  return {
    names,
    long: (month) => (month ? `${name(month)} ${month.slice(0, 4)}` : ""),
    short: (month) => (month ? `${name(month).slice(0, 3)} ${month.slice(0, 4)}` : ""),
    abbreviation: (month) => name(month).slice(0, 3),
  };
}
