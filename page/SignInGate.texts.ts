import type { Language } from "../ui/language.ts";

const de = {
  title: "Bei Finanzen anmelden",
  refused: "Der Anmelde-Link ist abgelaufen oder ungültig.",
  hint: "Öffne den Anmelde-Link, den „make run“ im Terminal zeigt. Er gilt 10 Minuten. Einen neuen Link zeigt dieser Befehl im Ordner von Finanzen:",
  stays: "Dieser Browser bleibt danach angemeldet.",
  checkAgain: "Erneut prüfen",
  loading: "Finanzen wird geladen…",
  unreachable: "Finanzen antwortet nicht. Läuft „make run“?",
};

export const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    title: "Sign in to Finanzen",
    refused: "The sign-in link has expired or is not valid.",
    hint: "Open the sign-in link that “make run” shows in the terminal. It is valid for 10 minutes. This command in the folder of Finanzen shows a new link:",
    stays: "This browser then stays signed in.",
    checkAgain: "Check again",
    loading: "Loading Finanzen…",
    unreachable: "Finanzen does not answer. Is “make run” running?",
  },
};
