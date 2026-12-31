import { useTexts, type Language } from "../language.ts";

/** The values of `_payMethod` that the parsers of the server write. */
const de: Record<string, string> = {
  "Apple Pay": "Apple Pay",
  Depot: "Depot",
  Karte: "Karte",
  Kreditkarte: "Kreditkarte",
  Lastschrift: "Lastschrift",
  Überweisung: "Überweisung",
};

const NAMES: Record<Language, typeof de> = {
  de,
  en: {
    "Apple Pay": "Apple Pay",
    Depot: "Securities account",
    Karte: "Card",
    Kreditkarte: "Credit card",
    Lastschrift: "Direct debit",
    Überweisung: "Bank transfer",
  },
};

/** Names a payment method in the language of the page. An unknown value stays as it is. */
export function usePaymentMethodName(): (method: string) => string {
  const names = useTexts(NAMES);
  return (method) => names[method] ?? method;
}
