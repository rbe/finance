import type { SubsystemLanguage } from "@rbe/orgme-contract";
import { createContext, useContext, useState } from "react";

// German and English (ADR-0026 decision 10 of rbe/finanzdesk). Inside OrgMe the
// shell passes the language. Alone, the browser keeps the choice of the owner.

export type Language = SubsystemLanguage;

export const LANGUAGES: { code: Language; name: string }[] = [
  { code: "de", name: "Deutsch" },
  { code: "en", name: "English" },
];

const STORAGE_KEY = "finance.language";

/** The language of the own application: the stored choice, else the language of the browser. */
export function initialLanguage(): Language {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === "de" || stored === "en") return stored;
  return navigator.language.toLowerCase().startsWith("de") ? "de" : "en";
}

/** The language of the own application and the function that changes and stores it. */
export function useOwnLanguage(): [Language, (next: Language) => void] {
  const [language, setLanguage] = useState(initialLanguage);
  function choose(next: Language) {
    localStorage.setItem(STORAGE_KEY, next);
    setLanguage(next);
  }
  return [language, choose];
}

const LanguageContext = createContext<Language>("de");
export const LanguageProvider = LanguageContext.Provider;

export function useLanguage(): Language {
  return useContext(LanguageContext);
}

/** The texts of one part of a page, in the language of the page. */
export function useTexts<T>(texts: Record<Language, T>): T {
  return texts[useLanguage()];
}
