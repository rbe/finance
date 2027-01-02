import { Shell, Sidebar, ThemeSwitch } from "@rbe/orgme-ui";
import { useEffect } from "react";
import { navGroups } from "../ui/index.ts";
import { useOwnLanguage, type Language } from "../ui/language.ts";
import { TEXTS } from "./App.texts.ts";
import { currentPage } from "./currentPage.ts";
import { LanguageSwitch } from "./LanguageSwitch.tsx";
import { SignInGate, SignOutLink } from "./SignInGate.tsx";

/** The group of the bar with each page at /<path> on the own origin. */
function ownGroup(language: Language) {
  const group = navGroups[language];
  return { ...group, items: group.items.map((item) => ({ ...item, href: `/${item.href}` })) };
}

/**
 * Finanzen alone: the bar of the design package with only the own group
 * (ADR-0026 decision 6 of rbe/orgme), for a signed-in browser.
 */
export function App() {
  const [language, choose] = useOwnLanguage();
  const { Page, currentId, title } = currentPage(window.location.pathname, language);
  const group = ownGroup(language);
  const texts = TEXTS[language];
  const languageSwitch = <LanguageSwitch language={language} choose={choose} />;

  useEffect(() => {
    document.title = title;
    document.documentElement.lang = language;
  }, [title, language]);

  return (
    <SignInGate language={language} languageSwitch={languageSwitch}>
      <Shell
        title={group.title}
        labels={texts.shell}
        sidebar={() => (
          <Sidebar
            brand={group.title}
            groups={[group]}
            currentId={currentId}
            footer={
              <>
                {languageSwitch}
                <ThemeSwitch labels={texts.theme} />
                <SignOutLink language={language} />
              </>
            }
          />
        )}
      >
        <Page apiBase="" language={language} />
      </Shell>
    </SignInGate>
  );
}
