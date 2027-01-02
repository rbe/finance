import { Btn, ErrorState } from "@rbe/orgme-ui";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Language } from "../ui/language.ts";
import { SIGNED_OUT_EVENT } from "../ui/lib/http.ts";
import { financeQueryClient } from "../ui/lib/queryClient.ts";
import { loadSession, loginAddress, type Session } from "./session.ts";
import { TEXTS } from "./SignInGate.texts.ts";
import { useCoveredPage } from "./useCoveredPage.ts";

const SessionContext = createContext<Session | null>(null);

/**
 * The session, or null while the server has not answered. A new link in the
 * address asks again, and so does a request that the server refused. Only the
 * answer to the newest question counts.
 */
function useSession(): [Session | null, () => void] {
  const [session, setSession] = useState<Session | null>(null);
  const newest = useRef(0);
  const ask = useCallback(() => {
    const question = ++newest.current;
    void loadSession().then((answer) => {
      if (question === newest.current) setSession(answer);
    });
  }, []);
  useEffect(() => {
    ask();
    window.addEventListener("hashchange", ask);
    window.addEventListener(SIGNED_OUT_EVENT, ask);
    return () => {
      window.removeEventListener("hashchange", ask);
      window.removeEventListener(SIGNED_OUT_EVENT, ask);
    };
  }, [ask]);
  return [session, ask];
}

/** The own link of Finanzen (ADR-0004 decision 12). */
function LinkHelp({ language, linkRefused }: { language: Language; linkRefused: boolean }) {
  const t = TEXTS[language];
  return (
    <>
      {linkRefused && <p role="alert">{t.refused}</p>}
      <p>{t.hint}</p>
      <pre>
        <code>make sign-in</code>
      </pre>
      <p>{t.stays}</p>
    </>
  );
}

/** A login service signs the browser in, in a tab of its own, because Finanzen is open here. */
function LoginHelp({ language, answers }: { language: Language; answers: boolean }) {
  const t = TEXTS[language];
  if (!answers) return <p role="alert">{t.loginSilent}</p>;
  return (
    <>
      <p>{t.loginHint}</p>
      <p>
        <a href="/login" target="_blank" rel="noopener">
          {t.loginOpen}
        </a>
      </p>
    </>
  );
}

interface SignInHelpProps {
  language: Language;
  session: Session;
  checkAgain: () => void;
}

function SignInHelp({ language, session, checkAgain }: SignInHelpProps) {
  const t = TEXTS[language];
  return (
    <>
      <h1>{t.title}</h1>
      {session.login ? (
        <LoginHelp language={language} answers={session.login.answers} />
      ) : (
        <LinkHelp language={language} linkRefused={session.state === "refused"} />
      )}
      <Btn variant="secondary" onClick={checkAgain}>
        {t.checkAgain}
      </Btn>
    </>
  );
}

/** The way to the page of the login service, which signs out one browser or all. */
export function SignOutLink({ language }: { language: Language }) {
  const login = useContext(SessionContext)?.login;
  return login ? <a href={login.address}>{TEXTS[language].signOut}</a> : null;
}

/** Before Finanzen is open, nothing can be lost, so the page goes to the sign-in at once. */
function useGoToLogin(go: boolean): void {
  useEffect(() => {
    if (go) window.location.replace(loginAddress());
  }, [go]);
}

interface SignInGateProps {
  language: Language;
  languageSwitch: ReactNode;
  children: ReactNode;
}

/**
 * Shows Finanzen only to a signed-in browser (ADR-0004 decision 12). When the
 * sign-in ends later, the help lies above Finanzen, which stays mounted, so an
 * input that is not saved yet is still there after the next sign-in.
 */
export function SignInGate({ language, languageSwitch, children }: SignInGateProps) {
  const t = TEXTS[language];
  const [session, checkAgain] = useSession();
  const [opened, setOpened] = useState(false);
  const signedIn = session?.state === "signedIn";
  const signedOut = session?.state === "signedOut" || session?.state === "refused";
  const covered = opened && !signedIn;
  const cover = useCoveredPage(covered);
  if (signedIn && !opened) setOpened(true);
  const goesToLogin = !opened && signedOut && session.login?.answers === true;
  useGoToLogin(goesToLogin);
  useEffect(() => {
    // What failed without a sign-in loads again.
    if (opened && signedIn) void financeQueryClient.invalidateQueries();
  }, [opened, signedIn]);

  return (
    <SessionContext value={session}>
      {opened && (
        <div className="signed-in" inert={covered}>
          {children}
        </div>
      )}
      {!signedIn && (
        <main ref={cover} tabIndex={-1} className="sign-in">
          <div className="sign-in-page">
            {languageSwitch}
            {(session === null || goesToLogin) && <p role="status">{t.loading}</p>}
            {session?.state === "unreachable" && (
              <ErrorState retryLabel={t.checkAgain} onRetry={checkAgain}>
                {t.unreachable}
              </ErrorState>
            )}
            {signedOut && !goesToLogin && (
              <SignInHelp language={language} session={session} checkAgain={checkAgain} />
            )}
          </div>
        </main>
      )}
    </SessionContext>
  );
}
