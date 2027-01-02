import {
  SIGN_IN_FRAGMENT,
  type LoginServiceState,
  type SessionState,
} from "../shared/accessTypes.ts";

const SESSION_URL = "/api/session";

/** `refused` means that the page was opened with a sign-in link that the server refused. */
export interface Session {
  state: "signedIn" | "signedOut" | "refused" | "unreachable";
  /** Only when a login service signs the browser in. */
  login?: LoginServiceState;
}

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

async function askSession(): Promise<Session> {
  const answer = await fetch(SESSION_URL);
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  const { signedIn, login } = (await answer.json()) as SessionState;
  return { state: signedIn ? "signedIn" : "signedOut", login };
}

/** Signs in with the code. A refused link does not sign out a browser that is signed in. */
async function signIn(code: string): Promise<Session> {
  const accepted = await sendCode(code);
  clearCode();
  if (accepted) return { state: "signedIn" };
  const session = await askSession();
  return session.state === "signedIn" ? session : { ...session, state: "refused" };
}

/** The state of the sign-in, after it used the code of the address, if there is one. */
export async function loadSession(): Promise<Session> {
  const code = codeOfAddress();
  try {
    return code === null ? await askSession() : await signIn(code);
  } catch {
    return { state: "unreachable" };
  }
}

/** The address that signs this browser in and comes back to the page that is open. */
export function loginAddress(): string {
  const { pathname, search } = window.location;
  return `/login?${new URLSearchParams({ to: pathname + search }).toString()}`;
}
