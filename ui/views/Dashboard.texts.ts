import type { Language } from "../language.ts";

const de = {
  title: "Dashboard",
  sub: "Einnahmen, Ausgaben und Budgets eines Monats",
  empty: "Noch keine Buchungen. Lies zuerst einen Kontoauszug auf der Seite Import ein.",
  toImport: "Zum Import",
  expected: "Erwartet, noch nicht gebucht",
  hidden: (count: number) =>
    count === 1 ? "1 doppelte Buchung ausgeblendet" : `${count} doppelte Buchungen ausgeblendet`,
  income: "Einnahmen",
  expenses: "Ausgaben",
  balance: "Saldo",
  saveRate: "Sparquote (Ziel: 15 %)",
  trend: "Verlauf",
  trendChart: "Einnahmen und Ausgaben der letzten Monate",
  categories: "Kategorien",
  categoriesChart: "Ausgaben nach Kategorie",
  noExpenses: "In diesem Monat gibt es keine Ausgaben mit Kategorie.",
  budget: "Budget-Status",
  noBudget: "Keine Kategorie hat ein Budget. Ein Budget setzt du in den Einstellungen.",
  over: "über dem Budget",
};

export const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    title: "Dashboard",
    sub: "Income, expenses, and budgets of one month",
    empty: "No bookings yet. First read a bank statement on the page Import.",
    toImport: "Go to Import",
    expected: "Expected, not booked yet",
    hidden: (count) =>
      count === 1 ? "1 duplicate booking hidden" : `${count} duplicate bookings hidden`,
    income: "Income",
    expenses: "Expenses",
    balance: "Balance",
    saveRate: "Savings rate (goal: 15%)",
    trend: "Trend",
    trendChart: "Income and expenses of the last months",
    categories: "Categories",
    categoriesChart: "Expenses by category",
    noExpenses: "This month has no expenses with a category.",
    budget: "Budget status",
    noBudget: "No category has a budget. You set a budget in the settings.",
    over: "over the budget",
  },
};
