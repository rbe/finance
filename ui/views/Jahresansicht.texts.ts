import type { Language } from "../language.ts";

const de = {
  title: "Jahresansicht",
  sub: "Einnahmen, Ausgaben und Saldo eines Jahres",
  year: "Jahr",
  chart: "Einnahmen vs. Ausgaben + Kumuliert",
  income: "Einnahmen",
  expenses: "Ausgaben",
  cumulative: "Kumuliert",
  months: "Monate",
  month: "Monat",
  balance: "Saldo",
  count: "Tx.",
  noData: (year: number) => `Keine Daten für ${year}.`,
  toImport: "Zum Import",
  categories: "Jahresausgaben nach Kategorie",
  noExpenses: "In diesem Jahr gibt es keine Ausgaben mit Kategorie.",
  over: "über dem Budget",
};

export const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    title: "Year",
    sub: "Income, expenses, and balance of one year",
    year: "Year",
    chart: "Income vs. expenses + cumulative",
    income: "Income",
    expenses: "Expenses",
    cumulative: "Cumulative",
    months: "Months",
    month: "Month",
    balance: "Balance",
    count: "Tx.",
    noData: (year) => `No data for ${year}.`,
    toImport: "Go to Import",
    categories: "Expenses of the year by category",
    noExpenses: "This year has no expenses with a category.",
    over: "over the budget",
  },
};
