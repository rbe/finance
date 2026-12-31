import type { Language } from "../language.ts";

const de = {
  noMonths: "Keine Monate mit Buchungen",
  older: "Älterer Monat",
  newer: "Neuerer Monat",
  month: (name: string) => `Monat: ${name}`,
  none: "keiner",
  choose: "Monat wählen",
  search: "Monat suchen",
  example: "z. B. 2023, März 2024, 03.2024",
  quick: "Schnellwahl",
  newest: "Neuester Monat",
  lastYear: "Vorjahresmonat",
  year: "Jahr",
  noMatch: (query: string) => `Kein Monat passt zu „${query}“.`,
};

export const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    noMonths: "No months with bookings",
    older: "Older month",
    newer: "Newer month",
    month: (name) => `Month: ${name}`,
    none: "none",
    choose: "Choose a month",
    search: "Search for a month",
    example: "e.g. 2023, March 2024, 03.2024",
    quick: "Quick choice",
    newest: "Newest month",
    lastYear: "Same month last year",
    year: "Year",
    noMatch: (query) => `No month matches “${query}”.`,
  },
};
