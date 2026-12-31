import { Btn, ErrorState } from "@rbe/orgme-ui";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Language } from "../ui/language.ts";
import { loadSession, type Session } from "./session.ts";
import { TEXTS } from "./SignInGate.texts.ts";

/** The session, or null while the server has not answered. A new link in the address asks again. */
function useSession(): [Session | null, () => void] {
  const [session, setSession] = useState<Session | null>(null);
  const ask = useCallback(() => void loadSession().then(setSession), []);
  useEffect(() => {
    ask();
    window.addEventListener("hashchange", ask);
    return () => window.removeEventListener("hashchange", ask);
  }, [ask]);
  return [session, ask];
}

interface SignInHelpProps {
  language: Language;
  linkRefused: boolean;
  checkAgain: () => void;
}

function SignInHelp({ language, linkRefused, checkAgain }: SignInHelpProps) {
  const t = TEXTS[language];
  return (
    <>
      <h1>{t.title}</h1>
      {linkRefused && <p role="alert">{t.refused}</p>}
      <p>{t.hint}</p>
      <pre>
        <code>make sign-in</code>
      </pre>
      <p>{t.stays}</p>
      <Btn variant="secondary" onClick={checkAgain}>
        {t.checkAgain}
      </Btn>
    </>
  );
}

interface SignInGateProps {
  language: Language;
  languageSwitch: ReactNode;
  children: ReactNode;
}

/** Shows Finanzen only to a signed-in browser (ADR-0004 decision 12). */
export function SignInGate({ language, languageSwitch, children }: SignInGateProps) {
  const t = TEXTS[language];
  const [session, checkAgain] = useSession();
  if (session === "signedIn") return children;
  return (
    <main className="sign-in">
      {languageSwitch}
      {session === null && <p role="status">{t.loading}</p>}
      {session === "unreachable" && (
        <ErrorState retryLabel={t.checkAgain} onRetry={checkAgain}>
          {t.unreachable}
        </ErrorState>
      )}
      {(session === "signedOut" || session === "refused") && (
        <SignInHelp
          language={language}
          linkRefused={session === "refused"}
          checkAgain={checkAgain}
        />
      )}
    </main>
  );
}
