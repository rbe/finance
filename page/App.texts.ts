import type { Language } from "../ui/language.ts";

const de = {
  shell: { openMenu: "Menü öffnen", closeMenu: "Menü schließen", navigation: "Navigation" },
  theme: { group: "Farben", system: "System", light: "Hell", dark: "Dunkel" },
  security: "Wertpapier",
  category: "Kategorie",
};

export const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    shell: { openMenu: "Open menu", closeMenu: "Close menu", navigation: "Navigation" },
    theme: { group: "Colours", system: "System", light: "Light", dark: "Dark" },
    security: "Security",
    category: "Category",
  },
};
