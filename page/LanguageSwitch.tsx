import { LANGUAGES, type Language } from "../ui/language.ts";

interface LanguageSwitchProps {
  language: Language;
  choose: (next: Language) => void;
}

/** The switch between German and English of the own application. In OrgMe, OrgMe has the switch. */
export function LanguageSwitch({ language, choose }: LanguageSwitchProps) {
  return (
    <div className="ui-chips" role="group" aria-label={language === "de" ? "Sprache" : "Language"}>
      {LANGUAGES.map(({ code, name }) => (
        <button
          key={code}
          type="button"
          className="ui-chip"
          lang={code}
          aria-pressed={code === language}
          onClick={() => choose(code)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
