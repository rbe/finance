import type { Language } from "../language.ts";

const bookings = (count: number) => (count === 1 ? "1 Buchung" : `${count} Buchungen`);

const de = {
  title: "Kategorie",
  none: "Keine Kategorie ausgewählt.",
  notFound: "Kategorie nicht gefunden.",
  toSettings: "Zu den Einstellungen",
  back: "Zurück zu Einstellungen",
  sub: "Die Buchungen dieser Kategorie",
  deleteCategory: (name: string) => `${name} löschen`,
  confirmDelete: (name: string) => `Löschen von ${name} bestätigen`,
  deleteTitle: "Kategorie löschen",
  confirmTitle: "Nochmal klicken zum Bestätigen",
  deleteFailed: "Löschen fehlgeschlagen",
  month: (month: string, count: number) => `${month} · ${bookings(count)}`,
  allTime: (count: number, months: number) =>
    `Gesamt (alle Monate) · ${bookings(count)} · ${months === 1 ? "1 Monat" : `${months} Monate`}`,
  average: "Ø pro Monat (Durchschnitt)",
  count: (count: number) => (count === 1 ? "1 Eintrag" : `${count} Einträge`),
  empty:
    "Keine Einträge für diesen Monat. Wähle einen anderen Monat oder ordne im Haushaltsbuch eine Buchung dieser Kategorie zu.",
  toBookings: "Zum Haushaltsbuch",
};

const englishBookings = (count: number) => (count === 1 ? "1 booking" : `${count} bookings`);

export const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    title: "Category",
    none: "No category selected.",
    notFound: "Category not found.",
    toSettings: "Go to the settings",
    back: "Back to the settings",
    sub: "The bookings of this category",
    deleteCategory: (name) => `Delete ${name}`,
    confirmDelete: (name) => `Confirm deleting ${name}`,
    deleteTitle: "Delete category",
    confirmTitle: "Click again to confirm",
    deleteFailed: "Delete failed",
    month: (month, count) => `${month} · ${englishBookings(count)}`,
    allTime: (count, months) =>
      `Total (all months) · ${englishBookings(count)} · ${months === 1 ? "1 month" : `${months} months`}`,
    average: "Average per month",
    count: (count) => (count === 1 ? "1 entry" : `${count} entries`),
    empty:
      "No entries for this month. Choose another month, or give a booking this category in the household book.",
    toBookings: "Go to the household book",
  },
};
