import { SIGN_IN_FRAGMENT, type SessionState } from "../shared/accessTypes.ts";

const SESSION_URL = "/api/session";

/** `refused` means that the page was opened with a sign-in link that the server refused. */
export type Session = "signedIn" | "signedOut" | "refused" | "unreachable";

function codeOfAddress(): string | null {
  const fragment = window.location.hash.slice(1);
  return fragment.startsWith(SIGN_IN_FRAGMENT) ? fragment.slice(SIGN_IN_FRAGMENT.length) : null;
}

/** Takes the code out of the address, so that no bookmark and no history keeps it. */
function clearCode(): void {
  const { pathname, search } = window.location;
  window.history.replaceState(window.history.state, "", pathname + search);
}

/** Whether the code of a sign-in link was accepted. */
async function sendCode(code: string): Promise<boolean> {
  const answer = await fetch(SESSION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (answer.status >= 500) throw new Error(`HTTP ${answer.status}`);
  return answer.ok;
}

async function askSignedIn(): Promise<boolean> {
  const answer = await fetch(SESSION_URL);
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  return ((await answer.json()) as SessionState).signedIn;
}

/** Signs in with the code. A refused link does not sign out a browser that is signed in. */
async function signIn(code: string): Promise<Session> {
  const accepted = await sendCode(code);
  clearCode();
  return accepted || (await askSignedIn()) ? "signedIn" : "refused";
}

/** The state of the sign-in, after it used the code of the address, if there is one. */
export async function loadSession(): Promise<Session> {
  const code = codeOfAddress();
  try {
    if (code !== null) return await signIn(code);
    return (await askSignedIn()) ? "signedIn" : "signedOut";
  } catch {
    return "unreachable";
  }
}
