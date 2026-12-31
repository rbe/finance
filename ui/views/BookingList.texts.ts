import type { Language } from "../language.ts";

const de = {
  details: (name: string, amount: string, open: boolean) =>
    `Details zu ${name}, ${amount} ${open ? "ausblenden" : "einblenden"}`,
  detailsNeutral: (name: string, amount: string, open: boolean) =>
    `Details zu ${name}, ${amount}, zählt nicht mit ${open ? "ausblenden" : "einblenden"}`,
  neutral: "zählt nicht",
  changeCategory: (name: string) => `Kategorie von ${name} ändern`,
  changeCategoryTitle: "Kategorie ändern",
  remove: (name: string) => `${name} löschen`,
  confirmRemove: (name: string) => `Löschen von ${name} bestätigen`,
  removeTitle: "Löschen",
  confirmTitle: "Nochmal klicken zum Bestätigen",
  removeFailed: "Löschen fehlgeschlagen",
  /** Sunday first. German days come with the label of the server. */
  weekdays: null as readonly string[] | null,
};

export const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    details: (name, amount, open) => `${open ? "Hide" : "Show"} details of ${name}, ${amount}`,
    detailsNeutral: (name, amount, open) =>
      `${open ? "Hide" : "Show"} details of ${name}, ${amount}, not counted`,
    neutral: "not counted",
    changeCategory: (name) => `Change category of ${name}`,
    changeCategoryTitle: "Change category",
    remove: (name) => `Delete ${name}`,
    confirmRemove: (name) => `Confirm deleting ${name}`,
    removeTitle: "Delete",
    confirmTitle: "Click again to confirm",
    removeFailed: "Delete failed",
    weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  },
};
