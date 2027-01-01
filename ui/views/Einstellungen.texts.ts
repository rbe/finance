import type { Language } from "../language.ts";

const de = {
  title: "Einstellungen",
  sub: "Kategorien und Budgets. Die Reihenfolge bestimmt die Priorität bei der Auto-Kategorisierung.",
  add: "+ Neue Kategorie",
  recategorize: "Neu kategorisieren",
  recategorizing: "Kategorisiere…",
  recategorized: (updated: number, months: number, kept: number) =>
    `${updated === 1 ? "1 Transaktion" : `${updated} Transaktionen`} in ${
      months === 1 ? "1 Monat" : `${months} Monaten`
    } neu kategorisiert${
      kept > 0
        ? ` · ${kept} von Hand oder per Dauerauftrag bzw. regelmäßiger Einnahme gesetzte Kategorie${
            kept !== 1 ? "n" : ""
          } beibehalten`
        : ""
    }`,
  recategorizeFailed: (reason: string) => `Fehler beim Neukategorisieren: ${reason}`,
  rulesUnavailable:
    "Keyword-Regeln konnten nicht geladen werden. Änderungen an den Regeln sind gesperrt, damit keine Regeln überschrieben werden.",
  reloadRules: "Regeln erneut laden",
  saveFailed: (reason: string) => `Speichern fehlgeschlagen: ${reason}`,
  deleteFailed: (reason: string) => `Löschen fehlgeschlagen: ${reason}`,
  backfillFailed: (reason: string) => `Regeln konnten nicht ergänzt werden: ${reason}`,
  empty: "Noch keine Kategorie. Lege mit „+ Neue Kategorie“ eine an.",
  total: "Gesamtbudget",
  perMonth: "/Monat",
  configured: (n: number) =>
    n === 1 ? "1 Kategorie konfiguriert" : `${n} Kategorien konfiguriert`,
  up: (name: string) => `${name} nach oben`,
  down: (name: string) => `${name} nach unten`,
  edit: (name: string) => `${name} bearbeiten`,
  show: (name: string) => `${name} anzeigen`,
  keywordsOf: (name: string, count: number) => `Keywords von ${name} (${count})`,
  keywordCount: (count: number) => (count === 1 ? "1 Keyword" : `${count} Keywords`),
  noKeywordRules: "Die Keyword-Regel dieser Kategorie ist nicht geladen.",
  addKeyword: (name: string) => `Neues Keyword für ${name}`,
  addKeywordExample: "+ Keyword",
  removeKeyword: (keyword: string) => `Keyword ${keyword} entfernen`,
  remove: "Entfernen",
  notCounted: "zählt nicht",
  overBudget: "über dem Budget",
  budgetInput: (name: string) => `Budget für ${name} (€/Monat)`,
  editBudget: (name: string, amount: string) =>
    `Budget für ${name} bearbeiten, aktuell ${amount} pro Monat`,
  editBudgetHint: "Klicken zum Bearbeiten",
  perMonthShort: "/Mo.",
  newTitle: "Neue Kategorie",
  editTitle: "Kategorie bearbeiten",
  back: "Zurück",
  name: "Name",
  nameExample: "z.B. Fitness",
  budget: "Budget/Monat (€)",
  nameMissing: "Gib einen Namen ein.",
  budgetInvalid: "Gib einen Betrag ab 0 ein, z.B. 250,00.",
  neutral: "Zählt nicht als Einnahme oder Ausgabe",
  neutralHint:
    "Für Umbuchungen zwischen eigenen Konten und für Darlehen. Die Buchungen bleiben in der Liste sichtbar. Eigene IBANs lassen sich als Keyword eintragen.",
  keywords: "Keywords für die Auto-Kategorisierung",
  create: "Anlegen",
  notSaved: "Speichern fehlgeschlagen",
  cancel: "Abbrechen",
  delete: "Löschen",
  deleteNamed: (name: string) => `${name} löschen`,
  confirmDelete: (name: string) => `Kategorie „${name}“ wirklich löschen?`,
};

export const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    title: "Settings",
    sub: "Categories and budgets. The order sets the priority of the automatic categories.",
    add: "+ New category",
    recategorize: "Categorise again",
    recategorizing: "Categorising…",
    recategorized: (updated, months, kept) =>
      `${updated === 1 ? "1 transaction" : `${updated} transactions`} in ${
        months === 1 ? "1 month" : `${months} months`
      } categorised again${
        kept > 0
          ? ` · kept ${kept} ${kept === 1 ? "category" : "categories"} set by hand, by a standing order, or by a regular income`
          : ""
      }`,
    recategorizeFailed: (reason) => `Categorising failed: ${reason}`,
    rulesUnavailable:
      "The keyword rules were not loaded. Changes of the rules are locked, so that no rule is overwritten.",
    reloadRules: "Load rules again",
    saveFailed: (reason) => `Not saved: ${reason}`,
    deleteFailed: (reason) => `Not deleted: ${reason}`,
    backfillFailed: (reason) => `The rules could not be completed: ${reason}`,
    empty: "No category yet. Add one with “+ New category”.",
    total: "Total budget",
    perMonth: "/month",
    configured: (n) => (n === 1 ? "1 category set up" : `${n} categories set up`),
    up: (name) => `Move ${name} up`,
    down: (name) => `Move ${name} down`,
    edit: (name) => `Edit ${name}`,
    show: (name) => `Show ${name}`,
    keywordsOf: (name, count) => `Keywords of ${name} (${count})`,
    keywordCount: (count) => (count === 1 ? "1 keyword" : `${count} keywords`),
    noKeywordRules: "The keyword rule of this category is not loaded.",
    addKeyword: (name) => `New keyword for ${name}`,
    addKeywordExample: "+ Keyword",
    removeKeyword: (keyword) => `Remove keyword ${keyword}`,
    remove: "Remove",
    notCounted: "not counted",
    overBudget: "over the budget",
    budgetInput: (name) => `Budget for ${name} (€/month)`,
    editBudget: (name, amount) => `Edit budget for ${name}, now ${amount} per month`,
    editBudgetHint: "Click to edit",
    perMonthShort: "/mo.",
    newTitle: "New category",
    editTitle: "Edit category",
    back: "Back",
    name: "Name",
    nameExample: "e.g. Fitness",
    budget: "Budget/month (€)",
    nameMissing: "Enter a name.",
    budgetInvalid: "Enter an amount of 0 or more, e.g. 250,00.",
    neutral: "Does not count as income or expense",
    neutralHint:
      "For transfers between your own accounts and for loans. The bookings stay in the list. You can enter your own IBANs as keywords.",
    keywords: "Keywords for the automatic categories",
    create: "Add",
    notSaved: "Not saved",
    cancel: "Cancel",
    delete: "Delete",
    deleteNamed: (name) => `Delete ${name}`,
    confirmDelete: (name) => `Really delete the category “${name}”?`,
  },
};
